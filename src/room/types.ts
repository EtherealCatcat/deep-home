export type RoomWeather = "clear" | "breeze" | "rain" | "sea";
export type RoomTimeOfDay = "dawn" | "morning" | "afternoon" | "dusk" | "night";
export type RoomAnchor = "window" | "desk" | "tank" | "record" | "bed" | "shelf";
export type CoexistMode = "25m" | "45m" | "endless";
export type RoomCoexistGesture = "water" | "stretch" | "glimpse";

export type RoomPosture =
  | "sleeping"       // 钻在被窝里睡着
  | "waking_bed"     // 刚醒，坐在床边发懵
  | "sleepy_bed"     // 犯困，窝在床边
  | "desk_reading"   // 书桌前翻书
  | "desk_doodling"  // 书桌前涂涂画画
  | "desk_tea"       // 书桌边喝茶
  | "tank_watching"  // 蹲在鱼缸前看鱼
  | "record_vibe"    // 听旧唱片晃脑袋
  | "window_gazing"  // 靠在窗边看外面
  | "bed_curled"     // 心情低落时抱着枕头蜷在床上
  | "coexisting";    // 陪坐模式：安静坐在书桌另一角

export type RoomInteractAction =
  | "toggle_lamp"
  | "toggle_window"
  | "set_weather"
  | "toggle_record"
  | "feed_fish"
  | "poke"
  | "coexist_gesture";

export interface ActiveCoexistSession {
  id: string;
  mode: CoexistMode;
  startedAt: number;
  targetEndAt: number | null;
  gestures: number;
}

export interface RoomEnvState {
  lampOn: boolean;
  windowOpen: boolean;
  weather: RoomWeather;
  recordPlaying: boolean;
  lastFishFedAt: number;
  lastTuckedAt: number;
  lastPokeAt: number;
  activeSession: ActiveCoexistSession | null;
  updatedAt: number;
}

export interface CoexistSessionRecord {
  id: string;
  dayKey: string;
  mode: CoexistMode;
  startedAt: number;
  endedAt: number;
  durationSec: number;
  completed: boolean;
  weather: RoomWeather;
  gestures: number;
  note: string;
}

export interface RoomLiveView {
  timeOfDay: RoomTimeOfDay;
  posture: RoomPosture;
  anchor: RoomAnchor;
  caption: string;
  ambientHint: string;
  rhythmPhase: "asleep" | "waking" | "awake" | "sleepy";
  moodTone: "bright" | "calm" | "low";
  canPoke: boolean;
  tuckedRecently: boolean;
  fishFedRecently: boolean;
}

export interface RoomSnapshot {
  env: RoomEnvState;
  live: RoomLiveView;
  recentSessions: CoexistSessionRecord[];
  stats: {
    todayMinutes: number;
    totalMinutes: number;
    totalSessions: number;
  };
}

export interface RoomInteractionResult {
  snapshot: RoomSnapshot;
  feedback: {
    text: string;
    sticker?: { name: string; url: string };
    animation?: "bubbles" | "lamp" | "breeze" | "tuck" | "ripple";
  };
}

export const DEFAULT_ROOM_ENV: RoomEnvState = {
  lampOn: true,
  windowOpen: false,
  weather: "breeze",
  recordPlaying: false,
  lastFishFedAt: 0,
  lastTuckedAt: 0,
  lastPokeAt: 0,
  activeSession: null,
  updatedAt: 0,
};
