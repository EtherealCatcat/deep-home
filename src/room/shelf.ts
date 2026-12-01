import fs from "node:fs";
import path from "node:path";
import type { Paths } from "../config.js";
import { loadLife } from "../life.js";
import { loadRelationship } from "../relationship.js";
import { logicalDayKey } from "../schedule.js";
import { ensureDir, readJson, writeJson } from "../store.js";
import type { AppConfig } from "../types.js";
import { loadRoomDesk } from "./desk.js";
import { syncKeepsakes, toKeepsakeViews } from "./keepsakes.js";
import { loadCoexistSessions } from "./store.js";
import {
  DEFAULT_ROOM_SHELF,
  type RoomPin,
  type RoomShelfState,
  type RoomShelfView,
  type UnlockedKeepsake,
} from "./types.js";

export const MAX_ROOM_PINS = 24;
export const MAX_PIN_QUOTE_CHARS = 140;
export const MAX_PIN_CAPTION_CHARS = 60;
export const MAX_PIN_SOURCE_CHARS = 24;
export const MAX_PIN_IMAGE_BYTES = 4 * 1024 * 1024;
export const PIN_FILE_RE = /^[a-zA-Z0-9_-]+\.(png|jpg|webp)$/;

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

export class ShelfValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "ShelfValidationError";
  }
}

function shelfFile(p: Paths): string {
  return path.join(p.room, "shelf.json");
}

export function pinsDir(p: Paths): string {
  return path.join(p.room, "pins");
}

function charLen(text: string): number {
  return Array.from(text).length;
}

function cleanText(raw: unknown): string {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim() : "";
}

// ---------- 读写与归一 ----------

function normalizeKeepsake(raw: unknown): UnlockedKeepsake | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<UnlockedKeepsake>;
  if (typeof item.id !== "string" || !item.id) return null;
  return {
    id: item.id,
    unlockedAt: typeof item.unlockedAt === "number" && Number.isFinite(item.unlockedAt) ? item.unlockedAt : 0,
    date: typeof item.date === "string" && DAY_RE.test(item.date) ? item.date : "",
    seen: Boolean(item.seen),
  };
}

function normalizePin(raw: unknown): RoomPin | null {
  if (!raw || typeof raw !== "object") return null;
  const pin = raw as Partial<RoomPin>;
  if (typeof pin.id !== "string" || !pin.id) return null;
  if (pin.kind !== "quote" && pin.kind !== "photo") return null;
  const text = typeof pin.text === "string" ? pin.text : "";
  if (pin.kind === "quote" && !text) return null;
  const imageFile = typeof pin.imageFile === "string" && PIN_FILE_RE.test(pin.imageFile) ? pin.imageFile : undefined;
  if (pin.kind === "photo" && !imageFile) return null;
  return {
    id: pin.id,
    kind: pin.kind,
    text,
    ...(typeof pin.source === "string" && pin.source ? { source: pin.source } : {}),
    ...(imageFile ? { imageFile } : {}),
    createdAt: typeof pin.createdAt === "number" && Number.isFinite(pin.createdAt) ? pin.createdAt : 0,
    dayKey: typeof pin.dayKey === "string" ? pin.dayKey : "",
  };
}

export function normalizeRoomShelf(raw: Partial<RoomShelfState> | null | undefined): RoomShelfState {
  const input = raw ?? {};
  const seenIds = new Set<string>();
  const keepsakes: UnlockedKeepsake[] = [];
  for (const item of Array.isArray(input.keepsakes) ? input.keepsakes : []) {
    const k = normalizeKeepsake(item);
    if (!k || seenIds.has(k.id)) continue;
    seenIds.add(k.id);
    keepsakes.push(k);
  }
  const pins = Array.isArray(input.pins)
    ? input.pins.map(normalizePin).filter((v): v is RoomPin => v !== null).slice(0, MAX_ROOM_PINS)
    : [];
  return {
    keepsakes,
    pins,
    updatedAt: typeof input.updatedAt === "number" && Number.isFinite(input.updatedAt) ? input.updatedAt : 0,
  };
}

export function loadRoomShelf(p: Paths): RoomShelfState {
  return normalizeRoomShelf(readJson<Partial<RoomShelfState>>(shelfFile(p), DEFAULT_ROOM_SHELF));
}

export function saveRoomShelf(p: Paths, shelf: RoomShelfState): void {
  writeJson(shelfFile(p), shelf);
}

export function countUnreadKeepsakes(shelf: RoomShelfState): number {
  return shelf.keepsakes.filter((k) => !k.seen).length;
}

export function toShelfView(shelf: RoomShelfState): RoomShelfView {
  return { keepsakes: toKeepsakeViews(shelf.keepsakes), pins: shelf.pins, updatedAt: shelf.updatedAt };
}

// ---------- 纪念物同步（单向只读外部状态） ----------

/**
 * 读取关系、陪坐记录与书桌留物，幂等补齐纪念物；只写 shelf.json，绝不回写 relationship。
 */
export function syncRoomKeepsakes(
  p: Paths,
  config: AppConfig,
  now = Date.now(),
): { shelf: RoomShelfState; added: UnlockedKeepsake[] } {
  const relationship = loadRelationship(p, config);
  const todayKey = logicalDayKey(config, now, loadLife(p));
  const sessions = loadCoexistSessions(p)
    .slice()
    .sort((a, b) => a.endedAt - b.endedAt)
    .map((s) => ({ dayKey: s.dayKey, durationSec: s.durationSec }));

  const desk = loadRoomDesk(p, config, now);
  const seenGiftIds = new Set<string>();
  const noticed = [...(desk.archivedItems ?? []), ...desk.items]
    .filter((item) => {
      if (item.status !== "noticed" || seenGiftIds.has(item.id)) return false;
      seenGiftIds.add(item.id);
      return true;
    })
    .sort((a, b) => (a.noticedAt ?? a.placedAt) - (b.noticedAt ?? b.placedAt));
  const noticedGiftDays = noticed.map((item) => logicalDayKey(config, item.noticedAt ?? item.placedAt));

  const current = loadRoomShelf(p);
  const result = syncKeepsakes(
    current,
    { relationship, coexistSessions: sessions, noticedGiftDays, todayKey },
    now,
  );
  if (result.added.length) saveRoomShelf(p, result.shelf);
  return result;
}

export function markShelfSeen(p: Paths, now = Date.now()): { shelf: RoomShelfState; changed: boolean } {
  const shelf = loadRoomShelf(p);
  if (!shelf.keepsakes.some((k) => !k.seen)) return { shelf, changed: false };
  const next: RoomShelfState = {
    ...shelf,
    keepsakes: shelf.keepsakes.map((k) => (k.seen ? k : { ...k, seen: true })),
    updatedAt: now,
  };
  saveRoomShelf(p, next);
  return { shelf: next, changed: true };
}

// ---------- 墙面剪报 ----------

function detectPinMime(data: Buffer): { mime: string; ext: "png" | "jpg" | "webp" } | null {
  if (data.length >= 8 && data[0] === 0x89 && data[1] === 0x50 && data[2] === 0x4e && data[3] === 0x47) {
    return { mime: "image/png", ext: "png" };
  }
  if (data.length >= 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) {
    return { mime: "image/jpeg", ext: "jpg" };
  }
  if (data.length >= 12 && data.toString("ascii", 0, 4) === "RIFF" && data.toString("ascii", 8, 12) === "WEBP") {
    return { mime: "image/webp", ext: "webp" };
  }
  return null;
}

/** 解析并校验 dataUrl：仅 PNG/JPEG/WebP，按魔数判断真实格式，≤ 4MB。 */
export function decodePinImage(dataUrl: unknown): { data: Buffer; ext: "png" | "jpg" | "webp" } {
  const raw = typeof dataUrl === "string" ? dataUrl.trim() : "";
  const match = /^data:image\/(?:png|jpeg|jpg|webp);base64,([A-Za-z0-9+/=\s]+)$/.exec(raw);
  if (!match) throw new ShelfValidationError("只支持 PNG、JPEG 或 WebP 图片。");
  // base64 长度先粗筛，避免为超大字符串分配内存
  if (match[1].length > Math.ceil((MAX_PIN_IMAGE_BYTES * 4) / 3) + 16) {
    throw new ShelfValidationError("照片不要超过 4MB。");
  }
  const data = Buffer.from(match[1], "base64");
  if (!data.length) throw new ShelfValidationError("这张照片是空的。");
  if (data.length > MAX_PIN_IMAGE_BYTES) throw new ShelfValidationError("照片不要超过 4MB。");
  const detected = detectPinMime(data);
  if (!detected) throw new ShelfValidationError("看起来不是有效的图片文件。");
  return { data, ext: detected.ext };
}

function writePinFile(p: Paths, file: string, data: Buffer): void {
  const dir = pinsDir(p);
  ensureDir(dir);
  const target = path.join(dir, file);
  const tmp = `${target}.${process.pid}.${Date.now()}.tmp`;
  fs.writeFileSync(tmp, data, { mode: 0o600 });
  fs.renameSync(tmp, target);
}

function removePinFile(p: Paths, file: string | undefined): void {
  if (!file || !PIN_FILE_RE.test(file)) return;
  try {
    fs.rmSync(path.join(pinsDir(p), file), { force: true });
  } catch {
    // 文件已不在
  }
}

/** 安全解析剪报图片路径：文件名白名单 + 目录归属校验。 */
export function resolvePinFile(p: Paths, file: string): { path: string; mime: string } | null {
  if (typeof file !== "string" || !PIN_FILE_RE.test(file)) return null;
  const dir = path.resolve(pinsDir(p));
  const target = path.resolve(dir, file);
  if (path.dirname(target) !== dir) return null;
  if (!fs.existsSync(target)) return null;
  const ext = path.extname(file).slice(1);
  const mime = ext === "png" ? "image/png" : ext === "webp" ? "image/webp" : "image/jpeg";
  return { path: target, mime };
}

function cleanSource(raw: unknown): string | undefined {
  const text = cleanText(raw);
  if (!text) return undefined;
  if (charLen(text) > MAX_PIN_SOURCE_CHARS) {
    throw new ShelfValidationError(`来源标签最多 ${MAX_PIN_SOURCE_CHARS} 个字。`);
  }
  return text;
}

function validatePinText(kind: RoomPin["kind"], raw: unknown): string {
  const text = cleanText(raw);
  if (kind === "quote") {
    if (!text) throw new ShelfValidationError("想钉的那句话还是空的。");
    if (charLen(text) > MAX_PIN_QUOTE_CHARS) {
      throw new ShelfValidationError(`一句话最多 ${MAX_PIN_QUOTE_CHARS} 字，挑最想留下的那段吧。`);
    }
  } else if (charLen(text) > MAX_PIN_CAPTION_CHARS) {
    throw new ShelfValidationError(`图注最多 ${MAX_PIN_CAPTION_CHARS} 字。`);
  }
  return text;
}

export interface AddPinInput {
  kind?: unknown;
  text?: unknown;
  source?: unknown;
  dataUrl?: unknown;
}

export function addRoomPin(
  p: Paths,
  config: AppConfig,
  input: AddPinInput,
  now = Date.now(),
): { pin: RoomPin; shelf: RoomShelfState } {
  const kind = input.kind === "photo" ? "photo" : input.kind === "quote" ? "quote" : null;
  if (!kind) throw new ShelfValidationError("只能钉一句话或一张照片。");

  const shelf = loadRoomShelf(p);
  if (shelf.pins.length >= MAX_ROOM_PINS) {
    throw new ShelfValidationError(`软木板上已经钉满 ${MAX_ROOM_PINS} 张了，先取下几张旧的吧。`);
  }

  const text = validatePinText(kind, input.text);
  const source = cleanSource(input.source);
  const id = `pin-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

  let imageFile: string | undefined;
  if (kind === "photo") {
    const { data, ext } = decodePinImage(input.dataUrl);
    imageFile = `${id}.${ext}`;
    writePinFile(p, imageFile, data);
  }

  const pin: RoomPin = {
    id,
    kind,
    text,
    ...(source ? { source } : {}),
    ...(imageFile ? { imageFile } : {}),
    createdAt: now,
    dayKey: logicalDayKey(config, now, loadLife(p)),
  };
  const next: RoomShelfState = { ...shelf, pins: [pin, ...shelf.pins], updatedAt: now };
  try {
    saveRoomShelf(p, next);
  } catch (error) {
    removePinFile(p, imageFile);
    throw error;
  }
  return { pin, shelf: next };
}

export function updateRoomPin(
  p: Paths,
  id: string,
  patch: { text?: unknown; source?: unknown },
  now = Date.now(),
): { pin: RoomPin; shelf: RoomShelfState } | null {
  const shelf = loadRoomShelf(p);
  const target = shelf.pins.find((pin) => pin.id === id);
  if (!target) return null;

  const nextPin: RoomPin = { ...target };
  if (patch.text !== undefined) nextPin.text = validatePinText(target.kind, patch.text);
  if (patch.source !== undefined) {
    const source = cleanSource(patch.source);
    if (source) nextPin.source = source;
    else delete nextPin.source;
  }

  const next: RoomShelfState = {
    ...shelf,
    pins: shelf.pins.map((pin) => (pin.id === id ? nextPin : pin)),
    updatedAt: now,
  };
  saveRoomShelf(p, next);
  return { pin: nextPin, shelf: next };
}

export function removeRoomPin(
  p: Paths,
  id: string,
  now = Date.now(),
): { shelf: RoomShelfState; removed: boolean } {
  const shelf = loadRoomShelf(p);
  const target = shelf.pins.find((pin) => pin.id === id);
  if (!target) return { shelf, removed: false };
  const next: RoomShelfState = { ...shelf, pins: shelf.pins.filter((pin) => pin.id !== id), updatedAt: now };
  saveRoomShelf(p, next);
  if (target.kind === "photo") removePinFile(p, target.imageFile);
  return { shelf: next, removed: true };
}
