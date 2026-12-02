import type { Paths } from "./config.js";
import { loadLife, saveLife } from "./life.js";

/** 相邻两次墙钟心跳超过这个间隔，就认为电脑刚睡醒。 */
export const WAKE_GAP_MS = 10_000;
/** 唤醒后这段时间内的失败，归因于睡眠/网络还没恢复。 */
export const WAKE_GRACE_MS = 120_000;

export interface WakeEvent {
  epoch: number;
  at: number;
  gapMs: number;
}

export type WakeListener = (event: WakeEvent) => void;

let controller = new AbortController();
let lastWakeAt = 0;
let wakeFailures = 0;
let wakeEpoch = 0;
let timer: ReturnType<typeof setInterval> | null = null;
let watchedPaths: Paths | null = null;
const listeners = new Set<WakeListener>();

/** 当前这一代的“唤醒信号”：一旦睡眠被检测到就会 abort，调用方据此中断请求。 */
export function getWakeSignal(): AbortSignal {
  return controller.signal;
}

export function currentWakeEpoch(): number {
  return wakeEpoch;
}

export function onWake(listener: WakeListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function recentlyWoke(now = Date.now(), windowMs = WAKE_GRACE_MS): boolean {
  return lastWakeAt > 0 && now - lastWakeAt <= windowMs;
}

export function wakeStartedAt(): number {
  return lastWakeAt;
}

export function noteSleepFailure(): void {
  wakeFailures += 1;
}

export function wakeStats(): { lastWakeAt: number; recentFailures: number } {
  return { lastWakeAt, recentFailures: wakeFailures };
}

/** 睡眠检测：中止所有在飞请求，递增 wakeEpoch，把这次唤醒记进 life.json，并通知订阅者。 */
export function noteWake(
  now = Date.now(),
  gapMs = WAKE_GAP_MS,
  p: Paths | null = watchedPaths,
): WakeEvent {
  wakeEpoch += 1;
  lastWakeAt = now;
  wakeFailures = 0;
  if (p) {
    const current = loadLife(p);
    current.lastWakeAt = now;
    // 软清理：不再写入 lastResumeGapAt
    saveLife(p, current);
  }
  controller.abort();
  controller = new AbortController();
  const event: WakeEvent = { epoch: wakeEpoch, at: now, gapMs };
  for (const listener of listeners) {
    try {
      listener(event);
    } catch {
      // 单个监听者异常不影响其他监听者或心跳循环
    }
  }
  return event;
}

/**
 * 1 秒一次的墙钟心跳。睡眠冻结进程但不冻结 Date.now()，
 * 所以相邻 tick 出现 10 秒以上的跳变，就是刚从睡眠里回来。
 */
export function startWakeWatcher(
  p: Paths,
  intervalMs = 1_000,
  gapMs = WAKE_GAP_MS,
): () => void {
  stopWakeWatcher();
  watchedPaths = p;
  const life = loadLife(p);
  if (life.lastWakeAt) lastWakeAt = life.lastWakeAt;
  let last = Date.now();
  timer = setInterval(() => {
    const now = Date.now();
    const delta = now - last;
    if (delta > gapMs) {
      noteWake(now, delta, p);
    }
    last = now;
  }, intervalMs);
  timer.unref?.();
  return stopWakeWatcher;
}

export function stopWakeWatcher(): void {
  if (timer) clearInterval(timer);
  timer = null;
  watchedPaths = null;
}

export function resetWakeForTest(): void {
  stopWakeWatcher();
  controller = new AbortController();
  lastWakeAt = 0;
  wakeFailures = 0;
  wakeEpoch = 0;
  watchedPaths = null;
  listeners.clear();
}
