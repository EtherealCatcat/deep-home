import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { ChatAgent } from "../src/agent.js";
import { DEFAULT_CONFIG, ensureLayout, paths } from "../src/config.js";
import type { Paths } from "../src/config.js";
import { defaultLifeState, loadLife, saveLife } from "../src/life.js";
import { probeProviderReachable } from "../src/llm.js";
import type { MemoryStore } from "../src/memory.js";
import { Scheduler } from "../src/scheduler.js";
import { noteWake, resetWakeForTest, stopWakeWatcher } from "../src/wake.js";

vi.mock("../src/llm.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/llm.js")>();
  return {
    ...actual,
    probeProviderReachable: vi.fn(),
  };
});

const roots: string[] = [];
const T0 = new Date("2026-12-01T14:00:00+08:00").getTime();

function createScheduler(p: Paths, config = structuredClone(DEFAULT_CONFIG)) {
  config.web.ownTimeEnabled = true;
  config.life.diaryEnabled = false;
  config.speak.enabled = false;
  const runOwnTime = vi.fn(async () => ({ ok: true, summary: "", shares: [] }));
  const agent = {
    busy: false,
    isHolding: () => false,
    say: vi.fn(async () => {}),
    runOwnTime,
  } as unknown as ChatAgent;
  const onChange = vi.fn();
  const scheduler = new Scheduler({
    config,
    paths: p,
    memory: { readCore: () => ({ owner: "", me: "", we: "" }) } as unknown as MemoryStore,
    persona: "",
    agent,
    emit: () => {},
    onChange,
  });
  return { scheduler, onChange, runOwnTime, config };
}

function tempPaths(): Paths {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-sched-wake-"));
  roots.push(root);
  const p = paths(root);
  ensureLayout(p);
  return p;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  resetWakeForTest();
  vi.mocked(probeProviderReachable).mockReset();
});

afterEach(() => {
  stopWakeWatcher();
  resetWakeForTest();
  vi.useRealTimers();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("scheduler wake integration", () => {
  it("runs probeProviderReachable 3s after noteWake and skips own/speak when offline", async () => {
    const p = tempPaths();
    const { scheduler, onChange, runOwnTime } = createScheduler(p);
    vi.mocked(probeProviderReachable).mockResolvedValue({
      reachable: false,
      kind: "unreachable",
    });

    scheduler.start();
    // 跳过 start() 自带的 1500ms 初始 tick
    await vi.advanceTimersByTimeAsync(1_600);
    expect(probeProviderReachable).not.toHaveBeenCalled();

    // 模拟 30 秒短睡眠后唤醒
    vi.setSystemTime(T0 + 30_000);
    noteWake(T0 + 30_000, 30_000, p);

    // 3 秒窗口内尚未触发探活
    await vi.advanceTimersByTimeAsync(2_500);
    expect(probeProviderReachable).not.toHaveBeenCalled();

    // 到达 3 秒后触发唤醒 tick 并探活
    await vi.advanceTimersByTimeAsync(600);
    expect(probeProviderReachable).toHaveBeenCalledTimes(1);
    expect(runOwnTime).not.toHaveBeenCalled();
    expect(onChange).toHaveBeenCalled();

    scheduler.stop();
  });

  it("does not trigger wake probe on process restart even if life.lastTick is 10 minutes old", async () => {
    const p = tempPaths();
    const life = defaultLifeState();
    life.lastTick = T0 - 10 * 60_000;
    saveLife(p, life);

    const { scheduler } = createScheduler(p);
    await scheduler.tick();

    expect(probeProviderReachable).not.toHaveBeenCalled();
    expect(loadLife(p).lastTick).toBe(T0);
  });

  it("preserves newer life.lastWakeAt written while probeProviderReachable is pending", async () => {
    const p = tempPaths();
    const { scheduler } = createScheduler(p);

    let resolveProbe!: (v: { reachable: boolean; status?: number; kind: "ok" }) => void;
    vi.mocked(probeProviderReachable).mockImplementation(
      () =>
        new Promise((resolve) => {
          resolveProbe = resolve;
        }),
    );

    noteWake(T0 + 10_000, 10_000, p);
    const tickPromise = scheduler.tick();

    // probe 挂起期间又发生一次唤醒写入更新的 lastWakeAt
    const newerWakeAt = T0 + 25_000;
    vi.setSystemTime(newerWakeAt);
    noteWake(newerWakeAt, 15_000, p);

    resolveProbe({ reachable: true, status: 200, kind: "ok" });
    await tickPromise;

    const life = loadLife(p);
    expect(life.lastWakeAt).toBe(newerWakeAt);
    expect(life.lastTick).toBe(T0);
  });
});
