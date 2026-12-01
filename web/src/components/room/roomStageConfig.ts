import type { RoomAnchor, RoomPosture, RoomTimeOfDay } from "../../types";

/** 精绘 3/4 视角房间底图（窗洞已做透明 Alpha 抠图） */
export const STAGE_IMAGE_SRC = "/room/room-base.webp";
export const STAGE_WIDTH = 1264;
export const STAGE_HEIGHT = 848;

export interface StagePoint {
  /** 相对舞台宽度的百分比（0-100） */
  x: number;
  /** 相对舞台高度的百分比（0-100） */
  y: number;
}

export interface StageRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

/** Layer 1：窗外天色与天气渲染视口（略大于窗洞透明区，被窗框自然遮挡） */
export const WINDOW_VIEWPORT: StageRect = {
  left: 10.2,
  top: 12.2,
  width: 19.6,
  height: 40.5,
};

/** Layer 3：家具交互热区（百分比定位） */
export const STAGE_HOTSPOTS = {
  window: { left: 10.5, top: 9.5, width: 21.0, height: 42.5 } satisfies StageRect,
  lamp: { left: 9.2, top: 43.5, width: 10.2, height: 24.0 } satisfies StageRect,
  desk: { left: 20.6, top: 53.5, width: 23.4, height: 20.5 } satisfies StageRect,
  shelf: { left: 42.5, top: 15.0, width: 40.5, height: 14.5 } satisfies StageRect,
  corkboard: { left: 43.6, top: 30.8, width: 11.8, height: 15.6 } satisfies StageRect,
  record: { left: 52.4, top: 40.2, width: 12.6, height: 18.8 } satisfies StageRect,
  tank: { left: 64.6, top: 43.0, width: 16.2, height: 19.2 } satisfies StageRect,
};

/** 鱼缸前侧透水区域（用于游动小鱼与冒泡粒子） */
export const TANK_WATER_BOX: StageRect = {
  left: 65.1,
  top: 47.4,
  width: 12.5,
  height: 11.4,
};

/** 唱片黑胶盘中心坐标（用于旋转光泽与飘浮音符） */
export const VINYL_PLATTER_CENTER: StagePoint = { x: 59.1, y: 51.8 };

/** 台灯灯罩与桌面光斑中心坐标 */
export const LAMP_SHADE_CENTER: StagePoint = { x: 14.3, y: 50.2 };
export const LAMP_POOL_CENTER: StagePoint = { x: 22.0, y: 63.0 };

/** 供 P2（桌面留物/便利贴）与 P3（纪念品置物架/软木板）复用的百分比插槽 */
export const STAGE_SLOTS = {
  deskGifts: [
    { x: 35.8, y: 58.6 },
    { x: 39.4, y: 61.8 },
    { x: 32.2, y: 61.0 },
  ] satisfies StagePoint[],
  deskNote: { x: 29.8, y: 68.5 } satisfies StagePoint,
  shelfKeepsakes: [
    { x: 54.0, y: 23.6 },
    { x: 59.8, y: 23.8 },
    { x: 65.6, y: 24.0 },
    { x: 71.2, y: 24.2 },
    { x: 76.5, y: 24.4 },
    { x: 80.2, y: 24.5 },
  ] satisfies StagePoint[],
  tankKeepsakes: [
    { x: 68.4, y: 56.6 },
    { x: 74.2, y: 56.8 },
  ] satisfies StagePoint[],
  windowKeepsakes: [
    { x: 16.8, y: 49.4 },
    { x: 24.6, y: 49.2 },
  ] satisfies StagePoint[],
  corkboard: { left: 44.6, top: 32.2, width: 9.8, height: 13.4 } satisfies StageRect,
};

/** Layer 4：头像定位针针尖落点（按具体姿态微调，避免遮挡核心家具细节） */
export const POSTURE_PIN_ANCHORS: Record<RoomPosture, StagePoint> = {
  window_gazing: { x: 24.8, y: 47.2 },
  desk_reading: { x: 28.6, y: 63.6 },
  desk_doodling: { x: 31.8, y: 62.2 },
  desk_tea: { x: 35.0, y: 60.2 },
  coexisting: { x: 38.2, y: 59.0 },
  record_vibe: { x: 57.6, y: 53.6 },
  tank_watching: { x: 71.8, y: 62.4 },
  sleeping: { x: 88.2, y: 68.0 },
  waking_bed: { x: 84.5, y: 74.0 },
  sleepy_bed: { x: 86.0, y: 71.5 },
  bed_curled: { x: 84.2, y: 73.2 },
};

/** 兜底锚点坐标 */
export const ANCHOR_FALLBACK_POINTS: Record<RoomAnchor, StagePoint> = {
  window: { x: 24.8, y: 47.2 },
  desk: { x: 31.8, y: 62.2 },
  record: { x: 57.6, y: 53.6 },
  tank: { x: 71.8, y: 62.4 },
  bed: { x: 85.0, y: 72.5 },
  shelf: { x: 62.0, y: 24.5 },
};

export type PostureBadgeKind =
  | "moon"
  | "sunrise"
  | "cloud_moon"
  | "book"
  | "pencil"
  | "tea"
  | "fish"
  | "music"
  | "window"
  | "curled"
  | "coexist";

export interface PosturePinMeta {
  badge: PostureBadgeKind;
  shortLabel: string;
  accentColor: string;
  floating?: "zzz" | "steam" | "notes" | "aura";
  calmStill?: boolean;
  sway?: boolean;
}

export const POSTURE_PIN_META: Record<RoomPosture, PosturePinMeta> = {
  sleeping: {
    badge: "moon",
    shortLabel: "熟睡中",
    accentColor: "#6d7d8c",
    floating: "zzz",
    calmStill: true,
  },
  waking_bed: {
    badge: "sunrise",
    shortLabel: "刚醒发呆",
    accentColor: "#c59457",
    sway: true,
  },
  sleepy_bed: {
    badge: "cloud_moon",
    shortLabel: "有点犯困",
    accentColor: "#8a8594",
    sway: true,
  },
  desk_reading: {
    badge: "book",
    shortLabel: "翻书中",
    accentColor: "#8f6f4f",
  },
  desk_doodling: {
    badge: "pencil",
    shortLabel: "涂涂画画",
    accentColor: "#cf7257",
  },
  desk_tea: {
    badge: "tea",
    shortLabel: "捧着热茶",
    accentColor: "#b8864b",
    floating: "steam",
  },
  tank_watching: {
    badge: "fish",
    shortLabel: "看小鱼",
    accentColor: "#5f827b",
  },
  record_vibe: {
    badge: "music",
    shortLabel: "听唱片",
    accentColor: "#b8924b",
    floating: "notes",
    sway: true,
  },
  window_gazing: {
    badge: "window",
    shortLabel: "看窗外",
    accentColor: "#5e8794",
  },
  bed_curled: {
    badge: "curled",
    shortLabel: "安静窝着",
    accentColor: "#9c7b78",
    calmStill: true,
  },
  coexisting: {
    badge: "coexist",
    shortLabel: "一起待着",
    accentColor: "#5f827b",
    floating: "aura",
  },
};

export interface SkyPaletteEntry {
  top: string;
  mid: string;
  bottom: string;
  hillFar: string;
  hillNear: string;
  seaFill: string;
  ambientWash: string;
  ambientBlend: "multiply" | "normal";
  sunbeamColor: string;
  sunbeamOpacity: number;
  night: boolean;
}

export const SKY_PALETTE: Record<RoomTimeOfDay, SkyPaletteEntry> = {
  dawn: {
    top: "#8fa8ba",
    mid: "#d5b4a2",
    bottom: "#f3dbc8",
    hillFar: "#7f8f96",
    hillNear: "#647a78",
    seaFill: "#5f7e82",
    ambientWash: "rgba(218, 162, 134, 0.14)",
    ambientBlend: "multiply",
    sunbeamColor: "rgba(255, 224, 194, 0.34)",
    sunbeamOpacity: 0.65,
    night: false,
  },
  morning: {
    top: "#9ec4d6",
    mid: "#cbe1ea",
    bottom: "#eef4ee",
    hillFar: "#8baaa4",
    hillNear: "#6c9189",
    seaFill: "#648f94",
    ambientWash: "rgba(255, 250, 240, 0.03)",
    ambientBlend: "normal",
    sunbeamColor: "rgba(255, 249, 232, 0.36)",
    sunbeamOpacity: 0.72,
    night: false,
  },
  afternoon: {
    top: "#a3c8d8",
    mid: "#d5e4e2",
    bottom: "#f5ebd8",
    hillFar: "#8aa39a",
    hillNear: "#6a887f",
    seaFill: "#5d8788",
    ambientWash: "rgba(242, 208, 156, 0.09)",
    ambientBlend: "multiply",
    sunbeamColor: "rgba(255, 239, 198, 0.38)",
    sunbeamOpacity: 0.8,
    night: false,
  },
  dusk: {
    top: "#6b6982",
    mid: "#c28673",
    bottom: "#ebb88e",
    hillFar: "#6c6572",
    hillNear: "#53545e",
    seaFill: "#566370",
    ambientWash: "rgba(196, 110, 78, 0.18)",
    ambientBlend: "multiply",
    sunbeamColor: "rgba(244, 173, 122, 0.34)",
    sunbeamOpacity: 0.72,
    night: false,
  },
  night: {
    top: "#17222e",
    mid: "#233343",
    bottom: "#324658",
    hillFar: "#1c2a35",
    hillNear: "#142029",
    seaFill: "#203440",
    ambientWash: "rgba(18, 30, 44, 0.40)",
    ambientBlend: "multiply",
    sunbeamColor: "rgba(176, 206, 224, 0.16)",
    sunbeamOpacity: 0.55,
    night: true,
  },
};
