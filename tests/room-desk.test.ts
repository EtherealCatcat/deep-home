import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, ensureLayout, paths as makePaths } from "../src/config.js";
import type { ServerEvent } from "../src/events.js";
import { callLLM } from "../src/llm.js";
import {
  countUnreadDeskReplies,
  deskPromptSummary,
  loadRoomDesk,
  markDeskSeen,
  placeDeskItem,
  placeDeskNote,
} from "../src/room/desk.js";
import {
  DESK_FAILURE_COOLDOWN_MS,
  DESK_INDOOR_PASSING_DELAY_MS,
  DESK_REPLY_MIN_DELAY_MS,
  maybeRunDeskReply,
  shouldRunDeskReply,
} from "../src/room/deskReply.js";
import { registerRoomRoutes } from "../src/room/routes.js";
import { buildStatus } from "../src/status.js";
import { listFiles, readJson, readText, writeText } from "../src/store.js";

vi.mock("../src/llm.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/llm.js")>();
  return { ...actual, callLLM: vi.fn() };
});

const tempDirs: string[] = [];

function createTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-desk-"));
  tempDirs.push(dir);
  const p = makePaths(dir);
  ensureLayout(p);
  return p;
}

function makeReadyConfig() {
  const cfg = structuredClone(DEFAULT_CONFIG);
  cfg.model.apiKey = "sk-test-key";
  cfg.model.model = "deepseek-flash";
  cfg.model.sideModel = "deepseek-flash";
  // 关闭峰时策略限制或使用明确非峰时时间戳
  return cfg;
}

beforeEach(() => {
  vi.mocked(callLLM).mockReset();
});

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("room desk quotas, validation, and HTTP routes", () => {
  it("enforces max 2 items and 2 sticky notes per logical day via HTTP 400", async () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    const app = Fastify();
    const events: ServerEvent[] = [];
    registerRoomRoutes(app, {
      paths: p,
      getConfig: () => config,
      broadcast: (e) => events.push(e),
    });

    const item1 = await app.inject({
      method: "POST",
      url: "/api/room/desk/item",
      payload: { catalogId: "orange_soda" },
    });
    expect(item1.statusCode).toBe(200);

    const item2 = await app.inject({
      method: "POST",
      url: "/api/room/desk/item",
      payload: { catalogId: "warm_tea" },
    });
    expect(item2.statusCode).toBe(200);

    const item3 = await app.inject({
      method: "POST",
      url: "/api/room/desk/item",
      payload: { catalogId: "candy" },
    });
    expect(item3.statusCode).toBe(400);
    expect(item3.json().error).toBeTruthy();

    const note1 = await app.inject({
      method: "POST",
      url: "/api/room/desk/note",
      payload: { text: "今天加班晚点回" },
    });
    expect(note1.statusCode).toBe(200);

    const note2 = await app.inject({
      method: "POST",
      url: "/api/room/desk/note",
      payload: { text: "桌上的橘子汽水冰过了" },
    });
    expect(note2.statusCode).toBe(200);

    const note3 = await app.inject({
      method: "POST",
      url: "/api/room/desk/note",
      payload: { text: "第三张便签" },
    });
    expect(note3.statusCode).toBe(400);
    expect(events.some((e) => e.type === "room" && e.scope === "desk")).toBe(true);
    await app.close();
  });

  it("resets daily quotas automatically across logical days", () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    const day1Noon = new Date("2026-12-01T12:30:00+08:00").getTime();
    const day2Noon = new Date("2026-12-02T12:30:00+08:00").getTime();

    placeDeskItem(p, config, "orange_soda", day1Noon);
    placeDeskItem(p, config, "warm_tea", day1Noon + 1000);
    expect(() => placeDeskItem(p, config, "candy", day1Noon + 2000)).toThrow();

    const day2Desk = loadRoomDesk(p, config, day2Noon);
    expect(day2Desk.daily.itemsPlaced).toBe(0);
    expect(day2Desk.daily.notesPlaced).toBe(0);

    const placedNextDay = placeDeskItem(p, config, "candy", day2Noon);
    expect(placedNextDay.desk.daily.itemsPlaced).toBe(1);
  });

  it("rejects empty notes or notes longer than 40 characters", async () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    const app = Fastify();
    registerRoomRoutes(app, {
      paths: p,
      getConfig: () => config,
      broadcast: () => undefined,
    });

    const emptyRes = await app.inject({
      method: "POST",
      url: "/api/room/desk/note",
      payload: { text: "   " },
    });
    expect(emptyRes.statusCode).toBe(400);

    const tooLongRes = await app.inject({
      method: "POST",
      url: "/api/room/desk/note",
      payload: { text: "一".repeat(41) },
    });
    expect(tooLongRes.statusCode).toBe(400);

    const exact40Res = await app.inject({
      method: "POST",
      url: "/api/room/desk/note",
      payload: { text: "一".repeat(40) },
    });
    expect(exact40Res.statusCode).toBe(200);
    await app.close();
  });
});

describe("shouldRunDeskReply guards", () => {
  const placedAt = new Date("2026-12-01T19:00:00+08:00").getTime();
  const readyNow = placedAt + DESK_REPLY_MIN_DELAY_MS + 60_000;

  function makeWaitingDesk(config = makeReadyConfig()) {
    const p = createTempPaths();
    const { desk } = placeDeskItem(p, config, "orange_soda", placedAt);
    return { config, desk };
  }

  const okPolicy = {
    allowSideCalls: true,
    isPeak: false,
    budgetState: "ok" as const,
  };

  it("uses 2-minute delay at desk and 90-minute passing delay elsewhere indoors", () => {
    const { config, desk } = makeWaitingDesk();
    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          anchor: "desk",
          policy: okPolicy,
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        placedAt + 60_000,
      ),
    ).toBe(false);

    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          anchor: "desk",
          policy: okPolicy,
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        placedAt + 3 * 60_000,
      ),
    ).toBe(true);

    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          anchor: "window",
          policy: okPolicy,
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        placedAt + 10 * 60_000,
      ),
    ).toBe(false);

    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          anchor: "window",
          policy: okPolicy,
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        placedAt + DESK_INDOOR_PASSING_DELAY_MS + 60_000,
      ),
    ).toBe(true);
  });

  it("returns false when rhythmPhase is asleep or during spatial hard blocks (even with bypassDelay)", () => {
    const { config, desk } = makeWaitingDesk();
    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "asleep",
          policy: okPolicy,
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        readyNow,
      ),
    ).toBe(false);

    for (const block of [
      { routineAction: "outdoors" as const },
      { routineAction: "nap" as const },
      { routineAction: "bath" as const },
      { posture: "sleepy_bed" as const },
    ]) {
      expect(
        shouldRunDeskReply(
          {
            config,
            desk,
            rhythmPhase: "awake",
            bypassDelay: true,
            policy: okPolicy,
            providerOk: true,
            networkOk: true,
            agentBusy: false,
            ...block,
          },
          placedAt + 1000,
        ),
      ).toBe(false);
    }
  });

  it("exempts peak hours when budget is ok, and blocks when budget is exhausted", () => {
    const { config, desk } = makeWaitingDesk();
    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          policy: { ...okPolicy, isPeak: true, allowSideCalls: false },
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        readyNow,
      ),
    ).toBe(true);

    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          policy: { ...okPolicy, budgetState: "exhausted" },
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        readyNow,
      ),
    ).toBe(false);
  });

  it("returns false when daily llmReplies >= 3", () => {
    const { config, desk } = makeWaitingDesk();
    desk.daily.llmReplies = 3;
    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          policy: okPolicy,
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        readyNow,
      ),
    ).toBe(false);
  });

  it("returns true when all guards pass", () => {
    const { config, desk } = makeWaitingDesk();
    expect(
      shouldRunDeskReply(
        {
          config,
          desk,
          rhythmPhase: "awake",
          policy: okPolicy,
          providerOk: true,
          networkOk: true,
          agentBusy: false,
        },
        readyNow,
      ),
    ).toBe(true);
  });
});

describe("LLM desk reply parsing, state transition, usage, and isolation", () => {
  // 20:30 为非峰时（默认峰时 09:00-12:00, 14:00-18:00）且处于清醒时段
  const placedAt = new Date("2026-12-01T20:00:00+08:00").getTime();
  const replyNow = new Date("2026-12-01T20:25:00+08:00").getTime();

  it("batches waiting items and notes into a single reply, records room_note usage, and clears unread on markDeskSeen", async () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    writeText(p.persona, "# 鲸鲸\n你喜欢橘子汽水和雨声。");
    writeText(path.join(p.memory, "owner.md"), "# 关于主人\n初始记忆");

    const { item } = placeDeskItem(p, config, "orange_soda", placedAt);
    placeDeskNote(p, config, "今天加班晚点回，汽水冰过了", placedAt + 1000);

    vi.mocked(callLLM).mockResolvedValueOnce({
      content: JSON.stringify({
        reply: "汽水我喝了一半，冰冰的很舒服，你忙完早点回来。",
        itemOutcomes: { [item.id]: "喝掉了大半瓶" },
      }),
      toolCalls: [],
      usage: { prompt_tokens: 140, completion_tokens: 45 },
      model: "deepseek-flash",
      finishReason: "stop",
    });

    const emitted: ServerEvent[] = [];
    let onChangeCount = 0;

    const res = await maybeRunDeskReply(
      {
        config,
        paths: p,
        persona: readText(p.persona),
        providerOk: true,
        networkOk: true,
        agentBusy: false,
        emit: (e) => emitted.push(e),
        onChange: () => {
          onChangeCount += 1;
        },
      },
      replyNow,
    );

    expect(res.ran).toBe(true);
    expect(onChangeCount).toBe(1);
    expect(emitted.some((e) => e.type === "room" && e.scope === "desk")).toBe(true);

    const deskAfter = loadRoomDesk(p, config, replyNow);
    expect(deskAfter.items[0]?.status).toBe("noticed");
    expect(deskAfter.items[0]?.outcome).toBe("喝掉了大半瓶");
    expect(deskAfter.notes[0]?.status).toBe("replied");
    expect(deskAfter.notes[0]?.seenByOwner).toBe(false);
    expect(countUnreadDeskReplies(deskAfter)).toBe(1);

    // 验证 usage.json 记录了 room_note
    const usageMap = readJson<Record<string, { calls: number; byKind?: Record<string, number> }>>(
      path.join(p.state, "usage.json"),
      {},
    );
    const dayEntry = Object.values(usageMap)[0];
    expect(dayEntry?.calls).toBe(1);
    expect(dayEntry?.byKind?.room_note).toBe(1);

    // 验证隔离性：不写 chat/main，不改 persona 和 memory
    expect(listFiles(p.chat, ".jsonl")).toHaveLength(0);
    expect(readText(p.persona)).toBe("# 鲸鲸\n你喜欢橘子汽水和雨声。");
    expect(readText(path.join(p.memory, "owner.md"))).toBe("# 关于主人\n初始记忆");

    // markDeskSeen 清零未读与 status.roomUnread
    const seenResult = markDeskSeen(p, config, replyNow + 5000);
    expect(seenResult.unreadDeskReplies).toBe(0);
    expect(countUnreadDeskReplies(loadRoomDesk(p, config, replyNow + 5000))).toBe(0);

    const status = buildStatus({
      config,
      paths: p,
      busy: false,
      burst: false,
      burstCount: 0,
      unread: 0,
    });
    expect(status.roomUnread).toBe(0);
  });

  it("degrades gracefully on malformed JSON or empty response without corrupting waiting state", async () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    placeDeskItem(p, config, "warm_tea", placedAt);
    placeDeskNote(p, config, "留杯热茶给你", placedAt + 500);

    vi.mocked(callLLM).mockResolvedValueOnce({
      content: "这不是 JSON 响应",
      toolCalls: [],
      usage: { prompt_tokens: 110, completion_tokens: 12 },
      model: "deepseek-flash",
      finishReason: "stop",
    });

    const res = await maybeRunDeskReply(
      {
        config,
        paths: p,
        providerOk: true,
        networkOk: true,
        agentBusy: false,
        emit: () => undefined,
        onChange: () => undefined,
      },
      replyNow,
    );

    expect(res.ran).toBe(false);
    const desk = loadRoomDesk(p, config, replyNow);
    expect(desk.items[0]?.status).toBe("waiting");
    expect(desk.notes[0]?.status).toBe("waiting");
    expect(desk.replies).toHaveLength(0);
    expect(countUnreadDeskReplies(desk)).toBe(0);
  });
});

describe("deskPromptSummary and outdoors anti-spoiler", () => {
  const placedAt = new Date("2026-12-01T20:00:00+08:00").getTime();

  it("returns empty string when there are no desk items or notes", () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    expect(deskPromptSummary(p, config, { now: placedAt, scene: "chat", isOutdoors: false })).toBe("");
  });

  it("hides waiting note text when outdoors and reveals it when indoors", () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    placeDeskNote(p, config, "秘密口令123", placedAt);

    const outdoorsSummary = deskPromptSummary(p, config, {
      now: placedAt + 60_000,
      scene: "chat",
      isOutdoors: true,
    });
    expect(outdoorsSummary).not.toContain("秘密口令123");
    expect(outdoorsSummary).toContain("外面");

    const indoorsSummary = deskPromptSummary(p, config, {
      now: placedAt + 60_000,
      scene: "chat",
      isOutdoors: false,
    });
    expect(indoorsSummary).toContain("秘密口令123");
  });

  it("includes outcome, note text, and replyText after reply is settled", async () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    const { item } = placeDeskItem(p, config, "orange_soda", placedAt);
    placeDeskNote(p, config, "汽水冰过了", placedAt + 500);

    vi.mocked(callLLM).mockResolvedValueOnce({
      content: JSON.stringify({
        reply: "喝了一半，好凉快！",
        itemOutcomes: { [item.id]: "喝掉了一半" },
      }),
      toolCalls: [],
      usage: { prompt_tokens: 100, completion_tokens: 30 },
      model: "deepseek-flash",
      finishReason: "stop",
    });

    const res = await maybeRunDeskReply(
      {
        config,
        paths: p,
        providerOk: true,
        networkOk: true,
        agentBusy: false,
        bypassDelay: true,
        emit: () => undefined,
        onChange: () => undefined,
      },
      placedAt + 2000,
    );
    expect(res.ran).toBe(true);
    expect(vi.mocked(callLLM).mock.calls[0]?.[2]).toMatchObject({
      thinking: false,
    });
    expect(vi.mocked(callLLM).mock.calls[0]?.[2]?.maxTokens).toBeGreaterThanOrEqual(320);

    const summary = deskPromptSummary(p, config, {
      now: placedAt + 5000,
      scene: "diary",
      isOutdoors: false,
    });
    expect(summary).toContain("喝掉了一半");
    expect(summary).toContain("汽水冰过了");
    expect(summary).toContain("喝了一半，好凉快！");
  });

  it("records lastFailureAt on invalid_json and cools down for DESK_FAILURE_COOLDOWN_MS before retrying", async () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    placeDeskNote(p, config, "桌上放了一杯茶", placedAt);

    vi.mocked(callLLM).mockResolvedValueOnce({
      content: "",
      toolCalls: [],
      usage: { prompt_tokens: 100, completion_tokens: 160 },
      model: "deepseek-flash",
      finishReason: "length",
    });

    const failAt = placedAt + DESK_REPLY_MIN_DELAY_MS + 60_000;
    const res = await maybeRunDeskReply(
      {
        config,
        paths: p,
        providerOk: true,
        networkOk: true,
        agentBusy: false,
        emit: () => undefined,
        onChange: () => undefined,
      },
      failAt,
    );
    expect(res).toEqual({ ran: false, reason: "invalid_json" });

    const deskAfterFail = loadRoomDesk(p, config, failAt);
    expect(deskAfterFail.lastFailureAt).toBe(failAt);
    expect(deskAfterFail.daily.llmFailures).toBe(1);

    const guardBase = {
      config,
      desk: deskAfterFail,
      rhythmPhase: "awake" as const,
      policy: { allowSideCalls: true, isPeak: false, budgetState: "ok" as const },
      providerOk: true,
      networkOk: true,
      agentBusy: false,
    };

    expect(shouldRunDeskReply(guardBase, failAt + 5 * 60_000)).toBe(false);
    expect(shouldRunDeskReply(guardBase, failAt + DESK_FAILURE_COOLDOWN_MS + 1000)).toBe(true);
  });

  it("transitions multiple waiting items and notes to noticed/replied even when config.model.thinking is true", async () => {
    const p = createTempPaths();
    const config = makeReadyConfig();
    config.model.thinking = true;

    const { item: item1 } = placeDeskItem(p, config, "orange_soda", placedAt);
    const { item: item2 } = placeDeskItem(p, config, "warm_tea", placedAt + 200);
    placeDeskNote(p, config, "桌上有橘子汽水", placedAt + 400);
    placeDeskNote(p, config, "还有热茶", placedAt + 600);

    vi.mocked(callLLM).mockResolvedValueOnce({
      content: JSON.stringify({
        reply: "两杯都收到啦，先喝一口橘子汽水！",
        itemOutcomes: {
          [item1.id]: "喝掉了一半",
          [item2.id]: "收在桌角",
        },
      }),
      toolCalls: [],
      usage: { prompt_tokens: 140, completion_tokens: 45 },
      model: "deepseek-flash",
      finishReason: "stop",
    });

    const runAt = placedAt + DESK_REPLY_MIN_DELAY_MS + 60_000;
    const res = await maybeRunDeskReply(
      {
        config,
        paths: p,
        providerOk: true,
        networkOk: true,
        agentBusy: false,
        emit: () => undefined,
        onChange: () => undefined,
      },
      runAt,
    );

    expect(res.ran).toBe(true);
    expect(res.entry?.replyText).toBe("两杯都收到啦，先喝一口橘子汽水！");
    expect(vi.mocked(callLLM).mock.calls[0]?.[2]).toMatchObject({ thinking: false });

    const desk = loadRoomDesk(p, config, runAt);
    expect(desk.items.every((i) => i.status === "noticed")).toBe(true);
    expect(desk.notes.every((n) => n.status === "replied")).toBe(true);
    expect(desk.replies).toHaveLength(1);
  });
});
