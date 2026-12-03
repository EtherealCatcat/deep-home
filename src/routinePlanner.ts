import { pendingReminders } from "./care.js";
import { dayTranscriptBetween } from "./chat.js";
import type { Paths } from "./config.js";
import { loadLife } from "./life.js";
import { callLLM, parseJSON, SIDE_ATTEMPTS, SIDE_TIMEOUT_MS } from "./llm.js";
import type { MemoryStore } from "./memory.js";
import { decay, loadMood, moodLabel } from "./mood.js";
import { localNetworkAvailable } from "./network.js";
import { costPolicy, type CostPolicy } from "./pricing.js";
import { providerAllowsNonEssential } from "./provider.js";
import {
  ensureDailyRoutine,
  LLM_ALLOWED_ACTIONS,
  loadRoutine,
  ROUTINE_ACTIONS,
  saveRoutine,
  type DailyRoutineState,
  type RoutineActionId,
} from "./routine.js";
import { getSchedule, logicalDayRange, type Schedule } from "./schedule.js";
import { addDays, formatClock } from "./time.js";
import type { AppConfig } from "./types.js";
import { recordUsage, todayUsage } from "./usage.js";

export const ROUTINE_PLAN_RETRY_COOLDOWN_MS = 30 * 60_000;
export const ROUTINE_PLAN_MIN_BEFORE_SLEEP_MS = 2 * 3_600_000;
export const ROUTINE_PLAN_MAX_ATTEMPTS = 2;

export interface RoutinePlannerGuardContext {
  config: AppConfig;
  state: DailyRoutineState;
  schedule: Pick<Schedule, "phase" | "sleepAt">;
  policy: Pick<CostPolicy, "allowSideCalls" | "isPeak" | "budgetState">;
  providerOk?: boolean;
  networkOk?: boolean;
  agentBusy?: boolean;
}

export function shouldPlanRoutineWithLLM(
  ctx: RoutinePlannerGuardContext,
  now = Date.now(),
): boolean {
  const { config, state, schedule, policy } = ctx;
  if (!config.model.apiKey.trim() || !config.model.model.trim()) return false;
  if (schedule.phase === "asleep") return false;
  if (state.llmPlanned) return false;
  if (state.llmAttempts >= ROUTINE_PLAN_MAX_ATTEMPTS) return false;
  if (
    state.llmLastAttemptAt > 0 &&
    now - state.llmLastAttemptAt < ROUTINE_PLAN_RETRY_COOLDOWN_MS
  ) {
    return false;
  }
  if (schedule.sleepAt - now < ROUTINE_PLAN_MIN_BEFORE_SLEEP_MS) return false;

  const futureFlexSlots = state.slots.filter((s) => !s.locked && s.startAt > now);
  if (futureFlexSlots.length < 2) return false;

  if (!policy.allowSideCalls || policy.isPeak || policy.budgetState !== "ok") return false;

  const providerOk = ctx.providerOk ?? providerAllowsNonEssential();
  const networkOk = ctx.networkOk ?? localNetworkAvailable();
  const agentBusy = ctx.agentBusy ?? false;
  if (!providerOk || !networkOk || agentBusy) return false;

  return true;
}

function sliceChars(text: string, max: number): string {
  return Array.from(text).slice(0, max).join("");
}

function cleanLine(raw: unknown, max: number): string {
  if (typeof raw !== "string") return "";
  return sliceChars(raw.replace(/\s+/g, " ").trim(), max);
}

export interface RawRoutinePlanPayload {
  note?: unknown;
  updates?: unknown;
}

export function applyRoutinePlanUpdates(
  state: DailyRoutineState,
  payload: RawRoutinePlanPayload | null,
  now: number,
): { nextState: DailyRoutineState; appliedCount: number } {
  if (!payload || typeof payload !== "object") {
    return { nextState: state, appliedCount: 0 };
  }

  const rawUpdates = Array.isArray(payload.updates) ? payload.updates : [];
  const updateMap = new Map<
    string,
    { action: RoutineActionId; status: string; detail: string }
  >();

  for (const item of rawUpdates) {
    if (!item || typeof item !== "object") continue;
    const obj = item as Record<string, unknown>;
    const id = typeof obj.id === "string" ? obj.id.trim() : "";
    const action = typeof obj.action === "string" ? obj.action.trim() : "";
    if (!id || !LLM_ALLOWED_ACTIONS.has(action as RoutineActionId)) continue;
    const status = cleanLine(obj.status, 20);
    const detail = cleanLine(obj.detail, 50);
    if (!status) continue;
    updateMap.set(id, {
      action: action as RoutineActionId,
      status,
      detail: detail || ROUTINE_ACTIONS[action as RoutineActionId].variants[0].detail,
    });
  }

  let appliedCount = 0;
  const nextSlots = state.slots.map((slot) => {
    if (slot.locked || slot.startAt <= now) return slot;
    const patch = updateMap.get(slot.id);
    if (!patch) return slot;
    appliedCount += 1;
    return {
      ...slot,
      action: patch.action,
      label: ROUTINE_ACTIONS[patch.action].label,
      status: patch.status,
      detail: patch.detail,
      source: "llm" as const,
    };
  });

  const note = cleanLine(payload.note, 40);
  const nextState: DailyRoutineState = {
    ...state,
    slots: nextSlots,
    llmPlanned: true,
    llmPlannedAt: now,
    ...(note ? { llmNote: note } : {}),
    updatedAt: now,
  };
  return { nextState, appliedCount };
}

function buildPlannerSystemPrompt(config: AppConfig): string {
  const name = config.name.trim() || "鲸鲸";
  const owner = config.ownerTitle.trim() || "主人";
  return [
    `你是${name}，刚在心里安排今天接下来的日常。`,
    `如果昨天${owner}交代过你今天做什么或别做什么（比如让你出去走走、别熬夜看书、好好吃饭、早点休息），请优先顺着他的话调整对应时段的动作和细节；如果没特别交代，也可以按你今天的心情微调 1–3 个时段，让它们更像你自己的风格。`,
    `只能从以下允许的动作白名单中选择 action：breakfast | lunch | dinner | reading | tea | listening | daydream | watching_fish | tidying | writing | window | nap | outdoors | bath。`,
    `只输出合法 JSON：`,
    `{"note":"今天的小想法（可选，≤35字）","updates":[{"id":"槽位ID","action":"合法ActionId","status":"≤18字","detail":"≤45字"}]}`,
  ].join("\n");
}

function buildPlannerUserPrompt(input: {
  config: AppConfig;
  paths: Paths;
  memory?: MemoryStore;
  state: DailyRoutineState;
  moodText: string;
  now: number;
}): string {
  const { config, paths, memory, state, moodText, now } = input;
  const tz = config.behavior.timezone;
  const prevDay = addDays(state.day, -1);
  const prevRange = logicalDayRange(config, prevDay);
  const transcript = sliceChars(
    dayTranscriptBetween(paths, config, prevRange.start, prevRange.end, 24),
    900,
  );
  const reminders = pendingReminders(paths).slice(0, 5);
  const weSnippet = memory ? sliceChars(memory.readCore().we, 300) : "";

  const futureFlex = state.slots.filter((s) => !s.locked && s.startAt > now);
  const lockedAnchors = state.slots.filter((s) => s.locked && s.startAt > now);

  const lines: string[] = [
    `今天是 ${state.day}（${state.isRest ? "休息日" : "工作日"}），当前心情：${moodText}。`,
  ];

  if (transcript.trim()) {
    lines.push("", "## 昨日对话节选", transcript.trim());
  }
  if (reminders.length) {
    lines.push(
      "",
      "## 惦记着的事",
      ...reminders.map((r) => `- ${formatClock(r.dueAt, tz)} ${r.text}`),
    );
  }
  if (weSnippet.trim()) {
    lines.push("", "## 近期记忆", weSnippet.trim());
  }
  if (lockedAnchors.length) {
    lines.push(
      "",
      "## 固定时段（不可改）",
      ...lockedAnchors.map(
        (s) => `- ${formatClock(s.startAt, tz)}–${formatClock(s.endAt, tz)} ${s.label}`,
      ),
    );
  }
  lines.push(
    "",
    "## 今日待规划的未来弹性槽位",
    ...futureFlex.map(
      (s) =>
        `- id=${s.id} ${formatClock(s.startAt, tz)}–${formatClock(s.endAt, tz)} 当前：${s.action}（${s.status}）`,
    ),
  );
  return lines.join("\n");
}

export interface RunRoutinePlannerContext {
  config: AppConfig;
  paths: Paths;
  memory?: MemoryStore;
  persona?: string;
  agentBusy?: boolean;
  providerOk?: boolean;
  networkOk?: boolean;
  onChange: () => void;
}

export async function maybePlanRoutineWithLLM(
  ctx: RunRoutinePlannerContext,
  now = Date.now(),
): Promise<{ ran: boolean; reason?: string; appliedCount?: number }> {
  const { config, paths, memory, onChange } = ctx;
  const life = loadLife(paths);
  const schedule = getSchedule(config, now, life);
  const state = ensureDailyRoutine(paths, config, now);
  const policy = costPolicy(config, todayUsage(paths, config), now);

  if (
    !shouldPlanRoutineWithLLM(
      {
        config,
        state,
        schedule,
        policy,
        providerOk: ctx.providerOk,
        networkOk: ctx.networkOk,
        agentBusy: ctx.agentBusy,
      },
      now,
    )
  ) {
    return { ran: false, reason: "guard" };
  }

  const mood = decay(loadMood(paths, config), config, now);
  const system = buildPlannerSystemPrompt(config);
  const user = buildPlannerUserPrompt({
    config,
    paths,
    memory,
    state,
    moodText: moodLabel(mood),
    now,
  });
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
        maxTokens: 480,
        temperature: 0.7,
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
      kind: "routine",
      at: now,
    });

    const parsed = parseJSON<RawRoutinePlanPayload>(result.content);
    const fresh = loadRoutine(paths) ?? state;
    if (!parsed || typeof parsed !== "object") {
      saveRoutine(paths, {
        ...fresh,
        llmAttempts: fresh.llmAttempts + 1,
        llmLastAttemptAt: now,
        updatedAt: now,
      });
      return { ran: false, reason: "invalid_json" };
    }

    const { nextState, appliedCount } = applyRoutinePlanUpdates(fresh, parsed, now);
    saveRoutine(paths, {
      ...nextState,
      llmAttempts: fresh.llmAttempts + 1,
      llmLastAttemptAt: now,
    });
    onChange();
    return { ran: true, appliedCount };
  } catch {
    const fresh = loadRoutine(paths) ?? state;
    saveRoutine(paths, {
      ...fresh,
      llmAttempts: fresh.llmAttempts + 1,
      llmLastAttemptAt: now,
      updatedAt: now,
    });
    return { ran: false, reason: "llm_error" };
  }
}
