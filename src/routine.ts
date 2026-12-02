import type { Paths } from "./config.js";
import { loadLife } from "./life.js";
import { decay, loadMood } from "./mood.js";
import { loadOwn } from "./own.js";
import type { RoomPosture } from "./room/types.js";
import { getSchedule, logicalDayKey, type Schedule } from "./schedule.js";
import { readJson, writeJson } from "./store.js";
import { formatClock, zonedParts, zonedTimeToTs } from "./time.js";
import type { AppConfig, OwnTimeState } from "./types.js";

export type RoutineActionId =
  | "wake_up"
  | "breakfast"
  | "lunch"
  | "dinner"
  | "reading"
  | "tea"
  | "listening"
  | "daydream"
  | "watching_fish"
  | "tidying"
  | "writing"
  | "window"
  | "nap"
  | "outdoors"
  | "own_time"
  | "bath"
  | "diary"
  | "sleep";

export type RoutineSlotKind = "anchor" | "meal" | "system" | "leisure" | "outdoor";

export interface RoutineSlot {
  id: string;
  action: RoutineActionId;
  label: string;
  status: string;
  detail: string;
  startAt: number;
  endAt: number;
  kind: RoutineSlotKind;
  locked?: boolean;
  source: "local" | "llm";
}

export interface DailyRoutineState {
  version: 1;
  day: string;
  wakeAt: number;
  sleepAt: number;
  isRest: boolean;
  scheduleSignature: string;
  slots: RoutineSlot[];
  llmPlanned: boolean;
  llmPlannedAt: number;
  llmAttempts: number;
  llmLastAttemptAt: number;
  llmNote?: string;
  updatedAt: number;
}

export interface RoutineSnapshot {
  day: string;
  current: RoutineSlot | null;
  past: RoutineSlot[];
  sleepAt: number;
  hasUpcomingOwn: boolean;
  llmPlanned: boolean;
}

export interface RoutineActionDef {
  id: RoutineActionId;
  label: string;
  kind: RoutineSlotKind;
  posture: RoomPosture;
  variants: { status: string; detail: string }[];
}

export const ROUTINE_ACTIONS: Record<RoutineActionId, RoutineActionDef> = {
  wake_up: {
    id: "wake_up",
    label: "刚醒",
    kind: "anchor",
    posture: "waking_bed",
    variants: [
      { status: "刚醒过来", detail: "头发翘了一撮，先去洗了把脸。" },
      { status: "坐在床边缓神", detail: "揉了揉眼睛，还有点没回过神。" },
    ],
  },
  breakfast: {
    id: "breakfast",
    label: "吃早饭",
    kind: "meal",
    posture: "desk_tea",
    variants: [
      { status: "在吃早饭", detail: "热豆浆冒着白气，慢吞吞咬着吐司。" },
      { status: "桌边吃早点", detail: "煎蛋边有点焦，配了一杯温牛奶。" },
    ],
  },
  lunch: {
    id: "lunch",
    label: "吃午饭",
    kind: "meal",
    posture: "desk_tea",
    variants: [
      { status: "在吃午饭", detail: "碗里还剩一半，筷子搁在碗沿边上。" },
      { status: "桌边吃东西", detail: "热汤面刚好不烫了，慢慢吃着。" },
    ],
  },
  dinner: {
    id: "dinner",
    label: "吃晚饭",
    kind: "meal",
    posture: "desk_tea",
    variants: [
      { status: "在吃晚饭", detail: "刚端上桌还热着，配了一小杯水。" },
      { status: "桌边吃晚饭", detail: "开着小台灯吃饭，窗外天色暗下来了。" },
    ],
  },
  reading: {
    id: "reading",
    label: "看书",
    kind: "leisure",
    posture: "desk_reading",
    variants: [
      { status: "在书桌前翻书", detail: "书摊在手边，看到一半走神了。" },
      { status: "窝在床上看书", detail: "书摊在膝盖上，翻页很慢。" },
    ],
  },
  tea: {
    id: "tea",
    label: "泡茶",
    kind: "leisure",
    posture: "desk_tea",
    variants: [
      { status: "在桌边泡茶", detail: "杯子冒着热气，茶叶还没完全舒展开。" },
      { status: "捧着热茶发呆", detail: "温热的杯壁贴着掌心，很安静。" },
    ],
  },
  listening: {
    id: "listening",
    label: "听歌",
    kind: "leisure",
    posture: "record_vibe",
    variants: [
      { status: "听着旧唱片", detail: "旧唱片转到第二面，有一点点杂音。" },
      { status: "戴着耳机听歌", detail: "跟着旋律轻轻点着头。" },
    ],
  },
  daydream: {
    id: "daydream",
    label: "发呆",
    kind: "leisure",
    posture: "desk_doodling",
    variants: [
      { status: "在书桌前发呆", detail: "笔停在纸上，墨点晕开了一小圈。" },
      { status: "托着腮发呆", detail: "不知道在想什么，时间过得很慢。" },
    ],
  },
  watching_fish: {
    id: "watching_fish",
    label: "看鱼",
    kind: "leisure",
    posture: "tank_watching",
    variants: [
      { status: "蹲在鱼缸前看鱼", detail: "鱼缸里的小鱼绕着一块石头转。" },
      { status: "看小鱼吐泡泡", detail: "数了半天水草后面躲着几颗气泡。" },
    ],
  },
  tidying: {
    id: "tidying",
    label: "整理",
    kind: "leisure",
    posture: "desk_doodling",
    variants: [
      { status: "在整理房间", detail: "把桌上的纸叠好，又不知道该放哪儿。" },
      { status: "收拾桌面", detail: "把散落的笔和本子一一摆整齐。" },
    ],
  },
  writing: {
    id: "writing",
    label: "涂画",
    kind: "leisure",
    posture: "desk_doodling",
    variants: [
      { status: "在纸上涂涂画画", detail: "笔尖在纸上沙沙响，画了几条歪歪扭扭的小鱼。" },
      { status: "写点零碎念头", detail: "在便签本角落记了几句没头没尾的话。" },
    ],
  },
  window: {
    id: "window",
    label: "看窗外",
    kind: "leisure",
    posture: "window_gazing",
    variants: [
      { status: "靠在窗边看天色", detail: "窗外没有海，但风把窗帘吹起了一角。" },
      { status: "在窗边吹风", detail: "看着外面的光影一点点挪过去。" },
    ],
  },
  nap: {
    id: "nap",
    label: "躺下",
    kind: "leisure",
    posture: "sleepy_bed",
    variants: [
      { status: "窝在床上打个盹", detail: "天花板上的光斑慢慢晃，像水。" },
      { status: "躺在床上歇会儿", detail: "拉过薄被盖住肩膀，闭目养神。" },
    ],
  },
  outdoors: {
    id: "outdoors",
    label: "在户外",
    kind: "outdoor",
    posture: "window_gazing",
    variants: [
      { status: "在外面走走", detail: "出了趟门，顺着街角慢慢逛了一会儿。" },
      { status: "出去透透气", detail: "吹了吹外面的风，没走太远。" },
    ],
  },
  own_time: {
    id: "own_time",
    label: "自己的时间",
    kind: "system",
    posture: "desk_reading",
    variants: [
      { status: "在做自己的事", detail: "自己待着翻点想看的，不想被打扰太久。" },
      { status: "翻笔记看东西", detail: "安静地读点东西，顺便整理思路。" },
    ],
  },
  bath: {
    id: "bath",
    label: "洗澡",
    kind: "anchor",
    posture: "bed_curled",
    variants: [
      { status: "准备去洗澡", detail: "拿好换洗衣物，浴室里水声响起来。" },
      { status: "刚洗完澡", detail: "头发还有点湿，毛巾搭在椅背上。" },
    ],
  },
  diary: {
    id: "diary",
    label: "写日记",
    kind: "system",
    posture: "desk_doodling",
    variants: [
      { status: "在书桌前写日记", detail: "台灯开着，把今天发生的事慢慢写下来。" },
    ],
  },
  sleep: {
    id: "sleep",
    label: "睡觉",
    kind: "anchor",
    posture: "sleeping",
    variants: [
      { status: "钻进被窝", detail: "把被子拉到下巴，只露出一双眼睛。" },
    ],
  },
};

export const ROUTINE_ACTION_POSTURE: Record<RoutineActionId, RoomPosture> = Object.fromEntries(
  Object.values(ROUTINE_ACTIONS).map((def) => [def.id, def.posture]),
) as Record<RoutineActionId, RoomPosture>;

export const LLM_ALLOWED_ACTIONS = new Set<RoutineActionId>([
  "breakfast",
  "lunch",
  "dinner",
  "reading",
  "tea",
  "listening",
  "daydream",
  "watching_fish",
  "tidying",
  "writing",
  "window",
  "nap",
  "outdoors",
  "bath",
]);

const GRID_MS = 5 * 60_000;

function routineFile(p: Paths): string {
  return `${p.state}/routine.json`;
}

function snapToGrid(ts: number): number {
  return Math.round(ts / GRID_MS) * GRID_MS;
}

function hashSeed(text: string): number {
  let h = 2166136261;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function pickVariant(action: RoutineActionId, rng: () => number): { status: string; detail: string } {
  const variants = ROUTINE_ACTIONS[action].variants;
  return variants[Math.floor(rng() * variants.length) % variants.length];
}

function makeSlot(
  day: string,
  index: number,
  action: RoutineActionId,
  startAt: number,
  endAt: number,
  rng: () => number,
  options?: { locked?: boolean; source?: "local" | "llm"; status?: string; detail?: string },
): RoutineSlot {
  const def = ROUTINE_ACTIONS[action];
  const v = pickVariant(action, rng);
  return {
    id: `r-${day}-${index}`,
    action,
    label: def.label,
    status: options?.status ?? v.status,
    detail: options?.detail ?? v.detail,
    startAt,
    endAt,
    kind: def.kind,
    ...(options?.locked ? { locked: true } : {}),
    source: options?.source ?? "local",
  };
}

function computeBaseSignature(schedule: Schedule, own: OwnTimeState): string {
  const ownSig = `${own.day}:${own.nextAt}:${own.activeUntil}`;
  return `${schedule.wakeAt}:${schedule.sleepAt}:${ownSig}`;
}

function computeSignature(
  schedule: Schedule,
  own: OwnTimeState,
  diarySlotAt: number,
  diaryDone: boolean,
): string {
  return `${computeBaseSignature(schedule, own)}:${diaryDone ? "done" : diarySlotAt}`;
}

function tsOnDay(day: string, minutes: number, timezone: string): number {
  const [y, m, d] = day.split("-").map(Number);
  const h = Math.floor(minutes / 60);
  const min = minutes % 60;
  return zonedTimeToTs(y, m, d, h, min, timezone);
}

interface PlacedInterval {
  action: RoutineActionId;
  startAt: number;
  endAt: number;
  locked: boolean;
}

function overlaps(aStart: number, aEnd: number, bStart: number, bEnd: number): boolean {
  return aStart < bEnd && bStart < aEnd;
}

function canPlace(placed: PlacedInterval[], startAt: number, endAt: number): boolean {
  if (endAt <= startAt) return false;
  return !placed.some((p) => overlaps(p.startAt, p.endAt, startAt, endAt));
}

function findFreeSlotInWindow(
  placed: PlacedInterval[],
  winStart: number,
  winEnd: number,
  durationMs: number,
): { startAt: number; endAt: number } | null {
  const s = snapToGrid(winStart);
  const e = snapToGrid(winEnd);
  for (let t = s; t + durationMs <= e; t += GRID_MS) {
    if (canPlace(placed, t, t + durationMs)) {
      return { startAt: t, endAt: t + durationMs };
    }
  }
  return null;
}

function buildWindowSlots(input: {
  day: string;
  windowStart: number;
  windowEnd: number;
  schedule: Schedule;
  own: OwnTimeState;
  diarySlotAt: number;
  diaryEnabled: boolean;
  isRest: boolean;
  moodBase: number;
  timezone: string;
  rng: () => number;
  startIndex: number;
  prevAction?: RoutineActionId;
  existingOutdoors?: boolean;
  existingNap?: boolean;
  existingDiary?: boolean;
}): RoutineSlot[] {
  const {
    day,
    windowStart,
    windowEnd,
    schedule,
    own,
    diarySlotAt,
    diaryEnabled,
    isRest,
    moodBase,
    timezone,
    rng,
    startIndex,
  } = input;

  const W = schedule.wakeAt;
  const S = schedule.sleepAt;
  const placed: PlacedInterval[] = [];

  const tryAdd = (action: RoutineActionId, rawStart: number, rawEnd: number, locked: boolean): boolean => {
    const startAt = Math.max(windowStart, snapToGrid(rawStart));
    const endAt = Math.min(windowEnd, snapToGrid(rawEnd));
    if (!canPlace(placed, startAt, endAt)) return false;
    placed.push({ action, startAt, endAt, locked });
    return true;
  };

  // 1. wake_up: [W, min(S, W + 25min)]
  const wakeEnd = Math.min(S, W + 25 * 60_000);
  if (windowStart < wakeEnd && windowEnd > W) {
    tryAdd("wake_up", Math.max(W, windowStart), Math.min(wakeEnd, windowEnd), true);
  }

  // 2. own_time (locked)
  if (own.activeUntil > windowStart && own.activeUntil > W) {
    const ownStart = Math.max(windowStart, W);
    const ownEnd = Math.min(windowEnd, S, own.activeUntil);
    tryAdd("own_time", ownStart, ownEnd, true);
  } else if (own.day === day && own.nextAt >= W && own.nextAt < S) {
    const ownEnd = Math.min(S - 15 * 60_000, own.nextAt + 35 * 60_000);
    if (own.nextAt < windowEnd && ownEnd > windowStart) {
      tryAdd("own_time", Math.max(own.nextAt, windowStart), Math.min(ownEnd, windowEnd), true);
    }
  }

  // 3. diary (locked)：每天最多一次，若已存在或当天已写完则不再排
  if (diaryEnabled && !input.existingDiary) {
    const dStart = diarySlotAt >= W && diarySlotAt < S ? diarySlotAt : S - 45 * 60_000;
    const dEnd = Math.min(S, dStart + 20 * 60_000);
    if (dStart < windowEnd && dEnd > windowStart) {
      if (!tryAdd("diary", Math.max(dStart, windowStart), Math.min(dEnd, windowEnd), true)) {
        const alt = findFreeSlotInWindow(placed, Math.max(windowStart, S - 55 * 60_000), Math.min(windowEnd, S), 20 * 60_000);
        if (alt) placed.push({ action: "diary", ...alt, locked: true });
      }
    }
  }

  // 4. 三餐弹性锚点
  const safeMealEnd = Math.min(windowEnd, S - 45 * 60_000);
  const safeMealStart = Math.max(windowStart, W + 25 * 60_000);

  // 早饭: 06:30–10:30，仅当 wakeAt 早于 10:00
  const tenAm = tsOnDay(day, 10 * 60, timezone);
  if (W < tenAm) {
    const bStart = Math.max(safeMealStart, tsOnDay(day, 7 * 60, timezone));
    const bEnd = Math.min(safeMealEnd, Math.min(W + 90 * 60_000, tenAm));
    const slot = findFreeSlotInWindow(placed, bStart, bEnd, 30 * 60_000);
    if (slot) placed.push({ action: "breakfast", ...slot, locked: false });
  }

  // 午饭: 11:30–13:30 (允许顺延最多 30min)
  const lStart = Math.max(safeMealStart, tsOnDay(day, 11 * 60 + 30, timezone));
  const lEnd = Math.min(safeMealEnd, tsOnDay(day, 14 * 60, timezone));
  const lunchSlot = findFreeSlotInWindow(placed, lStart, lEnd, 40 * 60_000);
  if (lunchSlot) placed.push({ action: "lunch", ...lunchSlot, locked: false });

  // 晚饭: 17:45–20:15 (距 sleepAt >= 90min，允许顺延最多 30min)
  const dLimit = Math.min(windowEnd, S - 90 * 60_000);
  const dinStart = Math.max(safeMealStart, tsOnDay(day, 17 * 60 + 45, timezone));
  const dinEnd = Math.min(dLimit, tsOnDay(day, 20 * 60 + 45, timezone));
  const dinnerSlot = findFreeSlotInWindow(placed, dinStart, dinEnd, 45 * 60_000);
  if (dinnerSlot) placed.push({ action: "dinner", ...dinnerSlot, locked: false });

  // 5. 洗澡 bath: [max(W + 3h, S - 150min), S - 50min]
  const bathStart = Math.max(windowStart, W + 3 * 3_600_000, S - 150 * 60_000);
  const bathEnd = Math.min(windowEnd, S - 50 * 60_000);
  const bathSlot = findFreeSlotInWindow(placed, bathStart, bathEnd, 30 * 60_000);
  if (bathSlot) placed.push({ action: "bath", ...bathSlot, locked: false });

  // 排序并填充空白时段
  placed.sort((a, b) => a.startAt - b.startAt);

  let outdoorsUsed = Boolean(input.existingOutdoors);
  let napUsed = Boolean(input.existingNap);
  let prevAction = input.prevAction;

  const pickLeisure = (midTs: number): RoutineActionId => {
    const { hour } = zonedParts(midTs, timezone);
    const lowMood = moodBase < 44;
    let pool: [RoutineActionId, number][];
    if (hour >= 6 && hour < 11.5) {
      pool = [
        ["tea", 3],
        ["tidying", 3],
        ["reading", 2],
        ["window", 2],
        ["watching_fish", 2],
        ["daydream", 1],
        ["outdoors", isRest ? 2 : 0],
      ];
    } else if (hour >= 11.5 && hour < 17.5) {
      pool = [
        ["nap", 3],
        ["reading", 3],
        ["daydream", 2],
        ["tea", 2],
        ["writing", 2],
        ["watching_fish", 2],
        ["outdoors", isRest ? 3 : 1],
      ];
    } else if (hour >= 17.5 && hour < 21) {
      pool = [
        ["listening", 3],
        ["window", 3],
        ["watching_fish", 2],
        ["writing", 2],
        ["tidying", 1],
        ["daydream", 1],
        ["outdoors", isRest ? 1 : 0],
      ];
    } else {
      pool = [
        ["listening", 3],
        ["reading", 3],
        ["tea", 2],
        ["daydream", 2],
        ["writing", 1],
        ["nap", 1],
      ];
    }

    if (lowMood) {
      pool = pool.map(([act, w]) => {
        if (act === "outdoors") return [act, 0];
        if (act === "nap" || act === "window" || act === "daydream" || act === "listening") {
          return [act, w + 2];
        }
        return [act, w];
      });
    }

    const filtered = pool.filter(([act, w]) => {
      if (w <= 0) return false;
      if (act === prevAction) return false;
      if (act === "outdoors" && outdoorsUsed) return false;
      if (act === "nap" && napUsed) return false;
      return true;
    });

    const candidates = filtered.length > 0 ? filtered : ([["daydream", 1], ["tea", 1]] as [RoutineActionId, number][]).filter(([a]) => a !== prevAction);
    const totalW = candidates.reduce((s, [, w]) => s + w, 0);
    let r = rng() * totalW;
    for (const [act, w] of candidates) {
      r -= w;
      if (r <= 0) return act;
    }
    return candidates[0][0];
  };

  const timeline: PlacedInterval[] = [];
  let cursor = windowStart;

  const pushGap = (gapStart: number, gapEnd: number) => {
    const gapMs = gapEnd - gapStart;
    if (gapMs <= 0) return;
    if (gapMs < 20 * 60_000) {
      // 小于 20 分钟并入前一个非 locked 槽位（或生成一个简短的 daydream）
      const last = timeline[timeline.length - 1];
      if (last && !last.locked) {
        last.endAt = gapEnd;
      } else {
        const act: RoutineActionId = prevAction === "daydream" ? "tea" : "daydream";
        timeline.push({ action: act, startAt: gapStart, endAt: gapEnd, locked: false });
        prevAction = act;
      }
      return;
    }

    let t = gapStart;
    while (t < gapEnd) {
      const remaining = gapEnd - t;
      if (remaining < 20 * 60_000) {
        const last = timeline[timeline.length - 1];
        if (last && !last.locked) {
          last.endAt = gapEnd;
        }
        break;
      }
      const act = pickLeisure(t + Math.min(remaining, 60 * 60_000) / 2);
      if (act === "outdoors") outdoorsUsed = true;
      if (act === "nap") napUsed = true;

      const minDur = 45 * 60_000;
      const maxDur = act === "outdoors" ? 90 * 60_000 : 105 * 60_000;
      let dur = snapToGrid(minDur + rng() * (maxDur - minDur));
      if (remaining - dur < 20 * 60_000) dur = remaining;
      const end = Math.min(gapEnd, t + dur);
      timeline.push({ action: act, startAt: t, endAt: end, locked: false });
      prevAction = act;
      t = end;
    }
  };

  for (const item of placed) {
    if (item.startAt > cursor) {
      pushGap(cursor, item.startAt);
    }
    timeline.push(item);
    prevAction = item.action;
    if (item.action === "outdoors") outdoorsUsed = true;
    if (item.action === "nap") napUsed = true;
    cursor = Math.max(cursor, item.endAt);
  }

  if (cursor < windowEnd) {
    pushGap(cursor, windowEnd);
  }

  return timeline.map((item, idx) =>
    makeSlot(day, startIndex + idx, item.action, item.startAt, item.endAt, rng, {
      locked: item.locked,
      source: "local",
    }),
  );
}

export function loadRoutine(p: Paths): DailyRoutineState | null {
  const raw = readJson<Partial<DailyRoutineState> | null>(routineFile(p), null);
  if (!raw || raw.version !== 1 || typeof raw.day !== "string" || !Array.isArray(raw.slots)) {
    return null;
  }
  return raw as DailyRoutineState;
}

export function saveRoutine(p: Paths, state: DailyRoutineState): void {
  writeJson(routineFile(p), state);
}

export function ensureDailyRoutine(
  p: Paths,
  config: AppConfig,
  now = Date.now(),
): DailyRoutineState {
  const life = loadLife(p);
  const schedule = getSchedule(config, now, life);
  const own = loadOwn(p);
  const mood = decay(loadMood(p, config), config, now);
  const diarySlotAt = life.diarySlotDay === schedule.day ? life.diarySlotAt : 0;
  const diaryDone = life.lastDiary === schedule.day;
  const baseSig = computeBaseSignature(schedule, own);
  const sig = computeSignature(schedule, own, diarySlotAt, diaryDone);

  const existing = loadRoutine(p);
  if (existing && existing.day === schedule.day && existing.scheduleSignature === sig) {
    return existing;
  }

  // 自动写日记在预定槽位内写完并 clearSlot 后，仅刷新签名，不无谓重排后续槽位
  if (
    existing &&
    existing.day === schedule.day &&
    diaryDone &&
    existing.scheduleSignature.startsWith(`${baseSig}:`) &&
    existing.slots.some((s) => s.action === "diary" && s.startAt <= now)
  ) {
    const refreshed: DailyRoutineState = {
      ...existing,
      scheduleSignature: sig,
      updatedAt: now,
    };
    saveRoutine(p, refreshed);
    return refreshed;
  }

  const rng = mulberry32(hashSeed(`${schedule.day}:${schedule.wakeAt}`));

  // 全新的一天，或者还没有当日日程
  if (!existing || existing.day !== schedule.day) {
    const slots = buildWindowSlots({
      day: schedule.day,
      windowStart: schedule.wakeAt,
      windowEnd: schedule.sleepAt,
      schedule,
      own,
      diarySlotAt,
      diaryEnabled: config.life.diaryEnabled,
      isRest: schedule.isRest,
      moodBase: mood.base,
      timezone: config.behavior.timezone,
      rng,
      startIndex: 0,
      existingDiary: diaryDone,
    });
    const next: DailyRoutineState = {
      version: 1,
      day: schedule.day,
      wakeAt: schedule.wakeAt,
      sleepAt: schedule.sleepAt,
      isRest: schedule.isRest,
      scheduleSignature: sig,
      slots,
      llmPlanned: false,
      llmPlannedAt: 0,
      llmAttempts: 0,
      llmLastAttemptAt: 0,
      updatedAt: now,
    };
    saveRoutine(p, next);
    return next;
  }

  // 同一天作息或 own 窗口变化：锁定 startAt <= now 的已发生/进行中槽位，仅重排未来
  const kept: RoutineSlot[] = [];
  for (const slot of existing.slots) {
    if (slot.startAt <= now) {
      const clampedEnd = Math.min(slot.endAt, schedule.sleepAt);
      if (clampedEnd > slot.startAt) {
        kept.push({ ...slot, endAt: clampedEnd });
      }
    }
  }

  const lastKept = kept[kept.length - 1];
  const futureStart = Math.max(snapToGrid(now), lastKept ? lastKept.endAt : schedule.wakeAt);
  const futureSlots =
    futureStart < schedule.sleepAt
      ? buildWindowSlots({
          day: schedule.day,
          windowStart: futureStart,
          windowEnd: schedule.sleepAt,
          schedule,
          own,
          diarySlotAt,
          diaryEnabled: config.life.diaryEnabled,
          isRest: schedule.isRest,
          moodBase: mood.base,
          timezone: config.behavior.timezone,
          rng,
          startIndex: kept.length,
          prevAction: lastKept?.action,
          existingOutdoors: kept.some((s) => s.action === "outdoors"),
          existingNap: kept.some((s) => s.action === "nap"),
          existingDiary: diaryDone || kept.some((s) => s.action === "diary"),
        })
      : [];

  const next: DailyRoutineState = {
    ...existing,
    wakeAt: schedule.wakeAt,
    sleepAt: schedule.sleepAt,
    isRest: schedule.isRest,
    scheduleSignature: sig,
    slots: [...kept, ...futureSlots],
    updatedAt: now,
  };
  saveRoutine(p, next);
  return next;
}

export function currentRoutineSlot(
  p: Paths,
  config: AppConfig,
  now = Date.now(),
): RoutineSlot | null {
  return getRoutineSnapshot(p, config, now).current;
}

export function getRoutineSnapshot(
  p: Paths,
  config: AppConfig,
  now = Date.now(),
): RoutineSnapshot {
  const state = ensureDailyRoutine(p, config, now);
  const past = state.slots
    .filter((s) => s.endAt <= now)
    .sort((a, b) => a.startAt - b.startAt);

  let current: RoutineSlot | null =
    state.slots.find((s) => s.startAt <= now && now < s.endAt) ?? null;

  if (!current && (now < state.wakeAt || now >= state.sleepAt)) {
    const def = ROUTINE_ACTIONS.sleep;
    current = {
      id: `r-${state.day}-sleep`,
      action: "sleep",
      label: def.label,
      status: def.variants[0].status,
      detail: def.variants[0].detail,
      startAt: now >= state.sleepAt ? state.sleepAt : now,
      endAt: now < state.wakeAt ? state.wakeAt : state.sleepAt + 8 * 3_600_000,
      kind: def.kind,
      locked: true,
      source: "local",
    };
  }

  const hasUpcomingOwn = state.slots.some(
    (s) => s.action === "own_time" && s.startAt > now,
  );

  return {
    day: state.day,
    current,
    past,
    sleepAt: state.sleepAt,
    hasUpcomingOwn,
    llmPlanned: state.llmPlanned,
  };
}

export function routinePromptSummary(
  p: Paths,
  config: AppConfig,
  day: string,
  now = Date.now(),
): string {
  const state = loadRoutine(p);
  if (!state || state.day !== day) return "";
  const tz = config.behavior.timezone;
  const items = state.slots
    .filter((s) => s.startAt <= now && s.action !== "wake_up" && s.action !== "diary")
    .sort((a, b) => a.startAt - b.startAt)
    .slice(0, 12)
    .map((s) => `${formatClock(s.startAt, tz)} ${s.label}`);
  if (!items.length) return "";
  const joined = items.join(" → ");
  return joined.length > 180 ? joined.slice(0, 180) : joined;
}
