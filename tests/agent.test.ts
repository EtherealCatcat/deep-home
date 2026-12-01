import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, ensureLayout, paths } from "../src/config.js";
import { ChatAgent } from "../src/agent.js";
import { MemoryStore } from "../src/memory.js";
import { resetProviderHealth } from "../src/provider.js";
import type { ServerEvent } from "../src/events.js";

const config = structuredClone(DEFAULT_CONFIG);

function makeAgent() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-agent-"));
  const p = paths(root);
  ensureLayout(p);
  const agent = new ChatAgent(
    { config, paths: p, memory: null as unknown as MemoryStore, persona: "" },
    () => {},
    () => {},
  );
  return { agent, root };
}

describe("burst hold", () => {
  it("drops the messages collected during the burst on cancel", () => {
    const { agent, root } = makeAgent();
    try {
      agent.setHold(true);
      expect(agent.isHolding()).toBe(true);
      expect(agent.burstStartedAt).toBeGreaterThan(0);

      agent.enqueue("连发一");
      agent.enqueue("连发二");
      expect(agent.pendingCount).toBe(2);

      expect(agent.cancelHold()).toBe(2);
      expect(agent.pendingCount).toBe(0);
      expect(agent.isHolding()).toBe(false);
      expect(agent.burstStartedAt).toBe(0);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("keeps messages that were already pending before the burst", () => {
    vi.useFakeTimers();
    const { agent, root } = makeAgent();
    try {
      agent.enqueue("更早的一条", Date.now() - 10);
      expect(agent.pendingCount).toBe(1);

      agent.setHold(true);
      agent.enqueue("连发中");
      expect(agent.pendingCount).toBe(2);

      // 只收回连发开始之后的；开始之前那条仍在，等常规防抖发出去。
      expect(agent.cancelHold()).toBe(1);
      expect(agent.pendingCount).toBe(1);
    } finally {
      agent.stop();
      vi.useRealTimers();
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  resetProviderHealth();
});

describe("own-time peak exception & proactive error isolation", () => {
  it("allows runOwnTime during peak hours when peakException is passed", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-agent-peak-"));
    try {
      const cfg = structuredClone(DEFAULT_CONFIG);
      cfg.model.apiKey = "sk-test";
      cfg.cost.peakPolicy = true;
      cfg.cost.dailyBudgetCny = 5;
      const p = paths(root);
      ensureLayout(p);
      const memory = new MemoryStore(p, cfg);
      memory.ensure();

      vi.stubGlobal(
        "fetch",
        vi.fn(async () =>
          new Response(
            JSON.stringify({
              choices: [{ message: { content: "在窗边发了会儿呆。" }, finish_reason: "stop" }],
              usage: { prompt_tokens: 10, completion_tokens: 10 },
            }),
            { status: 200, headers: { "content-type": "application/json" } },
          ),
        ),
      );

      const agent = new ChatAgent({ config: cfg, paths: p, memory, persona: "" }, () => {}, () => {});
      // 2026-11-18 周三 10:00 属于默认工作日峰时（09:00–12:00）
      const peakNow = new Date("2026-11-18T10:00:00+08:00").getTime();

      const blocked = await agent.runOwnTime(peakNow, peakNow + 30 * 60_000);
      expect(blocked.ok).toBe(false);

      const allowed = await agent.runOwnTime(peakNow, peakNow + 30 * 60_000, { peakException: true });
      expect(allowed.ok).toBe(true);
      expect(allowed.summary).toContain("发了会儿呆");
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });

  it("does not pollute lastChatError when a proactive turn fails", async () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-agent-proactive-"));
    try {
      const cfg = structuredClone(DEFAULT_CONFIG);
      cfg.model.apiKey = "sk-test";
      const p = paths(root);
      ensureLayout(p);
      const memory = new MemoryStore(p, cfg);
      memory.ensure();
      const events: ServerEvent[] = [];

      vi.stubGlobal("fetch", vi.fn(async () => new Response("bad key", { status: 401 })));

      const agent = new ChatAgent(
        { config: cfg, paths: p, memory, persona: "" },
        (event) => events.push(event),
        () => {},
      );
      const sent = await agent.proactive("想找他说句话");
      expect(sent).toBe(false);
      expect(agent.getLastChatError()).toBeNull();
      expect(events.some((e) => e.type === "error")).toBe(false);
    } finally {
      fs.rmSync(root, { recursive: true, force: true });
    }
  });
});
