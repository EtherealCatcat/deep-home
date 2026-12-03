import path from "node:path";
import type { Paths } from "../config.js";
import { loadLife } from "../life.js";
import { logicalDayKey } from "../schedule.js";
import { readJson, writeJson } from "../store.js";
import type { AppConfig } from "../types.js";
import { findDeskCatalogItem } from "./items.js";
import {
  DEFAULT_ROOM_DESK,
  type DeskPlacedItem,
  type DeskReplyEntry,
  type DeskStickyNote,
  type RoomDeskState,
  type RoomInteractionResult,
} from "./types.js";

export const MAX_DAILY_DESK_ITEMS = 2;
export const MAX_DAILY_DESK_NOTES = 2;
export const MAX_DAILY_DESK_REPLIES = 3;
export const MAX_DAILY_DESK_FAILURES = 2;
export const MAX_VISIBLE_DESK_ITEMS = 3;
export const MAX_VISIBLE_DESK_NOTES = 3;
export const MAX_DESK_REPLIES = 30;
export const MAX_DESK_ARCHIVE = 20;
export const MAX_DESK_NOTE_CHARS = 40;

export class DeskValidationError extends Error {
  readonly statusCode = 400;
  constructor(message: string) {
    super(message);
    this.name = "DeskValidationError";
  }
}

function deskFile(p: Paths): string {
  return path.join(p.room, "desk.json");
}

function normalizePlacedItem(raw: unknown): DeskPlacedItem | null {
  if (!raw || typeof raw !== "object") return null;
  const item = raw as Partial<DeskPlacedItem>;
  if (typeof item.id !== "string" || !item.id) return null;
  if (typeof item.catalogId !== "string" || !item.catalogId) return null;
  if (typeof item.name !== "string" || !item.name) return null;
  if (typeof item.placedAt !== "number" || !Number.isFinite(item.placedAt)) return null;
  return {
    id: item.id,
    catalogId: item.catalogId,
    name: item.name,
    placedAt: item.placedAt,
    dayKey: typeof item.dayKey === "string" ? item.dayKey : "",
    status: item.status === "noticed" ? "noticed" : "waiting",
    ...(typeof item.outcome === "string" && item.outcome ? { outcome: item.outcome } : {}),
    ...(typeof item.noticedAt === "number" && Number.isFinite(item.noticedAt) ? { noticedAt: item.noticedAt } : {}),
  };
}

function normalizeStickyNote(raw: unknown): DeskStickyNote | null {
  if (!raw || typeof raw !== "object") return null;
  const note = raw as Partial<DeskStickyNote>;
  if (typeof note.id !== "string" || !note.id) return null;
  if (typeof note.text !== "string" || !note.text) return null;
  if (typeof note.createdAt !== "number" || !Number.isFinite(note.createdAt)) return null;
  const status = note.status === "replied" ? "replied" : "waiting";
  return {
    id: note.id,
    text: note.text,
    createdAt: note.createdAt,
    dayKey: typeof note.dayKey === "string" ? note.dayKey : "",
    status,
    ...(typeof note.replyText === "string" && note.replyText ? { replyText: note.replyText } : {}),
    ...(typeof note.repliedAt === "number" && Number.isFinite(note.repliedAt) ? { repliedAt: note.repliedAt } : {}),
    seenByOwner: typeof note.seenByOwner === "boolean" ? note.seenByOwner : status !== "replied",
  };
}

function normalizeReplyEntry(raw: unknown): DeskReplyEntry | null {
  if (!raw || typeof raw !== "object") return null;
  const entry = raw as Partial<DeskReplyEntry>;
  if (typeof entry.id !== "string" || !entry.id) return null;
  if (typeof entry.replyText !== "string" || !entry.replyText) return null;
  if (typeof entry.createdAt !== "number" || !Number.isFinite(entry.createdAt)) return null;
  return {
    id: entry.id,
    dayKey: typeof entry.dayKey === "string" ? entry.dayKey : "",
    createdAt: entry.createdAt,
    replyText: entry.replyText,
    referencedItemIds: Array.isArray(entry.referencedItemIds)
      ? entry.referencedItemIds.filter((v): v is string => typeof v === "string")
      : [],
    referencedNoteIds: Array.isArray(entry.referencedNoteIds)
      ? entry.referencedNoteIds.filter((v): v is string => typeof v === "string")
      : [],
    seen: Boolean(entry.seen),
  };
}

export function normalizeRoomDesk(raw: Partial<RoomDeskState> | null | undefined, todayKey: string): RoomDeskState {
  const input = raw ?? {};
  const items = Array.isArray(input.items)
    ? input.items.map(normalizePlacedItem).filter((v): v is DeskPlacedItem => v !== null)
    : [];
  const notes = Array.isArray(input.notes)
    ? input.notes.map(normalizeStickyNote).filter((v): v is DeskStickyNote => v !== null)
    : [];
  const replies = Array.isArray(input.replies)
    ? input.replies.map(normalizeReplyEntry).filter((v): v is DeskReplyEntry => v !== null).slice(0, MAX_DESK_REPLIES)
    : [];
  const archivedItems = Array.isArray(input.archivedItems)
    ? input.archivedItems.map(normalizePlacedItem).filter((v): v is DeskPlacedItem => v !== null).slice(-MAX_DESK_ARCHIVE)
    : [];
  const archivedNotes = Array.isArray(input.archivedNotes)
    ? input.archivedNotes.map(normalizeStickyNote).filter((v): v is DeskStickyNote => v !== null).slice(-MAX_DESK_ARCHIVE)
    : [];

  const rawDaily = input.daily && typeof input.daily === "object" ? input.daily : DEFAULT_ROOM_DESK.daily;
  const sameDay = rawDaily.dayKey === todayKey && Boolean(todayKey);

  return {
    items,
    notes,
    replies,
    archivedItems,
    archivedNotes,
    daily: sameDay
      ? {
          dayKey: todayKey,
          itemsPlaced: typeof rawDaily.itemsPlaced === "number" ? Math.max(0, Math.floor(rawDaily.itemsPlaced)) : 0,
          notesPlaced: typeof rawDaily.notesPlaced === "number" ? Math.max(0, Math.floor(rawDaily.notesPlaced)) : 0,
          llmReplies: typeof rawDaily.llmReplies === "number" ? Math.max(0, Math.floor(rawDaily.llmReplies)) : 0,
          llmFailures: typeof rawDaily.llmFailures === "number" ? Math.max(0, Math.floor(rawDaily.llmFailures)) : 0,
        }
      : {
          dayKey: todayKey,
          itemsPlaced: 0,
          notesPlaced: 0,
          llmReplies: 0,
          llmFailures: 0,
        },
    lastReplyAt: typeof input.lastReplyAt === "number" && Number.isFinite(input.lastReplyAt) ? input.lastReplyAt : 0,
    lastFailureAt: typeof input.lastFailureAt === "number" && Number.isFinite(input.lastFailureAt) ? input.lastFailureAt : 0,
    updatedAt: typeof input.updatedAt === "number" && Number.isFinite(input.updatedAt) ? input.updatedAt : 0,
  };
}

export function loadRoomDesk(p: Paths, config: AppConfig, now = Date.now()): RoomDeskState {
  const todayKey = logicalDayKey(config, now, loadLife(p));
  const raw = readJson<Partial<RoomDeskState>>(deskFile(p), {});
  return normalizeRoomDesk(raw, todayKey);
}

export function saveRoomDesk(p: Paths, desk: RoomDeskState): void {
  writeJson(deskFile(p), desk);
}

export function countUnreadDeskReplies(desk: RoomDeskState): number {
  const unreadEntries = desk.replies.filter((r) => !r.seen).length;
  if (unreadEntries > 0) return unreadEntries;
  return desk.notes.filter((n) => n.status === "replied" && !n.seenByOwner).length;
}

function trimVisibleItems(items: DeskPlacedItem[], archived: DeskPlacedItem[]): {
  visible: DeskPlacedItem[];
  archived: DeskPlacedItem[];
} {
  const nextVisible = [...items];
  const nextArchive = [...archived];
  while (nextVisible.length > MAX_VISIBLE_DESK_ITEMS) {
    // 优先把已被她看到的旧物品移入归档，避免把待回应物品挤掉
    const noticedIdx = nextVisible.findIndex((i) => i.status === "noticed");
    const evictIdx = noticedIdx >= 0 ? noticedIdx : 0;
    const [evicted] = nextVisible.splice(evictIdx, 1);
    if (evicted) nextArchive.push(evicted);
  }
  return { visible: nextVisible, archived: nextArchive.slice(-MAX_DESK_ARCHIVE) };
}

function trimVisibleNotes(notes: DeskStickyNote[], archived: DeskStickyNote[]): {
  visible: DeskStickyNote[];
  archived: DeskStickyNote[];
} {
  const nextVisible = [...notes];
  const nextArchive = [...archived];
  while (nextVisible.length > MAX_VISIBLE_DESK_NOTES) {
    const repliedIdx = nextVisible.findIndex((n) => n.status === "replied");
    const evictIdx = repliedIdx >= 0 ? repliedIdx : 0;
    const [evicted] = nextVisible.splice(evictIdx, 1);
    if (evicted) nextArchive.push(evicted);
  }
  return { visible: nextVisible, archived: nextArchive.slice(-MAX_DESK_ARCHIVE) };
}

export function placeDeskItem(
  p: Paths,
  config: AppConfig,
  catalogId: string,
  now = Date.now(),
): {
  desk: RoomDeskState;
  item: DeskPlacedItem;
  feedback: RoomInteractionResult["feedback"];
} {
  const cleanId = String(catalogId ?? "").trim();
  const catalogItem = findDeskCatalogItem(cleanId);
  if (!catalogItem) {
    throw new DeskValidationError("没有找到这样小东西。");
  }

  const desk = loadRoomDesk(p, config, now);
  if (desk.daily.itemsPlaced >= MAX_DAILY_DESK_ITEMS) {
    throw new DeskValidationError("今天已经在桌上放过两样小东西啦，给桌面留点空位吧。");
  }

  const item: DeskPlacedItem = {
    id: `di-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    catalogId: catalogItem.id,
    name: catalogItem.name,
    placedAt: now,
    dayKey: desk.daily.dayKey,
    status: "waiting",
  };

  const trimmed = trimVisibleItems([...desk.items, item], desk.archivedItems ?? []);
  const nextDesk: RoomDeskState = {
    ...desk,
    items: trimmed.visible,
    archivedItems: trimmed.archived,
    daily: {
      ...desk.daily,
      itemsPlaced: desk.daily.itemsPlaced + 1,
    },
    updatedAt: now,
  };
  saveRoomDesk(p, nextDesk);

  return {
    desk: nextDesk,
    item,
    feedback: {
      text: `把${catalogItem.name}轻轻放在书桌一角`,
      animation: "ripple",
    },
  };
}

export function placeDeskNote(
  p: Paths,
  config: AppConfig,
  rawText: string,
  now = Date.now(),
): {
  desk: RoomDeskState;
  note: DeskStickyNote;
  feedback: RoomInteractionResult["feedback"];
} {
  const text = String(rawText ?? "").replace(/\s+/g, " ").trim();
  const charLen = Array.from(text).length;
  if (charLen === 0) {
    throw new DeskValidationError("便利贴还是空的，写几个字再贴吧。");
  }
  if (charLen > MAX_DESK_NOTE_CHARS) {
    throw new DeskValidationError(`便利贴写不下这么多字（最多 ${MAX_DESK_NOTE_CHARS} 字）。`);
  }

  const desk = loadRoomDesk(p, config, now);
  if (desk.daily.notesPlaced >= MAX_DAILY_DESK_NOTES) {
    throw new DeskValidationError("今天已经贴过两张便利贴啦，等她先看完吧。");
  }

  const note: DeskStickyNote = {
    id: `dn-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
    text,
    createdAt: now,
    dayKey: desk.daily.dayKey,
    status: "waiting",
    seenByOwner: true,
  };

  const trimmed = trimVisibleNotes([...desk.notes, note], desk.archivedNotes ?? []);
  const nextDesk: RoomDeskState = {
    ...desk,
    notes: trimmed.visible,
    archivedNotes: trimmed.archived,
    daily: {
      ...desk.daily,
      notesPlaced: desk.daily.notesPlaced + 1,
    },
    updatedAt: now,
  };
  saveRoomDesk(p, nextDesk);

  return {
    desk: nextDesk,
    note,
    feedback: {
      text: "把便利贴轻轻压在了书桌角",
      animation: "ripple",
    },
  };
}

export function removeDeskNote(
  p: Paths,
  config: AppConfig,
  noteId: string,
  now = Date.now(),
): { desk: RoomDeskState; removed: boolean } {
  const cleanId = String(noteId ?? "").trim();
  const desk = loadRoomDesk(p, config, now);
  const idx = desk.notes.findIndex((n) => n.id === cleanId);
  if (idx < 0) return { desk, removed: false };

  const target = desk.notes[idx];
  const nextNotes = desk.notes.filter((n) => n.id !== cleanId);
  const nextArchive =
    target.status === "replied"
      ? [...(desk.archivedNotes ?? []), { ...target, seenByOwner: true }].slice(-MAX_DESK_ARCHIVE)
      : desk.archivedNotes ?? [];

  const nextDesk: RoomDeskState = {
    ...desk,
    notes: nextNotes,
    archivedNotes: nextArchive,
    updatedAt: now,
  };
  saveRoomDesk(p, nextDesk);
  return { desk, removed: true };
}

export function markDeskSeen(
  p: Paths,
  config: AppConfig,
  now = Date.now(),
): { desk: RoomDeskState; changed: boolean; unreadDeskReplies: number } {
  const desk = loadRoomDesk(p, config, now);
  const hasUnreadReply = desk.replies.some((r) => !r.seen);
  const hasUnseenNote = desk.notes.some((n) => n.status === "replied" && !n.seenByOwner);

  if (!hasUnreadReply && !hasUnseenNote) {
    return { desk, changed: false, unreadDeskReplies: 0 };
  }

  const nextDesk: RoomDeskState = {
    ...desk,
    replies: desk.replies.map((r) => (r.seen ? r : { ...r, seen: true })),
    notes: desk.notes.map((n) => (n.seenByOwner ? n : { ...n, seenByOwner: true })),
    updatedAt: now,
  };
  saveRoomDesk(p, nextDesk);
  return { desk: nextDesk, changed: true, unreadDeskReplies: 0 };
}

export function hasWaitingDeskContent(
  p: Paths,
  config: AppConfig,
  now = Date.now(),
): boolean {
  const desk = loadRoomDesk(p, config, now);
  return (
    desk.items.some((item) => item.status === "waiting") ||
    desk.notes.some((note) => note.status === "waiting")
  );
}

function sliceChars(text: string, max: number): string {
  return Array.from(text).slice(0, max).join("");
}

export function deskPromptSummary(
  p: Paths,
  config: AppConfig,
  options: {
    now?: number;
    scene: "chat" | "diary";
    isOutdoors?: boolean;
    dayKey?: string;
  },
): string {
  const now = options.now ?? Date.now();
  const desk = loadRoomDesk(p, config, now);
  const targetDay = options.dayKey ?? desk.daily.dayKey;
  const recentWindowStart = now - 24 * 3_600_000;
  const owner = config.ownerTitle.trim() || "主人";

  const inWindow = (day: string, ts: number) =>
    day === targetDay || (options.scene === "chat" && ts >= recentWindowStart);

  // 去重合并可见区与归档区
  const itemMap = new Map<string, DeskPlacedItem>();
  for (const item of [...(desk.archivedItems ?? []), ...desk.items]) {
    if (inWindow(item.dayKey, item.placedAt)) itemMap.set(item.id, item);
  }
  const allItems = [...itemMap.values()];

  const noteMap = new Map<string, DeskStickyNote>();
  for (const note of [...(desk.archivedNotes ?? []), ...desk.notes]) {
    if (inWindow(note.dayKey, note.createdAt)) noteMap.set(note.id, note);
  }
  const allNotes = [...noteMap.values()];

  const handledItems = allItems.filter((i) => i.status === "noticed");
  const handledNotes = allNotes.filter((n) => n.status === "replied");
  const waitingItems = allItems.filter((i) => i.status === "waiting");
  const waitingNotes = allNotes.filter((n) => n.status === "waiting");
  const recentReplies = desk.replies.filter((r) => inWindow(r.dayKey, r.createdAt)).slice(0, 2);

  if (
    handledItems.length === 0 &&
    handledNotes.length === 0 &&
    waitingItems.length === 0 &&
    waitingNotes.length === 0 &&
    recentReplies.length === 0
  ) {
    return "";
  }

  const parts: string[] = [];

  if (handledItems.length > 0 || handledNotes.length > 0) {
    const handledPieces: string[] = [];
    for (const item of handledItems) {
      handledPieces.push(`${item.name}（你已${item.outcome ?? "收在桌角"}）`);
    }
    for (const note of handledNotes) {
      handledPieces.push(`便利贴「${note.text}」`);
    }
    let handledStr = `今天${owner}在桌角留过：${handledPieces.join("、")}`;
    if (recentReplies[0]?.replyText) {
      handledStr += `；你留了回条：「${recentReplies[0].replyText}」`;
    }
    parts.push(handledStr);
  }

  if (waitingItems.length > 0 || waitingNotes.length > 0) {
    if (options.isOutdoors) {
      // 户外防穿帮：绝不暴露任何 waiting 物品名或便利贴内容
      if (options.scene === "chat") {
        parts.push("（你现在在外面，还没回房间看书桌）");
      }
    } else {
      const waitingPieces: string[] = [];
      for (const item of waitingItems) {
        waitingPieces.push(item.name);
      }
      for (const note of waitingNotes) {
        waitingPieces.push(`便利贴「${note.text}」`);
      }
      parts.push(`桌角现在放着${owner}刚留的：${waitingPieces.join("、")}（你刚看见，还没写纸条回他）`);
    }
  }

  const joined = parts.join("；");
  return sliceChars(joined, 180);
}
