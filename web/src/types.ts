export type Page =
  | "chat"
  | "today"
  | "room"
  | "memory"
  | "diary"
  | "persona"
  | "growth"
  | "settings"
  | "debug";

export interface Price {
  hit: number;
  miss: number;
  output: number;
}

export interface ModelPrices {
  key: string;
  label: string;
  offPeak: Price;
  peak: Price;
}

export interface PeakWindow {
  start: number;
  end: number;
}

export interface PeakInfo {
  enabled: boolean;
  isPeak: boolean;
  label: string;
  nextChangeAt: number;
  nextIsPeak: boolean;
  peakWindow: string;
}

export interface CostPolicy {
  peakEnabled: boolean;
  isPeak: boolean;
  peakLabel: string;
  nextChangeAt: number;
  maxOutputTokens: number;
  historyMessages: number;
  maxToolSteps: number;
  allowProactive: boolean;
  allowSideCalls: boolean;
  allowDiary: boolean;
  allowConsolidation: boolean;
  allowOwnTime: boolean;
  allowWeb: boolean;
  budgetState: "ok" | "tight" | "exhausted";
  budgetLeftCny: number;
  dailyBudgetCny?: number;
  reason: string;
}

export interface UsageDay {
  date: string;
  calls: number;
  promptTokens: number;
  completionTokens: number;
  cacheHitTokens: number;
  cacheMissTokens: number;
  costCny: number;
  peakCalls: number;
  offPeakCalls: number;
  peakCostCny: number;
  offPeakCostCny: number;
  byKind?: Record<string, number>;
}

export interface MoodState {
  base: number;
  dims: Record<string, number>;
  updatedAt: number;
  history: {
    ts: number;
    base: number;
    dims: Record<string, number>;
    reason: string;
    source: string;
  }[];
}

export interface Relationship {
  firstMet: string;
  daysKnown?: number;
  trust: number;
  intimacy: number;
  streak: number;
  milestones: { date: string; text: string }[];
  updatedAt: number;
}

export interface RoomState {
  name: string;
  status: string;
  detail: string;
  updatedAt: number;
}

export type Phase = "asleep" | "waking" | "awake" | "sleepy";

export type ProviderState = "ok" | "down" | "auth" | "rate" | "config";

export interface ProviderFailure {
  kind: "network" | "timeout" | "auth" | "rate" | "server" | "config" | "sleep" | "unknown" | "probe";
  message: string;
  code?: string;
  status?: number;
  at: number;
  attempts: number;
  model?: string;
}

export interface ProviderSnapshot {
  state: ProviderState;
  label: string;
  detail: string;
  consecutiveFailures: number;
  lastFailure?: ProviderFailure;
  openUntil: number;
  retryAt: number;
  lastProbeAt: number;
  lastProbeOk: boolean;
}

export interface ChatError {
  message: string;
  kind: "network" | "timeout" | "auth" | "rate" | "server" | "config" | "sleep" | "unknown";
  at: number;
  retryable: boolean;
}

export interface Status {
  name: string;
  ownerTitle: string;
  setupRequired: boolean;
  busy: boolean;
  burst: boolean;
  burstCount: number;
  unread: number;
  roomUnread: number;
  serverTime: number;
  mood: MoodState;
  moodLabel: string;
  rhythm: {
    phase: Phase;
    label: string;
    status: string;
    sleepAt: number;
    wakeAt: number;
    awakeMs: number;
    nextChangeAt: number;
    woken: boolean;
    day: string;
    dayType: string;
  };
  relationship: Relationship;
  pricing: CostPolicy;
  usage: UsageDay;
  todayMessages: number;
  proactiveToday: number;
  lastOwnerAt: number;
  lastMessageAt: number;
  activity: string;
  routine?: RoutineSnapshot;
  provider: ProviderSnapshot;
  network: { available: boolean };
  lastChatError?: ChatError;
  own: {
    enabled: boolean;
    active: boolean;
    nextAt: number;
    windowEnd: number;
    label: string;
    lastResult: string;
    unread: number;
  };
}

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

export interface RoutineSnapshot {
  day: string;
  current: RoutineSlot | null;
  past: RoutineSlot[];
  sleepAt: number;
  hasUpcomingOwn: boolean;
  llmPlanned: boolean;
}

export interface QuoteRef {
  id: string;
  role: "user" | "assistant";
  kind: ChatMessage["kind"];
  text: string;
  ts: number;
}

export interface ChatMessage {
  id: string;
  ts: number;
  role: "user" | "assistant";
  kind: "text" | "sticker" | "image" | "monologue" | "silent" | "proactive";
  text: string;
  dayKey: string;
  meta?: Record<string, unknown>;
  quote?: QuoteRef;
}

export type ServerEvent =
  | { type: "status"; status: Status }
  | { type: "message"; message: ChatMessage }
  | { type: "typing"; on: boolean }
  | { type: "read"; at: number }
  | { type: "mood"; mood: MoodState }
  | { type: "timeline"; event: TimelineEvent }
  | { type: "busy"; busy: boolean }
  | { type: "error"; message: string; kind?: string; retryable?: boolean; at?: number }
  | { type: "done"; turnId: string }
  | { type: "diary"; day: string }
  | { type: "burst_cancel"; from: number }
  | { type: "room"; scope: "state" | "desk" | "shelf" | "session"; at: number };

export type RoomWeather = "clear" | "breeze" | "rain" | "sea";
export type RoomTimeOfDay = "dawn" | "morning" | "afternoon" | "dusk" | "night";
export type RoomAnchor = "window" | "desk" | "tank" | "record" | "bed" | "shelf";
export type CoexistMode = "25m" | "45m" | "endless";
export type RoomCoexistGesture = "water" | "stretch" | "glimpse";

export type RoomPosture =
  | "sleeping"
  | "waking_bed"
  | "sleepy_bed"
  | "desk_reading"
  | "desk_doodling"
  | "desk_tea"
  | "tank_watching"
  | "record_vibe"
  | "window_gazing"
  | "bed_curled"
  | "coexisting";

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
  rhythmPhase: Phase;
  moodTone: "bright" | "calm" | "low";
  canPoke: boolean;
  tuckedRecently: boolean;
  fishFedRecently: boolean;
}

export interface DeskCatalogItem {
  id: string;
  name: string;
  emoji: string;
  category: "drink" | "snack" | "object";
  hint: string;
  defaultOutcome: string;
}

export interface DeskPlacedItem {
  id: string;
  catalogId: string;
  name: string;
  placedAt: number;
  dayKey: string;
  status: "waiting" | "noticed";
  outcome?: string;
  noticedAt?: number;
}

export interface DeskStickyNote {
  id: string;
  text: string;
  createdAt: number;
  dayKey: string;
  status: "waiting" | "replied";
  replyText?: string;
  repliedAt?: number;
  seenByOwner: boolean;
}

export interface DeskReplyEntry {
  id: string;
  dayKey: string;
  createdAt: number;
  replyText: string;
  referencedItemIds: string[];
  referencedNoteIds: string[];
  seen: boolean;
}

export interface RoomDeskState {
  items: DeskPlacedItem[];
  notes: DeskStickyNote[];
  replies: DeskReplyEntry[];
  archivedItems?: DeskPlacedItem[];
  archivedNotes?: DeskStickyNote[];
  daily: {
    dayKey: string;
    itemsPlaced: number;
    notesPlaced: number;
    llmReplies: number;
    llmFailures?: number;
  };
  lastReplyAt: number;
  updatedAt: number;
}

export type KeepsakeSpot = "shelf" | "tank" | "window";

export interface KeepsakeView {
  id: string;
  unlockedAt: number;
  date: string;
  seen: boolean;
  name: string;
  spot: KeepsakeSpot;
  iconKey: string;
  story: string;
}

export interface RoomPin {
  id: string;
  kind: "quote" | "photo";
  text: string;
  source?: string;
  imageFile?: string;
  createdAt: number;
  dayKey: string;
}

export interface RoomShelfView {
  keepsakes: KeepsakeView[];
  pins: RoomPin[];
  updatedAt: number;
}

export interface RoomSnapshot {
  env: RoomEnvState;
  live: RoomLiveView;
  desk: RoomDeskState;
  unreadDeskReplies: number;
  shelf: RoomShelfView;
  unreadKeepsakes: number;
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

export interface TimelineLink {
  /** 跟随重定向后的最终地址；webRead 已保证是公开 http/https。 */
  url: string;
  /** 页面标题，和 text 里的标题保持一致。 */
  title: string;
}

export interface TimelineEvent {
  ts: number;
  kind: string;
  text: string;
  meta?: Record<string, unknown>;
  /** 可点击的原文链接；目前只有 web_read 产生的 read 事件会带。 */
  link?: TimelineLink;
}

export interface Reminder {
  id: string;
  text: string;
  dueAt: number;
  kind: "owner" | "care";
  status: "pending" | "done" | "cancelled";
  createdAt: number;
  doneAt?: number;
}

export interface DiaryMeta {
  day: string;
  title: string;
  preview: string;
}

export interface MemorySnapshot {
  owner: string;
  me: string;
  we: string;
  topics: { title: string; content: string }[];
  inbox: string[];
}

export interface ModelConfig {
  provider: "deepseek" | "openai-compatible";
  baseUrl: string;
  apiKey: string;
  model: string;
  sideModel: string;
  temperature: number;
  thinking: boolean;
}

export interface Sticker {
  name: string;
  emoji?: string;
  file?: string;
  desc?: string;
  scene?: string;
  addedAt: number;
}

export interface AvatarInfo {
  custom: boolean;
  url: string;
  updatedAt: number;
  mime?: string;
}

export interface AppConfig {
  name: string;
  ownerTitle: string;
  setupPending: boolean;
  model: ModelConfig;
  behavior: {
    rotateHour: number;
    historyMessages: number;
    historyPeakMessages: number;
    maxOutputTokens: number;
    maxOutputTokensPeak: number;
    maxToolSteps: number;
    maxToolStepsPeak: number;
    burstMs: number;
    typingCps: number;
    maxBubbles: number;
    timezone: string;
  };
  life: {
    sleepMin: number;
    wakeMin: number;
    weekendSleepMin: number;
    weekendWakeMin: number;
    whenAsleep: "wake" | "sleepy" | "morning";
    diaryEnabled: boolean;
  };
  speak: {
    enabled: boolean;
    intervalMin: number;
    chance: number;
    minSilenceMin: number;
    quietMode: "sleep" | "manual";
    quietStart: number;
    quietEnd: number;
    maxPerDay: number;
    tellOwnerMaxPerDay: number;
  };
  mood: { enabled: boolean; base: number; halfLifeHours: number };
  cost: { dailyBudgetCny: number; peakPolicy: boolean; peakWindows: PeakWindow[] };
  web: { enabled: boolean; ownTimeEnabled: boolean; rssFeeds: string[] };
  ui: { port: number; notificationsEnabled: boolean };
}

export interface SchedulePreview {
  wakeAt: number;
  sleepAt: number;
  awakeMin: number;
  phase: Phase;
  nextChangeAt: number;
  quietNow: boolean;
  quietStartAt: number;
  quietEndAt: number;
  own: { nextAt: number; windowEnd: number; active: boolean };
  diary: { targetDay: string | null; slotAt: number };
  pendingCatchUp: boolean;
  issues: { field: string; message: string }[];
  notice?: string;
}

export interface SettingsPayload {
  config: AppConfig;
  root: string;
  schedulePreview: SchedulePreview;
  pricing: PeakInfo;
  prices: Record<string, ModelPrices>;
  modelOptions: { value: string; label: string }[];
}

export type ConsolidateCode =
  | "ok"
  | "no-inbox"
  | "no-diary"
  | "model-error"
  | "parse-error"
  | "busy";

export interface ConsolidateOutcome {
  ok: boolean;
  code: ConsolidateCode;
  detail?: string;
}

export interface TidyResult {
  ok: boolean;
  code: "ok" | "nothing-to-tidy" | "cooldown" | "busy" | "model-error";
  mergedCount: number;
  tidiedTopics: number;
  tidiedNotes: number;
  detail?: string;
}

export interface ConsolidateFailureState {
  at: number;
  code: ConsolidateCode;
  detail?: string;
}

export interface DebugPayload {
  version: string;
  status: Status;
  life: Record<string, unknown>;
  own: Record<string, unknown>;
  deferred: unknown[];
  memory: {
    inboxCount: number;
    lastConsolidate: string | null;
    lastError: ConsolidateFailureState | null;
  };
  usage: UsageDay;
  timeline: TimelineEvent[];
  wake?: {
    lastWakeAt: number;
    recentFailures: number;
  };
  lastTurn: {
    at: number;
    system: string;
    nowBlock: string;
    history: unknown[];
    raw: string;
    leaks?: string[];
    toolCalls: unknown[];
    bubbles: unknown[];
    silent: boolean;
  } | null;
  lastLlmError: {
    kind: "network" | "timeout" | "auth" | "rate" | "server" | "config" | "sleep" | "unknown";
    message: string;
    code: string;
    status: number;
    attempts: number;
    at: number;
    model: string;
  } | null;
  provider: ProviderSnapshot;
  config: AppConfig;
}
