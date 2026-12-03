import type { Paths } from "../config.js";
import type { ServerEvent } from "../events.js";
import { loadLife } from "../life.js";
import { stripModelLeaks } from "../leakGuard.js";
import { callLLM, parseJSON, SIDE_ATTEMPTS, SIDE_TIMEOUT_MS } from "../llm.js";
import { decay, loadMood, moodLabel } from "../mood.js";
import { localNetworkAvailable } from "../network.js";
import { costPolicy, type CostPolicy } from "../pricing.js";
import { providerAllowsNonEssential } from "../provider.js";
import { getRhythm, type Phase } from "../rhythm.js";
import { currentRoutineSlot, type RoutineActionId } from "../routine.js";
import { logicalDayKey } from "../schedule.js";
import { minutesOfDay, periodLabel } from "../time.js";
import type { AppConfig } from "../types.js";
import { recordUsage, todayUsage } from "../usage.js";
import {
  loadRoomDesk,
  MAX_DAILY_DESK_FAILURES,
  MAX_DAILY_DESK_REPLIES,
  MAX_DESK_REPLIES,
  saveRoomDesk,
} from "./desk.js";
import { deriveLiveView } from "./engine.js";
import { findDeskCatalogItem } from "./items.js";
import { syncRoomKeepsakes } from "./shelf.js";
import { loadRoomEnv } from "./store.js";
import type { DeskReplyEntry, RoomAnchor, RoomDeskState, RoomPosture } from "./types.js";

export const DESK_AT_DESK_MIN_DELAY_MS = 2 * 60_000;
export const DESK_INDOOR_PASSING_DELAY_MS = 90 * 60_000;
export const DESK_REPLY_MIN_DELAY_MS = DESK_AT_DESK_MIN_DELAY_MS;
export const DESK_REPLY_COOLDOWN_MS = 20 * 60_000;
export const DESK_FAILURE_COOLDOWN_MS = 15 * 60_000;

export interface DeskReplyGuardContext {
  config: AppConfig;
  desk: RoomDeskState;
  rhythmPhase: Phase;
  policy: Pick<CostPolicy, "allowSideCalls" | "isPeak" | "budgetState">;
  anchor?: RoomAnchor;
  posture?: RoomPosture;
  routineAction?: RoutineActionId | null;
  bypassDelay?: boolean;
  providerOk?: boolean;
  networkOk?: boolean;
  agentBusy?: boolean;
}

export function shouldRunDeskReply(ctx: DeskReplyGuardContext, now = Date.now()): boolean {
  const { config, desk, rhythmPhase, policy } = ctx;
  if (!config.model.apiKey.trim() || !config.model.model.trim()) return false;

  const waitingItems = desk.items.filter((item) => item.status === "waiting");
  const waitingNotes = desk.notes.filter((note) => note.status === "waiting");
  if (waitingItems.length === 0 && waitingNotes.length === 0) return false;

  // 空间与作息硬阻断（绝不隔空发现）
  if (rhythmPhase === "asleep") return false;
  if (
    ctx.routineAction === "outdoors" ||
    ctx.routineAction === "bath" ||
    ctx.routineAction === "nap"
  ) {
    return false;
  }
  if (
    ctx.posture === "sleeping" ||
    ctx.posture === "sleepy_bed" ||
    ctx.posture === "bed_curled"
  ) {
    return false;
  }

  // 位置分级延迟与冷却（聊天结束后顺手闭环时跳过）
  if (!ctx.bypassDelay) {
    const placedTimes = [
      ...waitingItems.map((item) => item.placedAt),
      ...waitingNotes.map((note) => note.createdAt),
    ];
    const earliestAt = Math.min(...placedTimes);
    const anchor = ctx.anchor ?? "desk";
    const requiredDelay =
      anchor === "desk" ? DESK_AT_DESK_MIN_DELAY_MS : DESK_INDOOR_PASSING_DELAY_MS;
    if (now - earliestAt < requiredDelay) return false;

    if (desk.lastReplyAt > 0 && now - desk.lastReplyAt < DESK_REPLY_COOLDOWN_MS) return false;
    const lastFailureAt = desk.lastFailureAt ?? 0;
    if (lastFailureAt > 0 && now - lastFailureAt < DESK_FAILURE_COOLDOWN_MS) return false;
  }

  const today = logicalDayKey(config, now);
  const sameDay = desk.daily.dayKey === today;
  const repliesToday = sameDay ? desk.daily.llmReplies : 0;
  const failuresToday = sameDay ? (desk.daily.llmFailures ?? 0) : 0;
  if (repliesToday >= MAX_DAILY_DESK_REPLIES) return false;
  if (failuresToday >= MAX_DAILY_DESK_FAILURES) return false;

  // 峰时豁免：仅在当日预算彻底用尽时阻断
  if (policy.budgetState === "exhausted") return false;

  const providerOk = ctx.providerOk ?? providerAllowsNonEssential();
  const networkOk = ctx.networkOk ?? localNetworkAvailable();
  const agentBusy = ctx.agentBusy ?? false;
  if (!providerOk || !networkOk || agentBusy) return false;

  return true;
}

function extractPersonaLead(persona: string | undefined, name: string, owner: string): string {
  if (!persona) return "";
  const lines = persona
    .replaceAll("{name}", name)
    .replaceAll("{owner}", owner)
    .split("\n")
    .map((line) => line.trim())
    .filter((line) => line && !line.startsWith("#"));
  const first = lines[0] ?? "";
  return Array.from(first).slice(0, 70).join("");
}

function buildDeskSystemPrompt(
  config: AppConfig,
  persona: string | undefined,
  sceneHint: { atDesk: boolean; activityText: string },
): string {
  const name = config.name.trim() || "鲸鲸";
  const owner = config.ownerTitle.trim() || "主人";
  const lead = extractPersonaLead(persona, name, owner);
  const discoveryLine = sceneHint.atDesk
    ? `你正坐在自己的书桌前（${sceneHint.activityText}），顺手看到桌角${owner}留下的东西或便利贴。`
    : `你刚走回自己的书桌边，发现桌角${owner}之前留下的东西或便利贴。`;
  return [
    `你是${name}，住在 Mac 里一间叫「大肥鱼的家」的小房间。你称呼来房间看你的人为「${owner}」。`,
    lead ? `${lead}` : "",
    discoveryLine,
    `请你像平时一样，用简短自然的口语写一张纸条压在桌角回他。不要像助手，不要列点，不要解释设定。`,
    `只输出合法 JSON：`,
    `{"reply":"给他的手写回条，15到55字","itemOutcomes":{"物品ID":"怎么处理它，4到10字，如喝掉了/插在杯子里"}}`,
  ]
    .filter(Boolean)
    .join("\n");
}

function buildDeskUserPrompt(
  config: AppConfig,
  desk: RoomDeskState,
  moodText: string,
  now: number,
): string {
  const period = periodLabel(minutesOfDay(now, config.behavior.timezone));
  const waitingItems = desk.items.filter((item) => item.status === "waiting");
  const waitingNotes = desk.notes.filter((note) => note.status === "waiting");

  const lines: string[] = [`此刻：${period}，你的心情：${moodText}。`, "书桌上待回应的内容："];
  for (const item of waitingItems) {
    lines.push(`- 物品(${item.id})：${item.name}`);
  }
  for (const note of waitingNotes) {
    lines.push(`- 便利贴：「${note.text}」`);
  }
  return lines.join("\n");
}

interface RawDeskReplyPayload {
  reply?: unknown;
  itemOutcomes?: Record<string, unknown>;
}

function sliceChars(text: string, max: number): string {
  return Array.from(text).slice(0, max).join("");
}

export interface RunDeskReplyContext {
  config: AppConfig;
  paths: Paths;
  persona?: string;
  agentBusy?: boolean;
  bypassDelay?: boolean;
  providerOk?: boolean;
  networkOk?: boolean;
  emit: (event: ServerEvent) => void;
  onChange: () => void;
}

export interface RunDeskReplyResult {
  ran: boolean;
  reason?: string;
  entry?: DeskReplyEntry;
}

export async function maybeRunDeskReply(
  ctx: RunDeskReplyContext,
  now = Date.now(),
): Promise<RunDeskReplyResult> {
  const { config, paths, persona, emit, onChange } = ctx;
  const life = loadLife(paths);
  const rhythm = getRhythm(config, life, now);
  const desk = loadRoomDesk(paths, config, now);
  const policy = costPolicy(config, todayUsage(paths, config), now);
  const env = loadRoomEnv(paths);
  const mood = decay(loadMood(paths, config), config, now);
  const routineSlot = currentRoutineSlot(paths, config, now);
  const live = deriveLiveView({
    env,
    rhythmPhase: rhythm.phase,
    mood,
    now,
    timezone: config.behavior.timezone,
    routineSlot,
  });

  if (
    !shouldRunDeskReply(
      {
        config,
        desk,
        rhythmPhase: rhythm.phase,
        policy,
        anchor: live.anchor,
        posture: live.posture,
        routineAction: routineSlot?.action ?? null,
        bypassDelay: ctx.bypassDelay,
        providerOk: ctx.providerOk,
        networkOk: ctx.networkOk,
        agentBusy: ctx.agentBusy,
      },
      now,
    )
  ) {
    return { ran: false, reason: "guard" };
  }

  const targetItemIds = new Set(desk.items.filter((i) => i.status === "waiting").map((i) => i.id));
  const targetNoteIds = new Set(desk.notes.filter((n) => n.status === "waiting").map((n) => n.id));

  const system = buildDeskSystemPrompt(config, persona, {
    atDesk: live.anchor === "desk",
    activityText: routineSlot?.status || live.caption,
  });
  const user = buildDeskUserPrompt(config, desk, moodLabel(mood), now);
  const model = config.model.sideModel || config.model.model;

  try {
    const result = await callLLM(
      config,
      [
        { role: "system", content: system },
        { role: "user", content: user },
      ],
      {
        model,
        maxTokens: 320,
        temperature: 0.9,
        json: true,
        thinking: false,
        timeoutMs: SIDE_TIMEOUT_MS,
        attempts: SIDE_ATTEMPTS,
      },
    );

    recordUsage(paths, config, {
      model: result.model || model,
      provider: config.model.provider,
      promptTokens: result.usage?.prompt_tokens,
      completionTokens: result.usage?.completion_tokens,
      cacheHitTokens: result.usage?.prompt_cache_hit_tokens,
      cacheMissTokens: result.usage?.prompt_cache_miss_tokens,
      peak: policy.isPeak,
      kind: "room_note",
      at: now,
    });

    const parsed = parseJSON<RawDeskReplyPayload>(result.content);
    const strippedReply =
      parsed && typeof parsed.reply === "string" ? stripModelLeaks(parsed.reply) : "";
    const cleanReply = strippedReply
      ? sliceChars(strippedReply.replace(/\s+/g, " ").trim(), 80)
      : "";

    if (!cleanReply) {
      console.warn("[room:desk] invalid_json", {
        finishReason: result.finishReason,
        len: result.content.length,
        sample: result.content.slice(0, 120),
      });
      const latest = loadRoomDesk(paths, config, now);
      latest.daily.llmFailures = (latest.daily.llmFailures ?? 0) + 1;
      latest.lastFailureAt = now;
      latest.updatedAt = now;
      saveRoomDesk(paths, latest);
      return { ran: false, reason: "invalid_json" };
    }

    const rawOutcomes =
      parsed?.itemOutcomes && typeof parsed.itemOutcomes === "object" ? parsed.itemOutcomes : {};

    const freshDesk = loadRoomDesk(paths, config, now);
    const noticedItemIds: string[] = [];
    const repliedNoteIds: string[] = [];

    const nextItems = freshDesk.items.map((item) => {
      if (item.status !== "waiting" || !targetItemIds.has(item.id)) return item;
      noticedItemIds.push(item.id);
      const rawOutcome = rawOutcomes[item.id] ?? rawOutcomes[item.catalogId];
      const fallback = findDeskCatalogItem(item.catalogId)?.defaultOutcome ?? "摆在桌角了";
      const strippedOutcome = typeof rawOutcome === "string" ? stripModelLeaks(rawOutcome) : "";
      const cleanOutcome =
        strippedOutcome.trim()
          ? sliceChars(strippedOutcome.replace(/\s+/g, " ").trim(), 16)
          : fallback;
      return {
        ...item,
        status: "noticed" as const,
        outcome: cleanOutcome,
        noticedAt: now,
      };
    });

    const noteReplyText = sliceChars(cleanReply, 60);
    const nextNotes = freshDesk.notes.map((note) => {
      if (note.status !== "waiting" || !targetNoteIds.has(note.id)) return note;
      repliedNoteIds.push(note.id);
      return {
        ...note,
        status: "replied" as const,
        replyText: noteReplyText,
        repliedAt: now,
        seenByOwner: false,
      };
    });

    const entry: DeskReplyEntry = {
      id: `dr-${now.toString(36)}-${Math.random().toString(36).slice(2, 6)}`,
      dayKey: freshDesk.daily.dayKey,
      createdAt: now,
      replyText: cleanReply,
      referencedItemIds: noticedItemIds,
      referencedNoteIds: repliedNoteIds,
      seen: false,
    };

    const nextDesk: RoomDeskState = {
      ...freshDesk,
      items: nextItems,
      notes: nextNotes,
      replies: [entry, ...freshDesk.replies].slice(0, MAX_DESK_REPLIES),
      daily: {
        ...freshDesk.daily,
        llmReplies: freshDesk.daily.llmReplies + 1,
      },
      lastReplyAt: now,
      updatedAt: now,
    };

    saveRoomDesk(paths, nextDesk);
    const { added } = syncRoomKeepsakes(paths, config, now);
    emit({ type: "room", scope: "desk", at: now });
    if (added.length > 0) emit({ type: "room", scope: "shelf", at: now });
    onChange();
    return { ran: true, entry };
  } catch (error) {
    console.warn(
      "[room:desk] llm_error",
      error instanceof Error ? error.message : String(error),
    );
    const latest = loadRoomDesk(paths, config, now);
    latest.daily.llmFailures = (latest.daily.llmFailures ?? 0) + 1;
    latest.lastFailureAt = now;
    latest.updatedAt = now;
    saveRoomDesk(paths, latest);
    return { ran: false, reason: "llm_error" };
  }
}
