import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_CONFIG, ensureLayout, paths } from "../src/config.js";
import type { Paths } from "../src/config.js";
import { loadLife } from "../src/life.js";
import {
  getWakeSignal,
  recentlyWoke,
  resetWakeForTest,
  startWakeWatcher,
  stopWakeWatcher,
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
  it("detects a wall-clock jump and records the wake", () => {
    const p = tempPaths();
    startWakeWatcher(p, 1_000, 5_000);
    const before = getWakeSignal();

    vi.setSystemTime(T0 + 6_000);
    vi.advanceTimersByTime(1_000);

    expect(before.aborted).toBe(true);
    expect(getWakeSignal()).not.toBe(before);
    expect(recentlyWoke(T0 + 6_000)).toBe(true);
    expect(loadLife(p).lastWakeAt).toBeGreaterThanOrEqual(T0 + 6_000);
  });

  it("stays quiet across normal heartbeats", () => {
    const p = tempPaths();
    startWakeWatcher(p, 1_000, 5_000);
    const before = getWakeSignal();
    vi.advanceTimersByTime(3_000);
    expect(getWakeSignal()).toBe(before);
    expect(before.aborted).toBe(false);
  });
});
