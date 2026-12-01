import type { FastifyInstance } from "fastify";
import type { Paths } from "../config.js";
import type { ServerEvent } from "../events.js";
import { loadLife } from "../life.js";
import { loadMood } from "../mood.js";
import { getRhythm } from "../rhythm.js";
import { logicalDayKey } from "../schedule.js";
import { listStickers } from "../stickers.js";
import type { AppConfig } from "../types.js";
import {
  countUnreadDeskReplies,
  DeskValidationError,
  loadRoomDesk,
  markDeskSeen,
  placeDeskItem,
  placeDeskNote,
  removeDeskNote,
} from "./desk.js";
import { applyRoomInteraction, buildCoexistNote, deriveLiveView } from "./engine.js";
import { DESK_CATALOG } from "./items.js";
import { appendCoexistSession, loadCoexistSessions, loadRoomEnv, saveRoomEnv, summarizeRoomStats } from "./store.js";
import type {
  CoexistMode,
  CoexistSessionRecord,
  RoomCoexistGesture,
  RoomEnvState,
  RoomInteractAction,
  RoomInteractionResult,
  RoomSnapshot,
  RoomWeather,
} from "./types.js";

const VALID_ACTIONS = new Set<RoomInteractAction>([
  "toggle_lamp",
  "toggle_window",
  "set_weather",
  "toggle_record",
  "feed_fish",
  "poke",
  "coexist_gesture",
]);

const VALID_MODES = new Set<CoexistMode>(["25m", "45m", "endless"]);
const ZOMBIE_GRACE_MS = 10 * 60_000;

export interface RoomRouteDeps {
  paths: Paths;
  getConfig: () => AppConfig;
  broadcast: (event: ServerEvent) => void;
  onChange?: () => void;
}

function settleSession(
  p: Paths,
  config: AppConfig,
  env: RoomEnvState,
  endedAt: number,
  completed: boolean,
): { env: RoomEnvState; record: CoexistSessionRecord | null } {
  const active = env.activeSession;
  if (!active) return { env, record: null };

  const safeEndedAt = Math.max(active.startedAt, endedAt);
  const durationSec = Math.floor((safeEndedAt - active.startedAt) / 1000);
  let record: CoexistSessionRecord | null = null;

  if (durationSec >= 60) {
    record = {
      id: active.id,
      dayKey: logicalDayKey(config, safeEndedAt),
      mode: active.mode,
      startedAt: active.startedAt,
      endedAt: safeEndedAt,
      durationSec,
      completed,
      weather: env.weather,
      gestures: active.gestures,
      note: buildCoexistNote({
        mode: active.mode,
        durationSec,
        completed,
        weather: env.weather,
        gestures: active.gestures,
      }),
    };
    appendCoexistSession(p, record);
  }

  const nextEnv: RoomEnvState = {
    ...env,
    activeSession: null,
    updatedAt: Date.now(),
  };
  saveRoomEnv(p, nextEnv);
  return { env: nextEnv, record };
}

export function buildRoomSnapshot(p: Paths, config: AppConfig, now = Date.now()): RoomSnapshot {
  let env = loadRoomEnv(p);
  if (
    env.activeSession &&
    env.activeSession.mode !== "endless" &&
    env.activeSession.targetEndAt !== null &&
    now > env.activeSession.targetEndAt + ZOMBIE_GRACE_MS
  ) {
    env = settleSession(p, config, env, env.activeSession.targetEndAt, true).env;
  }

  const life = loadLife(p);
  const rhythm = getRhythm(config, life, now);
  const mood = loadMood(p, config);
  const live = deriveLiveView({
    env,
    rhythmPhase: rhythm.phase,
    mood,
    now,
    timezone: config.behavior.timezone,
  });

  const desk = loadRoomDesk(p, config, now);
  const unreadDeskReplies = countUnreadDeskReplies(desk);
  const sessions = loadCoexistSessions(p);
  const todayKey = logicalDayKey(config, now, life);
  const { recentSessions, stats } = summarizeRoomStats(sessions, todayKey);
  return { env, live, desk, unreadDeskReplies, recentSessions, stats };
}

export function registerRoomRoutes(app: FastifyInstance, deps: RoomRouteDeps): void {
  const { paths: p, getConfig, broadcast, onChange } = deps;

  app.get("/api/room", async () => {
    return buildRoomSnapshot(p, getConfig(), Date.now());
  });

  app.get("/api/room/catalog", async () => {
    return { catalog: DESK_CATALOG };
  });

  app.get("/api/room/desk", async () => {
    const now = Date.now();
    const config = getConfig();
    const desk = loadRoomDesk(p, config, now);
    return {
      desk,
      unreadDeskReplies: countUnreadDeskReplies(desk),
      catalog: DESK_CATALOG,
    };
  });

  app.post("/api/room/desk/item", async (request, reply) => {
    const body = (request.body ?? {}) as { catalogId?: string };
    const now = Date.now();
    const config = getConfig();
    try {
      const { feedback } = placeDeskItem(p, config, String(body.catalogId ?? ""), now);
      broadcast({ type: "room", scope: "desk", at: now });
      return {
        snapshot: buildRoomSnapshot(p, config, now),
        feedback,
      } satisfies RoomInteractionResult;
    } catch (error) {
      if (error instanceof DeskValidationError) {
        return reply.code(400).send({ error: error.message });
      }
      throw error;
    }
  });

  app.post("/api/room/desk/note", async (request, reply) => {
    const body = (request.body ?? {}) as { text?: string };
    const now = Date.now();
    const config = getConfig();
    try {
      const { feedback } = placeDeskNote(p, config, String(body.text ?? ""), now);
      broadcast({ type: "room", scope: "desk", at: now });
      return {
        snapshot: buildRoomSnapshot(p, config, now),
        feedback,
      } satisfies RoomInteractionResult;
    } catch (error) {
      if (error instanceof DeskValidationError) {
        return reply.code(400).send({ error: error.message });
      }
      throw error;
    }
  });

  app.delete("/api/room/desk/note/:id", async (request) => {
    const params = (request.params ?? {}) as { id?: string };
    const now = Date.now();
    const config = getConfig();
    const { removed } = removeDeskNote(p, config, String(params.id ?? ""), now);
    if (removed) {
      broadcast({ type: "room", scope: "desk", at: now });
      onChange?.();
    }
    return {
      ok: true,
      removed,
      snapshot: buildRoomSnapshot(p, config, now),
    };
  });

  app.post("/api/room/desk/seen", async () => {
    const now = Date.now();
    const config = getConfig();
    const { changed } = markDeskSeen(p, config, now);
    if (changed) {
      broadcast({ type: "room", scope: "desk", at: now });
      onChange?.();
    }
    return { ok: true, unreadDeskReplies: 0 };
  });

  app.post("/api/room/interact", async (request, reply) => {
    const body = (request.body ?? {}) as {
      action?: string;
      weather?: RoomWeather;
      gesture?: RoomCoexistGesture;
    };
    if (!body.action || !VALID_ACTIONS.has(body.action as RoomInteractAction)) {
      return reply.code(400).send({ error: "不支持的房间互动动作。" });
    }

    const now = Date.now();
    const config = getConfig();
    const env = loadRoomEnv(p);
    const life = loadLife(p);
    const rhythm = getRhythm(config, life, now);
    const mood = loadMood(p, config);
    const stickers = listStickers(p);

    const { nextEnv, feedback } = applyRoomInteraction({
      env,
      action: body.action as RoomInteractAction,
      weather: body.weather,
      gesture: body.gesture,
      rhythmPhase: rhythm.phase,
      mood,
      stickers,
      now,
      timezone: config.behavior.timezone,
    });

    saveRoomEnv(p, nextEnv);
    broadcast({ type: "room", scope: "state", at: now });

    const snapshot = buildRoomSnapshot(p, config, now);
    const result: RoomInteractionResult = { snapshot, feedback };
    return result;
  });

  app.post("/api/room/coexist/start", async (request, reply) => {
    const body = (request.body ?? {}) as { mode?: string };
    if (!body.mode || !VALID_MODES.has(body.mode as CoexistMode)) {
      return reply.code(400).send({ error: "不支持的陪坐模式。" });
    }

    const now = Date.now();
    const config = getConfig();
    const env = loadRoomEnv(p);
    const mode = body.mode as CoexistMode;

    if (!env.activeSession) {
      const durationMs = mode === "25m" ? 25 * 60_000 : mode === "45m" ? 45 * 60_000 : null;
      const nextEnv: RoomEnvState = {
        ...env,
        activeSession: {
          id: `cx-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
          mode,
          startedAt: now,
          targetEndAt: durationMs ? now + durationMs : null,
          gestures: 0,
        },
        updatedAt: now,
      };
      saveRoomEnv(p, nextEnv);
      broadcast({ type: "room", scope: "session", at: now });
    }

    return buildRoomSnapshot(p, config, now);
  });

  app.post("/api/room/coexist/stop", async (request) => {
    const body = (request.body ?? {}) as { completed?: boolean };
    const now = Date.now();
    const config = getConfig();
    const env = loadRoomEnv(p);
    const { record } = settleSession(p, config, env, now, Boolean(body.completed));
    broadcast({ type: "room", scope: "session", at: now });
    return {
      snapshot: buildRoomSnapshot(p, config, now),
      record,
    };
  });
}
