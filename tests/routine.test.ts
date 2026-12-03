import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_CONFIG, ensureLayout, paths as makePaths, saveConfig } from "../src/config.js";
import { loadLife, saveLife } from "../src/life.js";
import { callLLM } from "../src/llm.js";
import { MemoryStore } from "../src/memory.js";
import { deriveLiveView } from "../src/room/engine.js";
import { DEFAULT_ROOM_ENV } from "../src/room/types.js";
import {
  ensureDailyRoutine,
  getRoutineSnapshot,
  loadRoutine,
} from "../src/routine.js";
import {
  applyRoutinePlanUpdates,
  maybePlanRoutineWithLLM,
  shouldPlanRoutineWithLLM,
} from "../src/routinePlanner.js";
import type { MoodState } from "../src/types.js";

vi.mock("../src/llm.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/llm.js")>();
  return { ...actual, callLLM: vi.fn() };
});

const tempDirs: string[] = [];

function createTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-routine-"));
  tempDirs.push(dir);
  const p = makePaths(dir);
  ensureLayout(p);
  return p;
}

function makeConfig(over?: {
  wakeMin?: number;
  sleepMin?: number;
  weekendWakeMin?: number;
  weekendSleepMin?: number;
}) {
  const cfg = structuredClone(DEFAULT_CONFIG);
  cfg.model.apiKey = "sk-test-key";
  cfg.model.model = "deepseek-flash";
  cfg.life.wakeMin = over?.wakeMin ?? 8 * 60;
  cfg.life.sleepMin = over?.sleepMin ?? 23 * 60 + 30;
  cfg.life.weekendWakeMin = over?.weekendWakeMin ?? cfg.life.wakeMin;
  cfg.life.weekendSleepMin = over?.weekendSleepMin ?? cfg.life.sleepMin;
  return cfg;
}

function makeMood(base: number): MoodState {
  return { base, dims: {}, updatedAt: 0, history: [] };
}

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("daily routine schedule generation", () => {
  it("generates wake_up, three meals, bath, and diary for normal 08:00-23:30 schedule", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 + 30 });
    const now = new Date("2026-12-01T09:00:00+08:00").getTime();

    const state = ensureDailyRoutine(p, config, now);
    const actions = state.slots.map((s) => s.action);

    expect(actions[0]).toBe("wake_up");
    expect(actions).toContain("breakfast");
    expect(actions).toContain("lunch");
    expect(actions).toContain("dinner");
    expect(actions).toContain("bath");
    expect(actions).toContain("diary");

    // 连续性 & 无连续重复动作
    for (let i = 1; i < state.slots.length; i++) {
      expect(state.slots[i].startAt).toBe(state.slots[i - 1].endAt);
      expect(state.slots[i].action).not.toBe(state.slots[i - 1].action);
    }
  });

  it("skips breakfast when waking up late at 10:40 and keeps cross-midnight schedule continuous", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 10 * 60 + 40, sleepMin: 90 }); // 10:40 -> 01:30
    const now = new Date("2026-12-01T11:00:00+08:00").getTime();

    const state = ensureDailyRoutine(p, config, now);
    const actions = state.slots.map((s) => s.action);

    expect(actions[0]).toBe("wake_up");
    expect(actions).not.toContain("breakfast");
    expect(actions).toContain("lunch");
    expect(actions).toContain("dinner");
    expect(state.slots[0].startAt).toBe(state.wakeAt);
    expect(state.slots[state.slots.length - 1].endAt).toBe(state.sleepAt);

    for (let i = 1; i < state.slots.length; i++) {
      expect(state.slots[i].startAt).toBe(state.slots[i - 1].endAt);
      expect(state.slots[i].action).not.toBe(state.slots[i - 1].action);
    }
  });

  it("preserves past and ongoing slots when sleepMin is changed mid-day", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 });
    const morning = new Date("2026-12-01T09:00:00+08:00").getTime();
    const initial = ensureDailyRoutine(p, config, morning);

    const afternoon = new Date("2026-12-01T15:00:00+08:00").getTime();
    const lockedBefore = initial.slots.filter((s) => s.startAt <= afternoon);

    // 15:00 修改作息睡点为 22:00
    config.life.sleepMin = 22 * 60;
    saveConfig(p, config);
    const updated = ensureDailyRoutine(p, config, afternoon);

    const preserved = updated.slots.slice(0, lockedBefore.length);
    for (let i = 0; i < lockedBefore.length; i++) {
      expect(preserved[i].id).toBe(lockedBefore[i].id);
      expect(preserved[i].action).toBe(lockedBefore[i].action);
      expect(preserved[i].status).toBe(lockedBefore[i].status);
    }
    expect(updated.sleepAt).toBeLessThan(initial.sleepAt);
  });

  it("reveals only past and current slots in getRoutineSnapshot without leaking future slots", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 });
    const noon = new Date("2026-12-01T12:10:00+08:00").getTime();

    const snap = getRoutineSnapshot(p, config, noon);
    expect(snap.current).not.toBeNull();
    expect(snap.current!.startAt).toBeLessThanOrEqual(noon);
    expect(snap.current!.endAt).toBeGreaterThan(noon);
    for (const pastSlot of snap.past) {
      expect(pastSlot.endAt).toBeLessThanOrEqual(noon);
    }

    // 睡着时段返回虚拟 sleep 槽位
    const lateNight = new Date("2026-12-02T02:00:00+08:00").getTime();
    const asleepSnap = getRoutineSnapshot(p, config, lateNight);
    expect(asleepSnap.current?.action).toBe("sleep");
  });

  it("does not generate a second diary slot after diary completes and clears diarySlotAt", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 30 }); // 08:00 -> next day 00:30
    const diaryAt = new Date("2026-12-02T23:35:00+08:00").getTime();
    const life = loadLife(p);
    life.diarySlotDay = "2026-12-02";
    life.diarySlotAt = diaryAt;
    saveLife(p, life);

    const beforeWrite = ensureDailyRoutine(p, config, new Date("2026-12-02T23:30:00+08:00").getTime());
    const initialDiaries = beforeWrite.slots.filter((s) => s.action === "diary");
    expect(initialDiaries).toHaveLength(1);
    expect(initialDiaries[0].startAt).toBe(diaryAt);
    expect(initialDiaries[0].endAt).toBe(diaryAt + 20 * 60_000);

    // 23:36 写完日记并清零 diarySlotAt
    const doneLife = loadLife(p);
    doneLife.lastDiary = "2026-12-02";
    doneLife.diarySlotDay = "";
    doneLife.diarySlotAt = 0;
    saveLife(p, doneLife);

    const afterWrite = ensureDailyRoutine(p, config, new Date("2026-12-02T23:36:00+08:00").getTime());
    const finalDiaries = afterWrite.slots.filter((s) => s.action === "diary");
    expect(finalDiaries).toHaveLength(1);
    expect(finalDiaries[0].startAt).toBe(diaryAt);
    expect(finalDiaries[0].endAt).toBe(diaryAt + 20 * 60_000);

    for (let i = 1; i < afterWrite.slots.length; i++) {
      expect(afterWrite.slots[i].startAt).toBe(afterWrite.slots[i - 1].endAt);
      expect(afterWrite.slots[i].action).not.toBe(afterWrite.slots[i - 1].action);
    }
  });

  it("does not add another diary slot when sleepMin is extended after diary is done", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 30 });
    const diaryAt = new Date("2026-12-02T23:35:00+08:00").getTime();
    const life = loadLife(p);
    life.diarySlotDay = "2026-12-02";
    life.diarySlotAt = diaryAt;
    saveLife(p, life);

    ensureDailyRoutine(p, config, new Date("2026-12-02T23:30:00+08:00").getTime());

    const doneLife = loadLife(p);
    doneLife.lastDiary = "2026-12-02";
    doneLife.diarySlotDay = "";
    doneLife.diarySlotAt = 0;
    saveLife(p, doneLife);
    ensureDailyRoutine(p, config, new Date("2026-12-02T23:36:00+08:00").getTime());

    // 23:40 延后睡点到 01:30
    config.life.sleepMin = 90;
    saveConfig(p, config);
    const extended = ensureDailyRoutine(p, config, new Date("2026-12-02T23:40:00+08:00").getTime());
    expect(extended.slots.filter((s) => s.action === "diary")).toHaveLength(1);
  });

  it("removes future diary slot when diary is written manually earlier in the day", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 + 30 });
    const initial = ensureDailyRoutine(p, config, new Date("2026-12-02T09:00:00+08:00").getTime());
    expect(initial.slots.filter((s) => s.action === "diary")).toHaveLength(1);

    const life = loadLife(p);
    life.lastDiary = "2026-12-02";
    life.diarySlotAt = 0;
    life.diarySlotDay = "";
    saveLife(p, life);

    const updated = ensureDailyRoutine(p, config, new Date("2026-12-02T15:00:00+08:00").getTime());
    expect(updated.slots.filter((s) => s.action === "diary")).toHaveLength(0);
    for (let i = 1; i < updated.slots.length; i++) {
      expect(updated.slots[i].startAt).toBe(updated.slots[i - 1].endAt);
      expect(updated.slots[i].action).not.toBe(updated.slots[i - 1].action);
    }
  });

  it("keeps exactly one diary slot when sleepMin changes while inside the default diary slot", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 + 30 });
    const morning = ensureDailyRoutine(p, config, new Date("2026-12-02T09:00:00+08:00").getTime());
    const diarySlot = morning.slots.find((s) => s.action === "diary")!;
    expect(diarySlot).toBeDefined();

    // 在默认 diary 槽位进行中延后睡点
    config.life.sleepMin = 90; // 次日 01:30
    saveConfig(p, config);
    const midDiary = diarySlot.startAt + 5 * 60_000;
    const updated = ensureDailyRoutine(p, config, midDiary);
    expect(updated.slots.filter((s) => s.action === "diary")).toHaveLength(1);
  });
});

describe("hybrid routine LLM planner guards and validation", () => {
  it("gates LLM planning on peak, tight budget, asleep, already planned, and attempt limit", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 });
    const morning = new Date("2026-12-01T10:00:00+08:00").getTime();
    const state = ensureDailyRoutine(p, config, morning);
    const schedule = { phase: "awake" as const, sleepAt: state.sleepAt };
    const okPolicy = { allowSideCalls: true, isPeak: false, budgetState: "ok" as const };

    expect(
      shouldPlanRoutineWithLLM(
        { config, state, schedule, policy: okPolicy, providerOk: true, networkOk: true, agentBusy: false },
        morning,
      ),
    ).toBe(true);

    expect(
      shouldPlanRoutineWithLLM(
        { config, state, schedule, policy: { ...okPolicy, isPeak: true }, providerOk: true, networkOk: true },
        morning,
      ),
    ).toBe(false);

    expect(
      shouldPlanRoutineWithLLM(
        { config, state, schedule, policy: { ...okPolicy, budgetState: "tight" }, providerOk: true, networkOk: true },
        morning,
      ),
    ).toBe(false);

    expect(
      shouldPlanRoutineWithLLM(
        { config, state, schedule: { ...schedule, phase: "asleep" }, policy: okPolicy, providerOk: true, networkOk: true },
        morning,
      ),
    ).toBe(false);

    expect(
      shouldPlanRoutineWithLLM(
        { config, state: { ...state, llmPlanned: true }, schedule, policy: okPolicy, providerOk: true, networkOk: true },
        morning,
      ),
    ).toBe(false);

    expect(
      shouldPlanRoutineWithLLM(
        { config, state: { ...state, llmAttempts: 2 }, schedule, policy: okPolicy, providerOk: true, networkOk: true },
        morning,
      ),
    ).toBe(false);
  });

  it("ignores invalid actions, locked slots, and past slots while applying valid future updates", () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 });
    const now = new Date("2026-12-01T10:00:00+08:00").getTime();
    const state = ensureDailyRoutine(p, config, now);

    const pastSlot = state.slots.find((s) => s.endAt <= now)!;
    const lockedFuture = state.slots.find((s) => s.locked && s.startAt > now)!;
    const flexFuture = state.slots.find((s) => !s.locked && s.startAt > now)!;

    const { nextState, appliedCount } = applyRoutinePlanUpdates(
      state,
      {
        note: "下午想出去走走",
        updates: [
          { id: pastSlot.id, action: "outdoors", status: "不该改过去", detail: "no" },
          { id: lockedFuture.id, action: "outdoors", status: "不该改锁定", detail: "no" },
          { id: flexFuture.id, action: "invalid_action", status: "非法动作", detail: "no" },
          { id: flexFuture.id, action: "outdoors", status: "出去散散步", detail: "顺着街角走一走，透口气。" },
        ],
      },
      now,
    );

    expect(appliedCount).toBe(1);
    expect(nextState.llmPlanned).toBe(true);
    expect(nextState.llmNote).toBe("下午想出去走走");
    expect(nextState.slots.find((s) => s.id === pastSlot.id)?.action).toBe(pastSlot.action);
    expect(nextState.slots.find((s) => s.id === lockedFuture.id)?.action).toBe(lockedFuture.action);

    const updatedFlex = nextState.slots.find((s) => s.id === flexFuture.id)!;
    expect(updatedFlex.action).toBe("outdoors");
    expect(updatedFlex.label).toBe("在户外");
    expect(updatedFlex.status).toBe("出去散散步");
    expect(updatedFlex.source).toBe("llm");
    expect(loadRoutine(p)).not.toBeNull();
  });
});

describe("room alignment with routine", () => {
  const now = new Date("2026-12-01T15:00:00+08:00").getTime();

  it("aligns room posture and caption with routineSlot when awake and calm/bright", () => {
    const view = deriveLiveView({
      env: DEFAULT_ROOM_ENV,
      rhythmPhase: "awake",
      mood: makeMood(65),
      now,
      timezone: "Asia/Shanghai",
      routineSlot: { action: "listening", status: "听着旧唱片", detail: "唱片机在转" },
    });
    expect(view.posture).toBe("record_vibe");
    expect(view.anchor).toBe("record");
    expect(view.caption).toBe("听着旧唱片");
  });

  it("does not override coexisting, asleep, or low mood postures", () => {
    const coexisting = deriveLiveView({
      env: {
        ...DEFAULT_ROOM_ENV,
        activeSession: { id: "cx", mode: "25m", startedAt: now, targetEndAt: now + 1500_000, gestures: 0 },
      },
      rhythmPhase: "awake",
      mood: makeMood(65),
      now,
      timezone: "Asia/Shanghai",
      routineSlot: { action: "listening", status: "听着旧唱片", detail: "" },
    });
    expect(coexisting.posture).toBe("coexisting");

    const lowMood = deriveLiveView({
      env: DEFAULT_ROOM_ENV,
      rhythmPhase: "awake",
      mood: makeMood(35),
      now,
      timezone: "Asia/Shanghai",
      routineSlot: { action: "listening", status: "听着旧唱片", detail: "" },
    });
    expect(["bed_curled", "window_gazing", "tank_watching"]).toContain(lowMood.posture);
  });

  it("disables thinking and uses maxTokens >= 480 in maybePlanRoutineWithLLM", async () => {
    const p = createTempPaths();
    const config = makeConfig({ wakeMin: 8 * 60, sleepMin: 23 * 60 });
    const memory = new MemoryStore(p, config);
    memory.ensure();
    const morning = new Date("2026-12-05T10:00:00+08:00").getTime();
    ensureDailyRoutine(p, config, morning);

    vi.mocked(callLLM).mockResolvedValueOnce({
      content: JSON.stringify({ note: "今天想看书", updates: [] }),
      toolCalls: [],
      model: "deepseek-flash",
      usage: { prompt_tokens: 40, completion_tokens: 20 },
    });

    await maybePlanRoutineWithLLM(
      { config, paths: p, memory, persona: "", agentBusy: false, providerOk: true, networkOk: true, onChange: () => undefined },
      morning,
    );

    expect(callLLM).toHaveBeenCalledTimes(1);
    expect(vi.mocked(callLLM).mock.calls[0]?.[2]).toMatchObject({ thinking: false });
    expect(vi.mocked(callLLM).mock.calls[0]?.[2]?.maxTokens).toBeGreaterThanOrEqual(480);
  });
});
