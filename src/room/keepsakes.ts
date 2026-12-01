import { addDays } from "../time.js";
import type { Relationship } from "../types.js";
import type { KeepsakeDef, KeepsakeView, RoomShelfState, UnlockedKeepsake } from "./types.js";

/**
 * 纪念物目录：只映射真实发生过的事，按历史日期补齐。
 * 这里不出现任何「未解锁」的占位或进度，房间里只摆已经长出来的东西。
 */
export const KEEPSAKE_CATALOG: KeepsakeDef[] = [
  {
    id: "first_chat_shell",
    name: "一枚小白贝壳",
    spot: "tank",
    iconKey: "shell",
    story: "第一次说话那天，鱼缸底多了一枚小白贝壳。",
  },
  {
    id: "first_diary_bookmark",
    name: "纸质书签",
    spot: "shelf",
    iconKey: "bookmark",
    story: "第一次写日记时夹在本子里的书签，后来一直留着。",
  },
  {
    id: "first_own_leaf",
    name: "压平的银杏叶",
    spot: "shelf",
    iconKey: "leaf",
    story: "第一次自己出门逛回来，口袋里带回一片银杏叶。",
  },
  {
    id: "first_consolidate_jar",
    name: "小玻璃瓶",
    spot: "shelf",
    iconKey: "jar",
    story: "第一次整理记忆那晚，把零碎的事装进了这个小瓶子。",
  },
  {
    id: "week_together_sprout",
    name: "发芽的小绿植",
    spot: "window",
    iconKey: "sprout",
    story: "认识满一周，窗台上的小盆里冒出了一点绿。",
  },
  {
    id: "month_together_prism",
    name: "窗边玻璃棱镜",
    spot: "window",
    iconKey: "prism",
    story: "认识满一个月，窗边挂起一块棱镜，晴天会落下一小片彩光。",
  },
  {
    id: "streak_7_stone",
    name: "鹅卵石",
    spot: "tank",
    iconKey: "stone",
    story: "连着七天都说了话，鱼缸里多了一块被磨得很光滑的石头。",
  },
  {
    id: "coexist_1h_mug",
    name: "暖色马克杯",
    spot: "shelf",
    iconKey: "mug",
    story: "一起安静待满一个小时，书桌边从此常备一只暖色马克杯。",
  },
  {
    id: "coexist_5h_candle",
    name: "桌面小蜡烛",
    spot: "shelf",
    iconKey: "candle",
    story: "一起待满五个小时，点过很多次的小蜡烛矮了一截。",
  },
  {
    id: "desk_5_gifts_tray",
    name: "小木托盘",
    spot: "shelf",
    iconKey: "tray",
    story: "书桌上收到的小东西攒到第五件，她找来一只木托盘专门放它们。",
  },
];

const CATALOG_MAP = new Map(KEEPSAKE_CATALOG.map((def) => [def.id, def]));

export function findKeepsakeDef(id: string): KeepsakeDef | null {
  return CATALOG_MAP.get(id) ?? null;
}

export interface KeepsakeSyncInput {
  relationship: Pick<Relationship, "firstMet" | "daysKnown" | "streak" | "milestones">;
  /** 有效陪坐记录（按结束时间先后），dayKey 用于还原跨过门槛的那一天 */
  coexistSessions: { dayKey: string; durationSec: number }[];
  /** 被她收下（noticed）的留物所在逻辑日，按时间先后 */
  noticedGiftDays: string[];
  todayKey: string;
}

const DAY_RE = /^\d{4}-\d{2}-\d{2}$/;

function milestoneDate(input: KeepsakeSyncInput, text: string): string | null {
  const found = input.relationship.milestones.find((m) => m.text === text);
  if (!found) return null;
  return DAY_RE.test(found.date) ? found.date : input.todayKey;
}

function dayKnownDate(input: KeepsakeSyncInput, days: number): string | null {
  const known = input.relationship.daysKnown ?? 0;
  if (known < days) return null;
  const first = input.relationship.firstMet;
  if (!DAY_RE.test(first)) return input.todayKey;
  // daysKnown 把认识当天算作第 1 天，满 N 天那天 = firstMet + (N - 1)
  const reached = addDays(first, days - 1);
  return reached <= input.todayKey ? reached : input.todayKey;
}

function coexistDate(input: KeepsakeSyncInput, minutes: number): string | null {
  let total = 0;
  for (const session of input.coexistSessions) {
    total += Math.max(0, session.durationSec);
    if (total >= minutes * 60) return DAY_RE.test(session.dayKey) ? session.dayKey : input.todayKey;
  }
  return null;
}

function giftDate(input: KeepsakeSyncInput, count: number): string | null {
  if (input.noticedGiftDays.length < count) return null;
  const day = input.noticedGiftDays[count - 1];
  return DAY_RE.test(day) ? day : input.todayKey;
}

/** 计算此刻已满足条件的纪念物及其真实日期（未满足的不出现）。 */
export function resolveKeepsakeDates(input: KeepsakeSyncInput): Map<string, string> {
  const result = new Map<string, string>();
  const put = (id: string, date: string | null) => {
    if (date) result.set(id, date);
  };
  put("first_chat_shell", milestoneDate(input, "第一次说话"));
  put("first_diary_bookmark", milestoneDate(input, "第一次写日记"));
  put("first_own_leaf", milestoneDate(input, "第一次自己出门"));
  put("first_consolidate_jar", milestoneDate(input, "第一次整理记忆"));
  put("week_together_sprout", dayKnownDate(input, 7));
  put("month_together_prism", dayKnownDate(input, 30));
  put("streak_7_stone", (input.relationship.streak ?? 0) >= 7 ? input.todayKey : null);
  put("coexist_1h_mug", coexistDate(input, 60));
  put("coexist_5h_candle", coexistDate(input, 300));
  put("desk_5_gifts_tray", giftDate(input, 5));
  return result;
}

/**
 * 纯函数、幂等：只追加新满足条件的纪念物，已有条目（含 seen 状态与日期）原样保留。
 */
export function syncKeepsakes(
  shelf: RoomShelfState,
  input: KeepsakeSyncInput,
  now = Date.now(),
): { shelf: RoomShelfState; added: UnlockedKeepsake[] } {
  const existing = new Set(shelf.keepsakes.map((k) => k.id));
  const added: UnlockedKeepsake[] = [];
  for (const [id, date] of resolveKeepsakeDates(input)) {
    if (existing.has(id)) continue;
    added.push({ id, unlockedAt: now, date, seen: false });
  }
  if (!added.length) return { shelf, added };
  return {
    shelf: { ...shelf, keepsakes: [...shelf.keepsakes, ...added], updatedAt: now },
    added,
  };
}

export function toKeepsakeViews(keepsakes: UnlockedKeepsake[]): KeepsakeView[] {
  const views: KeepsakeView[] = [];
  for (const item of keepsakes) {
    const def = findKeepsakeDef(item.id);
    if (!def) continue;
    views.push({ ...item, name: def.name, spot: def.spot, iconKey: def.iconKey, story: def.story });
  }
  // 按真实日期排列，同日按目录顺序
  const order = new Map(KEEPSAKE_CATALOG.map((def, idx) => [def.id, idx]));
  return views.sort((a, b) => (a.date === b.date ? (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0) : a.date < b.date ? -1 : 1));
}
