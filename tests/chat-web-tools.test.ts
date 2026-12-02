import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_CONFIG, ensureLayout, paths } from "../src/config.js";
import type { MemoryStore } from "../src/memory.js";
import type { ToolContext } from "../src/tools.js";
import { runTool, toolSchemas, toolsForScene } from "../src/tools.js";
import { runToolLoop } from "../src/agentLoop.js";
import { callLLM } from "../src/llm.js";
import { webRead, webSearch } from "../src/web.js";

vi.mock("../src/web.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/web.js")>();
  return {
    ...actual,
    webRead: vi.fn(async (url: string) => ({
      title: "长文章",
      url,
      text: "字".repeat(4000),
    })),
    webSearch: vi.fn(async (_query: string, limit = 5) =>
      Array.from({ length: limit }, (_, i) => ({
        title: `结果 ${i + 1}`,
        url: `https://example.com/${i + 1}`,
        snippet: `摘要 ${i + 1}`,
      })),
    ),
  };
});

vi.mock("../src/llm.js", () => ({
  callLLM: vi.fn(),
}));

const roots: string[] = [];

function makeContext(overrides: Partial<ToolContext> = {}): ToolContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-chat-web-"));
  roots.push(root);
  const p = paths(root);
  ensureLayout(p);
  const cfg = structuredClone(DEFAULT_CONFIG);
  cfg.web.enabled = true;
  return {
    config: cfg,
    paths: p,
    scene: "chat",
    memory: {} as MemoryStore,
    now: new Date("2026-12-03T12:00:00+08:00").getTime(),
    outbox: [],
    ...overrides,
  };
}

function schemaNames(schemas: unknown[]): string[] {
  return schemas.map((item) => (item as { function: { name: string } }).function.name);
}

afterEach(() => {
  vi.clearAllMocks();
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("chat web tool exposure & gating", () => {
  it("exposes web_read and web_search in chat when allowWeb is true, and hides them when false", () => {
    const allowed = schemaNames(toolSchemas("chat", { allowWeb: true }));
    expect(allowed).toContain("web_read");
    expect(allowed).toContain("web_search");
    expect(allowed).not.toContain("rss_read");
    expect(allowed).not.toContain("tell_owner");
    expect(allowed).not.toContain("note_write");

    const blocked = schemaNames(toolSchemas("chat", { allowWeb: false }));
    expect(blocked).not.toContain("web_read");
    expect(blocked).not.toContain("web_search");
    expect(blocked).not.toContain("rss_read");
  });

  it("does not expose send_image in any scene", () => {
    expect(toolsForScene("chat").some((t) => t.name === "send_image")).toBe(false);
    expect(toolsForScene("own").some((t) => t.name === "send_image")).toBe(false);
    expect(toolsForScene("diary").some((t) => t.name === "send_image")).toBe(false);
  });

  it("blocks web_read and web_search in runTool when ctx.allowWeb is false", async () => {
    const ctx = makeContext({ allowWeb: false });
    expect(await runTool(ctx, "web_read", JSON.stringify({ url: "https://example.com" }))).toBe("（现在不能上网。）");
    expect(await runTool(ctx, "web_search", JSON.stringify({ query: "天气" }))).toBe("（现在不能上网。）");
    expect(webRead).not.toHaveBeenCalled();
    expect(webSearch).not.toHaveBeenCalled();
  });
});

describe("chat web tool per-turn limits & truncation", () => {
  it("truncates web_read to 2500 chars and enforces once-per-turn in chat", async () => {
    const ctx = makeContext({ scene: "chat", allowWeb: true });
    const first = await runTool(ctx, "web_read", JSON.stringify({ url: "https://example.com/a" }));
    expect(first).toContain("<untrusted_web");
    const match = first.match(/字+/);
    expect(match?.[0].length).toBe(2500);

    const second = await runTool(ctx, "web_read", JSON.stringify({ url: "https://example.com/b" }));
    expect(second).toBe("这一轮已经读过一个网页了，先把刚看的聊完吧。");
    expect(webRead).toHaveBeenCalledTimes(1);
  });

  it("limits web_search to 4 results and once-per-turn in chat", async () => {
    const ctx = makeContext({ scene: "chat", allowWeb: true });
    const first = await runTool(ctx, "web_search", JSON.stringify({ query: "咖啡馆" }));
    expect(webSearch).toHaveBeenCalledWith("咖啡馆", 4);
    expect(first).toContain("4. 结果 4");

    const second = await runTool(ctx, "web_search", JSON.stringify({ query: "茶馆" }));
    expect(second).toBe("这一轮已经搜过一次了，先用刚查到的聊吧。");
    expect(webSearch).toHaveBeenCalledTimes(1);
  });

  it("allows multiple calls and 5000-char web_read in own scene", async () => {
    const ctx = makeContext({ scene: "own", allowWeb: true });
    vi.mocked(webRead).mockResolvedValueOnce({
      title: "更长文章",
      url: "https://example.com/long",
      text: "X".repeat(6000),
    });

    const first = await runTool(ctx, "web_read", JSON.stringify({ url: "https://example.com/long" }));
    expect(first.match(/X+/)?.[0].length).toBe(5000);

    await runTool(ctx, "web_read", JSON.stringify({ url: "https://example.com/long2" }));
    expect(webRead).toHaveBeenCalledTimes(2);
  });
});

describe("agentLoop step-exhaustion tail protection", () => {
  it("runs a final tool-free callLLM when maxSteps ends on a tool call", async () => {
    const ctx = makeContext({ scene: "chat", allowWeb: true });
    vi.mocked(callLLM)
      .mockResolvedValueOnce({
        content: "",
        toolCalls: [
          {
            id: "call_1",
            type: "function",
            function: { name: "web_search", arguments: JSON.stringify({ query: "某家店营业时间" }) },
          },
        ],
        model: "deepseek-chat",
        usage: { prompt_tokens: 10, completion_tokens: 5, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 10 },
      })
      .mockResolvedValueOnce({
        content: "查到了，这家店九点关门。",
        toolCalls: [],
        model: "deepseek-chat",
        usage: { prompt_tokens: 20, completion_tokens: 10, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 20 },
      });

    const result = await runToolLoop({
      config: ctx.config,
      paths: ctx.paths,
      messages: [{ role: "user", content: "帮我查下这家店几点关门" }],
      scene: "chat",
      maxSteps: 1,
      maxTokens: 200,
      toolContext: ctx,
      kind: "chat",
      allowWeb: true,
    });

    expect(callLLM).toHaveBeenCalledTimes(2);
    expect(vi.mocked(callLLM).mock.calls[0][2]?.tools).toBeDefined();
    expect(vi.mocked(callLLM).mock.calls[1][2]?.tools).toBeUndefined();
    expect(result.content).toBe("查到了，这家店九点关门。");
    expect(result.toolCalls).toHaveLength(1);
  });
});
