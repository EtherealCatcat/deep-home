import path from "node:path";
import type { Paths } from "../config.js";
import { appendJsonl, readJson, readJsonl, writeJson } from "../store.js";
import {
  DEFAULT_ROOM_ENV,
  type ActiveCoexistSession,
  type CoexistMode,
  type CoexistSessionRecord,
  type RoomEnvState,
  type RoomWeather,
} from "./types.js";

const VALID_WEATHERS = new Set<RoomWeather>(["clear", "breeze", "rain", "sea"]);
const VALID_MODES = new Set<CoexistMode>(["25m", "45m", "endless"]);

function stateFile(p: Paths): string {
  return path.join(p.room, "state.json");
}

function sessionsFile(p: Paths): string {
  return path.join(p.room, "sessions.jsonl");
}

function normalizeSession(raw: unknown): ActiveCoexistSession | null {
  if (!raw || typeof raw !== "object") return null;
  const s = raw as Partial<ActiveCoexistSession>;
  if (typeof s.id !== "string" || !s.id) return null;
  if (!s.mode || !VALID_MODES.has(s.mode)) return null;
  if (typeof s.startedAt !== "number" || !Number.isFinite(s.startedAt)) return null;
  const targetEndAt =
    s.targetEndAt === null
      ? null
      : typeof s.targetEndAt === "number" && Number.isFinite(s.targetEndAt)
        ? s.targetEndAt
        : null;
  return {
    id: s.id,
    mode: s.mode,
    startedAt: s.startedAt,
    targetEndAt,
    gestures: typeof s.gestures === "number" && Number.isFinite(s.gestures) ? Math.max(0, Math.floor(s.gestures)) : 0,
  };
}

export function normalizeRoomEnv(raw: Partial<RoomEnvState> | null | undefined): RoomEnvState {
  const input = raw ?? {};
  return {
    lampOn: typeof input.lampOn === "boolean" ? input.lampOn : DEFAULT_ROOM_ENV.lampOn,
    windowOpen: typeof input.windowOpen === "boolean" ? input.windowOpen : DEFAULT_ROOM_ENV.windowOpen,
    weather: input.weather && VALID_WEATHERS.has(input.weather) ? input.weather : DEFAULT_ROOM_ENV.weather,
    recordPlaying: typeof input.recordPlaying === "boolean" ? input.recordPlaying : DEFAULT_ROOM_ENV.recordPlaying,
    lastFishFedAt: typeof input.lastFishFedAt === "number" && Number.isFinite(input.lastFishFedAt) ? input.lastFishFedAt : 0,
    lastTuckedAt: typeof input.lastTuckedAt === "number" && Number.isFinite(input.lastTuckedAt) ? input.lastTuckedAt : 0,
    lastPokeAt: typeof input.lastPokeAt === "number" && Number.isFinite(input.lastPokeAt) ? input.lastPokeAt : 0,
    activeSession: normalizeSession(input.activeSession),
    updatedAt: typeof input.updatedAt === "number" && Number.isFinite(input.updatedAt) ? input.updatedAt : 0,
  };
}

export function loadRoomEnv(p: Paths): RoomEnvState {
  const raw = readJson<Partial<RoomEnvState>>(stateFile(p), {});
  return normalizeRoomEnv(raw);
}

export function saveRoomEnv(p: Paths, env: RoomEnvState): void {
  writeJson(stateFile(p), env);
}

export function loadCoexistSessions(p: Paths): CoexistSessionRecord[] {
  return readJsonl<CoexistSessionRecord>(sessionsFile(p)).filter(
    (item) => Boolean(item && typeof item.id === "string" && typeof item.durationSec === "number"),
  );
}

export function appendCoexistSession(p: Paths, record: CoexistSessionRecord): void {
  appendJsonl(sessionsFile(p), record);
}

export function summarizeRoomStats(
  sessions: CoexistSessionRecord[],
  todayKey: string,
): {
  recentSessions: CoexistSessionRecord[];
  stats: { todayMinutes: number; totalMinutes: number; totalSessions: number };
} {
  let todaySec = 0;
  let totalSec = 0;
  for (const s of sessions) {
    const sec = Math.max(0, s.durationSec);
    totalSec += sec;
    if (s.dayKey === todayKey) todaySec += sec;
  }
  const recentSessions = sessions.slice(-5).reverse();
  return {
    recentSessions,
    stats: {
      todayMinutes: Math.round(todaySec / 60),
      totalMinutes: Math.round(totalSec / 60),
      totalSessions: sessions.length,
    },
  };
}
