import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { ensureLayout, paths } from "../src/config.js";
import type { Paths } from "../src/config.js";
import { defaultLifeState, loadLife, saveLife } from "../src/life.js";
import {
  currentWakeEpoch,
  getWakeSignal,
  noteWake,
  onWake,
  recentlyWoke,
  resetWakeForTest,
  startWakeWatcher,
  stopWakeWatcher,
  WAKE_GAP_MS,
  type WakeEvent,
} from "../src/wake.js";

const roots: string[] = [];
const T0 = new Date("2026-11-18T13:00:00+08:00").getTime();

function tempPaths(): Paths {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-wake-"));
  roots.push(root);
  const p = paths(root);
  ensureLayout(p);
  return p;
}

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(T0);
  resetWakeForTest();
});

afterEach(() => {
  stopWakeWatcher();
  resetWakeForTest();
  vi.useRealTimers();
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe("wake watcher", () => {
  it("uses 10_000ms default threshold: ignores 6s jump and triggers on 11s jump", () => {
    expect(WAKE_GAP_MS).toBe(10_000);
    const p = tempPaths();
    startWakeWatcher(p, 1_000);
    const before = getWakeSignal();

    // 6s 跳变不误触发
    vi.setSystemTime(T0 + 6_000);
    vi.advanceTimersByTime(1_000);
    expect(before.aborted).toBe(false);
    expect(currentWakeEpoch()).toBe(0);

    // 11s 跳变触发唤醒
    vi.setSystemTime(T0 + 18_000);
    vi.advanceTimersByTime(1_000);
    expect(before.aborted).toBe(true);
    expect(getWakeSignal()).not.toBe(before);
    expect(currentWakeEpoch()).toBe(1);
    expect(recentlyWoke(T0 + 19_000)).toBe(true);
    expect(loadLife(p).lastWakeAt).toBe(T0 + 19_000);
  });

  it("stays quiet across normal heartbeats and backward clock adjustments", () => {
    const p = tempPaths();
    startWakeWatcher(p, 1_000);
    const before = getWakeSignal();

    vi.advanceTimersByTime(3_000);
    expect(getWakeSignal()).toBe(before);
    expect(before.aborted).toBe(false);

    // 系统时钟往回调时不误触发
    vi.setSystemTime(T0 - 5_000);
    vi.advanceTimersByTime(1_000);
    expect(getWakeSignal()).toBe(before);
    expect(before.aborted).toBe(false);
    expect(currentWakeEpoch()).toBe(0);
  });

  it("notifies onWake listeners with monotonic epochs, supports unsubscribe, and isolates errors", () => {
    const p = tempPaths();
    const events: WakeEvent[] = [];
    const badListener = vi.fn(() => {
      throw new Error("listener boom");
    });
    const unsubBad = onWake(badListener);
    const unsubGood = onWake((ev) => events.push(ev));

    const ev1 = noteWake(T0 + 12_000, 12_000, p);
    expect(ev1).toEqual({ epoch: 1, at: T0 + 12_000, gapMs: 12_000 });
    expect(events).toEqual([ev1]);
    expect(badListener).toHaveBeenCalledTimes(1);

    unsubBad();
    const ev2 = noteWake(T0 + 40_000, 28_000, p);
    expect(ev2.epoch).toBe(2);
    expect(events).toEqual([ev1, ev2]);

    unsubGood();
    noteWake(T0 + 60_000, 20_000, p);
    expect(events).toHaveLength(2);
  });

  it("persists life.lastWakeAt in noteWake without writing lastResumeGapAt", () => {
    const p = tempPaths();
    noteWake(T0 + 15_000, 15_000, p);
    const life = loadLife(p);
    expect(life.lastWakeAt).toBe(T0 + 15_000);
    expect(life.lastResumeGapAt).toBe(0);
  });

  it("does not increment wakeEpoch on startup when loading old life.lastWakeAt", () => {
    const p = tempPaths();
    const seeded = defaultLifeState();
    seeded.lastWakeAt = T0 - 60_000;
    saveLife(p, seeded);

    startWakeWatcher(p, 1_000);
    expect(currentWakeEpoch()).toBe(0);
    expect(recentlyWoke(T0)).toBe(true);
  });
});
