import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_CONFIG, ensureLayout, paths } from "../src/config.js";
import type { MemoryStore } from "../src/memory.js";
import type { ToolContext } from "../src/tools.js";
import { runTool, toolsForScene } from "../src/tools.js";
import { readTimeline } from "../src/timeline.js";
import { saveDiary } from "../src/diaryStore.js";
import { pendingReminders } from "../src/care.js";
import { logicalDayKey } from "../src/schedule.js";
import type { TimelineEvent } from "../src/types.js";

vi.mock("../src/web.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/web.js")>();
  return {
    ...actual,
    webRead: vi.fn(async () => ({
      title: "测试文章",
      url: "https://example.com/article",
      text: "正文",
    })),
  };
});

const config = structuredClone(DEFAULT_CONFIG);
const roots: string[] = [];

function context(overrides: Partial<ToolContext> = {}): ToolContext {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-tools-"));
  roots.push(root);
  const p = paths(root);
  ensureLayout(p);
  return {
    config,
    paths: p,
    scene: "own",
    memory: {} as MemoryStore,
    now: Date.now(),
    outbox: [],
    ...overrides,
  };
}

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("room tools", () => {
  it("are gone from every scene", () => {
    for (const scene of ["chat", "own", "diary"] as const) {
      const names = toolsForScene(scene).map((tool) => tool.name);
      expect(names).not.toContain("room_look");
      expect(names).not.toContain("room_do");
    }
  });
});

describe("tell_owner", () => {
  it("reports the real outcome from the agent", async () => {
    const tellOwner = vi.fn(() => "（先记着，早上再说。）");
    const ctx = context({ tellOwner });
    const result = await runTool(ctx, "tell_owner", JSON.stringify({ text: "今天看到一只猫" }));
    expect(tellOwner).toHaveBeenCalledWith("今天看到一只猫");
    expect(result).toBe("（先记着，早上再说。）");
    expect(ctx.outbox).toHaveLength(0);
  });

  it("falls back to the plain outbox when there is no callback", async () => {
    const ctx = context();
    const result = await runTool(ctx, "tell_owner", JSON.stringify({ text: "今天看到一只猫" }));
    expect(result).toBe("（说给他听了。）");
    expect(ctx.outbox).toEqual([{ kind: "text", text: "今天看到一只猫" }]);
  });
});

describe("web_read", () => {
  it("writes a link and emits the timeline event", async () => {
    const onTimeline = vi.fn<(event: TimelineEvent) => void>();
    const ctx = context({
      now: new Date("2026-11-18T10:00:00+08:00").getTime(),
      onTimeline,
    });

    const result = await runTool(
      ctx,
      "web_read",
      JSON.stringify({ url: "https://example.com/article" }),
    );

    expect(result).toContain("测试文章");
    const events = readTimeline(ctx.paths, logicalDayKey(ctx.config, ctx.now));
    expect(events).toHaveLength(1);
    expect(events[0]).toMatchObject({
      kind: "read",
      text: "读了《测试文章》",
      link: { url: "https://example.com/article", title: "测试文章" },
    });
    expect(onTimeline).toHaveBeenCalledTimes(1);
    expect(onTimeline.mock.calls[0][0]).toMatchObject({
      link: { url: "https://example.com/article" },
    });
  });
});

describe("diary_read", () => {
  it("reads today's saved diary from disk when date is omitted", async () => {
    const now = new Date("2026-11-18T22:00:00+08:00").getTime();
    const ctx = context({ scene: "diary", now });
    const today = logicalDayKey(ctx.config, ctx.now);
    saveDiary(ctx.paths, ctx.config, today, "# 2026-11-18\n\n今天很开心");

    const result = await runTool(ctx, "diary_read", "{}");
    expect(result).toBe("# 2026-11-18\n\n今天很开心");
  });

  it("reads the in-progress diary_write draft before it is saved to disk", async () => {
    const ctx = context({
      scene: "diary",
      now: new Date("2026-11-18T22:00:00+08:00").getTime(),
    });
    await runTool(ctx, "diary_write", JSON.stringify({ content: "刚写的日记" }));

    const result = await runTool(ctx, "diary_read", "{}");
    expect(result).toBe("刚写的日记");
  });

  it("returns '今天还没写。' when neither draft nor disk diary exists", async () => {
    const ctx = context({
      scene: "diary",
      now: new Date("2026-11-18T22:00:00+08:00").getTime(),
    });

    const result = await runTool(ctx, "diary_read", "{}");
    expect(result).toBe("今天还没写。");
  });

  it("uses logicalDayKey across midnight before sleep", async () => {
    const now = new Date("2026-11-19T01:00:00+08:00").getTime();
    const ctx = context({ scene: "diary", now });
    expect(logicalDayKey(ctx.config, ctx.now)).toBe("2026-11-18");
    saveDiary(ctx.paths, ctx.config, "2026-11-18", "凌晨睡前的日记");

    const result = await runTool(ctx, "diary_read", "{}");
    expect(result).toBe("凌晨睡前的日记");
  });

  it("uses ctx.diaryDay during backfill mode for both disk and draft", async () => {
    const ctx = context({
      scene: "diary",
      now: new Date("2026-11-18T09:00:00+08:00").getTime(),
      diaryDay: "2026-11-17",
    });
    saveDiary(ctx.paths, ctx.config, "2026-11-17", "昨天补写的日记");
    expect(await runTool(ctx, "diary_read", "{}")).toBe("昨天补写的日记");

    await runTool(ctx, "diary_write", JSON.stringify({ content: "补写的新草稿" }));
    expect(await runTool(ctx, "diary_read", "{}")).toBe("补写的新草稿");
  });

  it("handles explicit date lookup and rejects invalid date formats", async () => {
    const ctx = context({
      scene: "diary",
      now: new Date("2026-11-18T22:00:00+08:00").getTime(),
    });
    saveDiary(ctx.paths, ctx.config, "2026-11-10", "十号的日记");

    expect(await runTool(ctx, "diary_read", JSON.stringify({ date: "2026-11-10" }))).toBe("十号的日记");
    expect(await runTool(ctx, "diary_read", JSON.stringify({ date: "2026-11-11" }))).toBe("2026-11-11 那天没写日记。");
    expect(await runTool(ctx, "diary_read", JSON.stringify({ date: "../config" }))).toBe("日期格式不对，请用 YYYY-MM-DD。");
  });
});

describe("reminders & reminder_done", () => {
  it("exposes reminder ids in remind/reminders and marks them done", async () => {
    const ctx = context({
      scene: "chat",
      now: new Date("2026-11-18T10:00:00+08:00").getTime(),
    });

    const created = await runTool(ctx, "remind", JSON.stringify({ text: "记得喝水", at: "30 分钟后" }));
    const idMatch = created.match(/id:\s*(r-[a-z0-9-]+)/);
    expect(idMatch).not.toBeNull();
    const id = idMatch![1];

    const listText = await runTool(ctx, "reminders", "{}");
    expect(listText).toContain(`[${id}]`);
    expect(listText).toContain("记得喝水");

    const extracted = listText.match(/\[(r-[a-z0-9-]+)\]/)?.[1];
    expect(extracted).toBe(id);

    const doneText = await runTool(ctx, "reminder_done", JSON.stringify({ id: extracted }));
    expect(doneText).toBe("「记得喝水」做完了。");
    expect(pendingReminders(ctx.paths)).toHaveLength(0);
  });

  it("strips brackets around id, falls back to unique text match, and rejects missing ids", async () => {
    const ctx = context({
      scene: "chat",
      now: new Date("2026-11-18T10:00:00+08:00").getTime(),
    });

    const r1 = await runTool(ctx, "remind", JSON.stringify({ text: "买咖啡豆", at: "30 分钟后" }));
    const id1 = r1.match(/id:\s*(r-[a-z0-9-]+)/)![1];
    expect(await runTool(ctx, "reminder_done", JSON.stringify({ id: `[${id1}]` }))).toBe("「买咖啡豆」做完了。");

    await runTool(ctx, "remind", JSON.stringify({ text: "给花浇水", at: "30 分钟后" }));
    expect(await runTool(ctx, "reminder_done", JSON.stringify({ id: "给花浇水" }))).toBe("「给花浇水」做完了。");

    expect(await runTool(ctx, "reminder_done", JSON.stringify({ id: "r-nonexistent" }))).toBe("没找到这条提醒。");
  });
});
