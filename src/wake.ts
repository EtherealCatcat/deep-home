import type { Paths } from "./config.js";
import { loadLife, saveLife } from "./life.js";

/** 相邻两次墙钟心跳超过这个间隔，就认为电脑刚睡醒。 */
const WAKE_GAP_MS = 5_000;
/** 唤醒后这段时间内的失败，归因于睡眠/网络还没恢复。 */
const WAKE_GRACE_MS = 120_000;

let controller = new AbortController();
let lastWakeAt = 0;
let wakeFailures = 0;
let timer: ReturnType<typeof setInterval> | null = null;

/** 当前这一代的“唤醒信号”：一旦睡眠被检测到就会 abort，调用方据此中断请求。 */
export function getWakeSignal(): AbortSignal {
  return controller.signal;
}

export function isSleepAbort(): boolean {
  return controller.signal.aborted;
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

/** 睡眠检测：中止所有在飞请求，并把这次唤醒记进 life.json。 */
export function noteWake(now = Date.now()): void {
  lastWakeAt = now;
  wakeFailures = 0;
  controller.abort();
  controller = new AbortController();
}

/**
 * 1 秒一次的墙钟心跳。睡眠冻结进程但不冻结 Date.now()，
 * 所以相邻 tick 出现 5 秒以上的跳变，就是刚从睡眠里回来。
 */
export function startWakeWatcher(p: Paths, intervalMs = 1_000, gapMs = WAKE_GAP_MS): () => void {
  stopWakeWatcher();
  const life = loadLife(p);
  if (life.lastWakeAt) lastWakeAt = life.lastWakeAt;
  let last = Date.now();
  timer = setInterval(() => {
    const now = Date.now();
    if (now - last > gapMs) {
      lastWakeAt = now;
      wakeFailures = 0;
      const current = loadLife(p);
      current.lastWakeAt = now;
      current.lastResumeGapAt = now;
      saveLife(p, current);
      controller.abort();
      controller = new AbortController();
    }
    last = now;
  }, intervalMs);
  timer.unref?.();
  return stopWakeWatcher;
}

export function stopWakeWatcher(): void {
  if (timer) clearInterval(timer);
  timer = null;
}

export function resetWakeForTest(): void {
  stopWakeWatcher();
  controller = new AbortController();
  lastWakeAt = 0;
  wakeFailures = 0;
}
