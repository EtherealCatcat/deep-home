import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, ensureLayout, paths } from "../src/config.js";
import type { ServerEvent } from "../src/events.js";
import { applyRoomInteraction, deriveLiveView } from "../src/room/engine.js";
import { buildRoomSnapshot, registerRoomRoutes } from "../src/room/routes.js";
import {
  appendCoexistSession,
  loadCoexistSessions,
  loadRoomEnv,
  saveRoomEnv,
  summarizeRoomStats,
} from "../src/room/store.js";
import { DEFAULT_ROOM_ENV } from "../src/room/types.js";
import type { MoodState } from "../src/types.js";

const tempDirs: string[] = [];

function makeTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-room-"));
  tempDirs.push(dir);
  const p = paths(dir);
  ensureLayout(p);
  return p;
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

describe("room engine deriveLiveView", () => {
  const baseNow = new Date("2026-12-01T14:05:00+08:00").getTime();

  it("forces sleeping posture and disables poke when asleep", () => {
    const live = deriveLiveView({
      env: { ...DEFAULT_ROOM_ENV, activeSession: { id: "s1", mode: "25m", startedAt: baseNow, targetEndAt: baseNow + 1500_000, gestures: 0 } },
      rhythmPhase: "asleep",
      mood: makeMood(80),
      now: baseNow,
      timezone: "Asia/Shanghai",
    });
    expect(live.posture).toBe("sleeping");
    expect(live.anchor).toBe("bed");
    expect(live.canPoke).toBe(false);
  });

  it("keeps posture stable within the same 30-minute bucket", () => {
    const first = deriveLiveView({
      env: DEFAULT_ROOM_ENV,
      rhythmPhase: "awake",
      mood: makeMood(65),
      now: baseNow,
      timezone: "Asia/Shanghai",
    });
    const second = deriveLiveView({
      env: DEFAULT_ROOM_ENV,
      rhythmPhase: "awake",
      mood: makeMood(65),
      now: baseNow + 10 * 60_000,
      timezone: "Asia/Shanghai",
    });
    expect(first.posture).toBe(second.posture);
    expect(first.anchor).toBe(second.anchor);
  });

  it("returns coexisting posture when activeSession is running and awake", () => {
    const live = deriveLiveView({
      env: {
        ...DEFAULT_ROOM_ENV,
        activeSession: {
          id: "cx-1",
          mode: "25m",
          startedAt: baseNow,
          targetEndAt: baseNow + 25 * 60_000,
          gestures: 0,
        },
      },
      rhythmPhase: "awake",
      mood: makeMood(65),
      now: baseNow,
      timezone: "Asia/Shanghai",
    });
    expect(live.posture).toBe("coexisting");
    expect(live.anchor).toBe("desk");
  });

  it("selects from low-mood pool when mood.base < 44", () => {
    const live = deriveLiveView({
      env: DEFAULT_ROOM_ENV,
      rhythmPhase: "awake",
      mood: makeMood(35),
      now: baseNow,
      timezone: "Asia/Shanghai",
    });
    expect(["bed_curled", "window_gazing", "tank_watching"]).toContain(live.posture);
    expect(live.moodTone).toBe("low");
  });
});

describe("room interactions", () => {
  const now = new Date("2026-12-01T21:00:00+08:00").getTime();

  it("turns poke into tuck-in when asleep", () => {
    const { nextEnv, feedback } = applyRoomInteraction({
      env: DEFAULT_ROOM_ENV,
      action: "poke",
      rhythmPhase: "asleep",
      mood: makeMood(60),
      stickers: [],
      now,
      timezone: "Asia/Shanghai",
    });
    expect(nextEnv.lastTuckedAt).toBe(now);
    expect(feedback.animation).toBe("tuck");
  });

  it("returns gentle hint on repeated fish feeding within 20 minutes", () => {
    const first = applyRoomInteraction({
      env: DEFAULT_ROOM_ENV,
      action: "feed_fish",
      rhythmPhase: "awake",
      mood: makeMood(60),
      stickers: [],
      now,
      timezone: "Asia/Shanghai",
    });
    expect(first.nextEnv.lastFishFedAt).toBe(now);

    const second = applyRoomInteraction({
      env: first.nextEnv,
      action: "feed_fish",
      rhythmPhase: "awake",
      mood: makeMood(60),
      stickers: [],
      now: now + 5 * 60_000,
      timezone: "Asia/Shanghai",
    });
    expect(second.nextEnv.lastFishFedAt).toBe(now);
    expect(second.feedback.animation).toBe("bubbles");
  });
});

describe("room store, coexist routes, and zombie settlement", () => {
  it("persists state.json and sessions.jsonl atomically", () => {
    const p = makeTempPaths();
    const env = { ...DEFAULT_ROOM_ENV, lampOn: false, weather: "rain" as const, updatedAt: 1234 };
    saveRoomEnv(p, env);
    expect(loadRoomEnv(p)).toEqual(env);

    appendCoexistSession(p, {
      id: "cx-1",
      dayKey: "2026-12-01",
      mode: "25m",
      startedAt: 1000,
      endedAt: 1501_000,
      durationSec: 1500,
      completed: true,
      weather: "rain",
      gestures: 2,
      note: "雨声里一起待了 25 分钟。",
    });
    const sessions = loadCoexistSessions(p);
    expect(sessions).toHaveLength(1);
    const summary = summarizeRoomStats(sessions, "2026-12-01");
    expect(summary.stats.todayMinutes).toBe(25);
    expect(summary.stats.totalMinutes).toBe(25);
    expect(summary.stats.totalSessions).toBe(1);
  });

  it("does not record coexist session under 60s, but records >= 60s", async () => {
    const p = makeTempPaths();
    const app = Fastify();
    const events: ServerEvent[] = [];
    registerRoomRoutes(app, {
      paths: p,
      getConfig: () => DEFAULT_CONFIG,
      broadcast: (e) => events.push(e),
    });

    // Start & immediately stop (< 60s)
    const startRes = await app.inject({
      method: "POST",
      url: "/api/room/coexist/start",
      payload: { mode: "25m" },
    });
    expect(startRes.statusCode).toBe(200);
    const stopShortRes = await app.inject({
      method: "POST",
      url: "/api/room/coexist/stop",
      payload: { completed: false },
    });
    expect(stopShortRes.statusCode).toBe(200);
    expect(stopShortRes.json().record).toBeNull();
    expect(loadCoexistSessions(p)).toHaveLength(0);

    // Seed a session started 3 minutes ago, then stop
    const env = loadRoomEnv(p);
    const threeMinAgo = Date.now() - 180_000;
    saveRoomEnv(p, {
      ...env,
      activeSession: {
        id: "cx-valid",
        mode: "endless",
        startedAt: threeMinAgo,
        targetEndAt: null,
        gestures: 1,
      },
    });
    const stopValidRes = await app.inject({
      method: "POST",
      url: "/api/room/coexist/stop",
      payload: { completed: false },
    });
    expect(stopValidRes.statusCode).toBe(200);
    const body = stopValidRes.json();
    expect(body.record).not.toBeNull();
    expect(body.snapshot.stats.totalSessions).toBe(1);
    expect(body.snapshot.stats.todayMinutes).toBeGreaterThanOrEqual(3);
    expect(events.some((e) => e.type === "room" && e.scope === "session")).toBe(true);
    await app.close();
  });

  it("auto-archives expired timed activeSession on read", () => {
    const p = makeTempPaths();
    const startedAt = new Date("2026-12-01T10:00:00+08:00").getTime();
    const targetEndAt = startedAt + 25 * 60_000;
    saveRoomEnv(p, {
      ...DEFAULT_ROOM_ENV,
      activeSession: {
        id: "cx-zombie",
        mode: "25m",
        startedAt,
        targetEndAt,
        gestures: 0,
      },
    });

    const nowAfterGrace = targetEndAt + 11 * 60_000;
    const snap = buildRoomSnapshot(p, DEFAULT_CONFIG, nowAfterGrace);
    expect(snap.env.activeSession).toBeNull();
    expect(snap.stats.totalSessions).toBe(1);
    expect(snap.stats.totalMinutes).toBe(25);
    expect(snap.recentSessions[0]?.completed).toBe(true);
  });
});
