import crypto from "node:crypto";
import path from "node:path";
import type { AppConfig } from "./types.js";
import type { Paths } from "./config.js";
import type { MemoryStore } from "./memory.js";
import type { ServerEvent } from "./events.js";
import { BACKGROUND_ATTEMPTS, BACKGROUND_TIMEOUT_MS, callLLM, parseJSON } from "./llm.js";
import { stripModelLeaks } from "./leakGuard.js";
import { isPeak } from "./pricing.js";
import { recordUsage } from "./usage.js";
import { appendTimeline } from "./timeline.js";
import { logicalDayKey, type Schedule } from "./schedule.js";
import { isRestDay } from "./holidays.js";
import { providerAllowsNonEssential } from "./provider.js";
import { localNetworkAvailable } from "./network.js";
import { isConsolidating } from "./consolidate.js";
import { backupFile, readJson, readText, writeJson } from "./store.js";
import { notesFile, writeNotes } from "./web.js";

export const TOPIC_CHAR_THRESHOLD = 500;
export const TOPIC_ITEM_THRESHOLD = 8;
export const TOPIC_MAX_PER_RUN = 5;
export const TOPIC_MAX_OUTPUT_CHARS = 1400;
export const NOTES_CHAR_THRESHOLD = 1500;
export const NOTES_MAX_OUTPUT_CHARS = 2400;
export const MIN_AUTO_INTERVAL_DAYS = 6;
export const OVERDUE_AUTO_DAYS = 9;
export const MANUAL_COOLDOWN_MS = 10 * 60_000;
export const INCREMENTAL_GUARD_WINDOW_MS = 7 * 86_400_000;

export interface TidiedFileRecord {
  hash: string;
  chars: number;
  items: number;
  tidiedAt: number;
}

export interface WeeklyTidyState {
  version: 1;
  lastAutoDay: string;
  lastRunAt: number;
  lastManualAt: number;
  lastIndexHash: string;
  topics: Record<string, TidiedFileRecord>;
  notes?: TidiedFileRecord;
  lastError?: { at: number; code: string; detail?: string };
}

export interface WeeklyTidyContext {
  config: AppConfig;
  paths: Paths;
  memory: MemoryStore;
  emit: (event: ServerEvent) => void;
  onChange: () => void;
}

export type WeeklyTidyCode =
  | "ok"
  | "nothing-to-tidy"
  | "cooldown"
  | "busy"
  | "model-error";

export interface WeeklyTidyOutcome {
  ok: boolean;
  code: WeeklyTidyCode;
  mergedCount: number;
  tidiedTopics: number;
  tidiedNotes: number;
  detail?: string;
}

interface MergePlanItem {
  target?: string;
  sources?: string[];
}

interface MergePlanResult {
  merges?: MergePlanItem[];
}

interface TidyContentResult {
  content?: string;
}

let activeRun: Promise<WeeklyTidyOutcome> | null = null;

export function isWeeklyTidying(): boolean {
  return activeRun !== null;
}

function stateFile(p: Paths): string {
  return path.join(p.state, "weekly-tidy.json");
}

export function defaultWeeklyTidyState(): WeeklyTidyState {
  return {
    version: 1,
    lastAutoDay: "",
    lastRunAt: 0,
    lastManualAt: 0,
    lastIndexHash: "",
    topics: {},
  };
}

export function loadWeeklyTidyState(p: Paths): WeeklyTidyState {
  const raw = readJson<Partial<WeeklyTidyState>>(stateFile(p), {});
  return {
    ...defaultWeeklyTidyState(),
    ...raw,
    topics: raw.topics && typeof raw.topics === "object" ? raw.topics : {},
  };
}

export function saveWeeklyTidyState(p: Paths, state: WeeklyTidyState): void {
  writeJson(stateFile(p), state);
}

export function sha256(text: string): string {
  return crypto.createHash("sha256").update(text).digest("hex");
}

export function countListItems(text: string): number {
  return text
    .split("\n")
    .filter((line) => line.trimStart().startsWith("- ")).length;
}

export function daysBetween(prevDay: string, currDay: string): number {
  if (!prevDay || !/^\d{4}-\d{2}-\d{2}$/.test(prevDay) || !/^\d{4}-\d{2}-\d{2}$/.test(currDay)) {
    return Infinity;
  }
  const prevMs = Date.parse(`${prevDay}T00:00:00Z`);
  const currMs = Date.parse(`${currDay}T00:00:00Z`);
  if (!Number.isFinite(prevMs) || !Number.isFinite(currMs)) return Infinity;
  return Math.floor((currMs - prevMs) / 86_400_000);
}

export function shouldTidyTopic(
  text: string,
  record: TidiedFileRecord | undefined,
  now: number,
): boolean {
  const trimmed = text.trim();
  const chars = trimmed.length;
  const items = countListItems(trimmed);
  if (chars <= TOPIC_CHAR_THRESHOLD && items <= TOPIC_ITEM_THRESHOLD) return false;

  // 护栏 1：SHA-256 内容指纹幂等跳过
  const hash = sha256(trimmed);
  if (record && record.hash === hash) return false;

  // 护栏 2：7 天内增量变化门槛
  if (
    record &&
    now - record.tidiedAt < INCREMENTAL_GUARD_WINDOW_MS &&
    chars - record.chars < 120 &&
    items - record.items < 3
  ) {
    return false;
  }

  return true;
}

export function shouldTidyNotes(
  text: string,
  record: TidiedFileRecord | undefined,
  now: number,
): boolean {
  const trimmed = text.trim();
  const chars = trimmed.length;
  if (chars <= NOTES_CHAR_THRESHOLD) return false;

  // 护栏 1：SHA-256 内容指纹幂等跳过
  const hash = sha256(trimmed);
  if (record && record.hash === hash) return false;

  // 护栏 2：7 天内增量变化门槛
  if (
    record &&
    now - record.tidiedAt < INCREMENTAL_GUARD_WINDOW_MS &&
    chars - record.chars < 250
  ) {
    return false;
  }

  return true;
}

export function passesLengthGuard(
  kind: "topic" | "merge" | "notes",
  originalChars: number,
  nextChars: number,
): boolean {
  if (kind === "merge") {
    return nextChars >= 60;
  }
  if (kind === "notes") {
    if (originalChars >= 800 && nextChars < Math.max(150, Math.floor(originalChars * 0.25))) {
      return false;
    }
    return nextChars > 0;
  }
  if (originalChars >= 300 && nextChars < Math.max(60, Math.floor(originalChars * 0.3))) {
    return false;
  }
  return nextChars > 0;
}

function topicPreview(text: string): { chars: number; items: number; preview: string } {
  const trimmed = text.trim();
  const body = trimmed
    .replace(/^#.*$/gm, "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60);
  return {
    chars: trimmed.length,
    items: countListItems(trimmed),
    preview: body || "（空）",
  };
}

function hasPendingWork(
  paths: Paths,
  memory: MemoryStore,
  state: WeeklyTidyState,
  now: number,
): boolean {
  const titles = memory.topicTitles();
  if (titles.length >= 2 && sha256(titles.join("\n")) !== state.lastIndexHash) {
    return true;
  }
  for (const title of titles) {
    const text = readText(memory.topicFile(title), "");
    if (shouldTidyTopic(text, state.topics[title], now)) return true;
  }
  const notesText = readText(notesFile(paths), "");
  if (shouldTidyNotes(notesText, state.notes, now)) return true;
  return false;
}

export function shouldRunAutoWeeklyTidy(
  input: {
    config: AppConfig;
    paths: Paths;
    memory: MemoryStore;
    schedule: Pick<Schedule, "day" | "phase">;
    policy: { allowConsolidation: boolean; isPeak: boolean; budgetState: string };
    agentBusy: boolean;
  },
  now = Date.now(),
): boolean {
  const { config, paths, memory, schedule, policy, agentBusy } = input;
  if (!config.model.apiKey || !config.model.model) return false;
  if (schedule.phase === "asleep" || agentBusy || isConsolidating() || isWeeklyTidying()) {
    return false;
  }
  if (!policy.allowConsolidation || policy.isPeak || policy.budgetState !== "ok") return false;
  if (!providerAllowsNonEssential() || !localNetworkAvailable()) return false;

  const state = loadWeeklyTidyState(paths);
  const daysSince = daysBetween(state.lastAutoDay, schedule.day);
  if (daysSince < MIN_AUTO_INTERVAL_DAYS) return false;
  if (!isRestDay(schedule.day) && daysSince < OVERDUE_AUTO_DAYS) return false;

  if (!hasPendingWork(paths, memory, state, now)) {
    state.lastAutoDay = schedule.day;
    saveWeeklyTidyState(paths, state);
    return false;
  }

  return true;
}

function validateMerges(
  rawMerges: MergePlanItem[] | undefined,
  titles: string[],
): { target: string; sources: string[] }[] {
  if (!Array.isArray(rawMerges)) return [];
  const titleSet = new Set(titles);
  const used = new Set<string>();
  const valid: { target: string; sources: string[] }[] = [];

  for (const item of rawMerges) {
    const target = String(item?.target ?? "").trim();
    if (!target || !titleSet.has(target) || used.has(target)) continue;
    const rawSources = Array.isArray(item?.sources) ? item.sources : [];
    const sources: string[] = [];
    for (const s of rawSources) {
      const src = String(s ?? "").trim();
      if (!src || src === target || !titleSet.has(src) || used.has(src) || sources.includes(src)) {
        continue;
      }
      sources.push(src);
    }
    if (!sources.length) continue;
    used.add(target);
    for (const s of sources) used.add(s);
    valid.push({ target, sources });
    if (valid.length >= TOPIC_MAX_PER_RUN) break;
  }
  return valid;
}

export async function runWeeklyTidy(
  ctx: WeeklyTidyContext,
  options: { trigger: "auto" | "manual"; now?: number },
): Promise<WeeklyTidyOutcome> {
  // 护栏 3：内存单飞锁
  if (activeRun) {
    return {
      ok: false,
      code: "busy",
      mergedCount: 0,
      tidiedTopics: 0,
      tidiedNotes: 0,
      detail: "话题整理正在进行中。",
    };
  }

  const run = executeWeeklyTidy(ctx, options).finally(() => {
    activeRun = null;
  });
  activeRun = run;
  return run;
}

async function executeWeeklyTidy(
  ctx: WeeklyTidyContext,
  options: { trigger: "auto" | "manual"; now?: number },
): Promise<WeeklyTidyOutcome> {
  const { config, paths, memory, emit, onChange } = ctx;
  const now = options.now ?? Date.now();
  const day = logicalDayKey(config, now);
  const state = loadWeeklyTidyState(paths);

  const titles = memory.topicTitles();
  const indexHash = sha256(titles.join("\n"));
  const hasNewUnrecordedTitle = titles.some((t) => !state.topics[t]);
  const needsMergePlan =
    titles.length >= 2 &&
    (indexHash !== state.lastIndexHash || (options.trigger === "manual" && hasNewUnrecordedTitle));

  const candidateTopics = titles
    .map((title) => ({
      title,
      text: readText(memory.topicFile(title), "").trim(),
    }))
    .filter(({ title, text }) => shouldTidyTopic(text, state.topics[title], now))
    .sort((a, b) => b.text.length - a.text.length);

  const nFile = notesFile(paths);
  const notesText = readText(nFile, "").trim();
  const notesNeedsTidy = shouldTidyNotes(notesText, state.notes, now);

  // 护栏 3：无事可做直接返回，0 Token
  if (!needsMergePlan && !candidateTopics.length && !notesNeedsTidy) {
    return {
      ok: true,
      code: "nothing-to-tidy",
      mergedCount: 0,
      tidiedTopics: 0,
      tidiedNotes: 0,
      detail: "话题和笔记目前都很整齐，暂时不需要再整理。",
    };
  }

  // 护栏 3：手动短冷却
  if (
    options.trigger === "manual" &&
    state.lastManualAt > 0 &&
    now - state.lastManualAt < MANUAL_COOLDOWN_MS &&
    !needsMergePlan
  ) {
    return {
      ok: true,
      code: "cooldown",
      mergedCount: 0,
      tidiedTopics: 0,
      tidiedNotes: 0,
      detail: "话题和笔记目前都很整齐，暂时不需要再整理。",
    };
  }

  let mergedCount = 0;
  let tidiedTopics = 0;
  let tidiedNotes = 0;

  try {
    // 阶段一：话题近义归并规划
    let merges: { target: string; sources: string[] }[] = [];
    if (needsMergePlan) {
      const summaryLines: string[] = [];
      let totalLen = 0;
      for (const title of titles) {
        const text = readText(memory.topicFile(title), "");
        const info = topicPreview(text);
        const line = `- ${title}（${info.chars}字，${info.items}条；预览：${info.preview}）`;
        if (totalLen + line.length > 3000) break;
        summaryLines.push(line);
        totalLen += line.length + 1;
      }

      const planResult = await callLLM(
        config,
        [
          {
            role: "system",
            content: [
              "你是记忆话题归并规划器，只负责找出确属同一主题的近义重复话题组。",
              "不要强行合并不同主题的话题。如果没有需要合并的，返回 {\"merges\":[]}。",
              "只输出 JSON：{\"merges\":[{\"target\":\"保留的主标题\",\"sources\":[\"要并入的旧标题1\"]}]}。",
            ].join("\n"),
          },
          {
            role: "user",
            content: `现有话题列表（${titles.length} 个）：\n${summaryLines.join("\n")}`,
          },
        ],
        {
          maxTokens: 600,
          model: config.model.sideModel,
          temperature: 0.1,
          json: true,
          attempts: BACKGROUND_ATTEMPTS,
          timeoutMs: BACKGROUND_TIMEOUT_MS,
        },
      );
      recordUsage(paths, config, {
        model: planResult.model,
        provider: config.model.provider,
        promptTokens: planResult.usage.prompt_tokens,
        completionTokens: planResult.usage.completion_tokens,
        cacheHitTokens: planResult.usage.prompt_cache_hit_tokens,
        cacheMissTokens: planResult.usage.prompt_cache_miss_tokens,
        peak: isPeak(config, now),
        kind: "tidy",
      });

      const parsedPlan = parseJSON<MergePlanResult>(planResult.content);
      merges = validateMerges(parsedPlan?.merges, titles);
      state.lastIndexHash = indexHash;
    }

    // 阶段二：构造任务队列（最多 TOPIC_MAX_PER_RUN = 5 项）
    const mergeInvolved = new Set<string>();
    for (const m of merges) {
      mergeInvolved.add(m.target);
      for (const s of m.sources) mergeInvolved.add(s);
    }

    type TopicTask =
      | { kind: "merge"; target: string; sources: string[] }
      | { kind: "tidy"; target: string; text: string };

    const tasks: TopicTask[] = merges.map((m) => ({
      kind: "merge",
      target: m.target,
      sources: m.sources,
    }));

    for (const candidate of candidateTopics) {
      if (tasks.length >= TOPIC_MAX_PER_RUN) break;
      if (mergeInvolved.has(candidate.title)) continue;
      tasks.push({ kind: "tidy", target: candidate.title, text: candidate.text });
    }

    if (!tasks.length && !notesNeedsTidy) {
      saveWeeklyTidyState(paths, state);
      return {
        ok: true,
        code: "nothing-to-tidy",
        mergedCount: 0,
        tidiedTopics: 0,
        tidiedNotes: 0,
        detail: "话题和笔记目前都很整齐，暂时不需要再整理。",
      };
    }

    const topicSystem = [
      "你是长期记忆话题整理器，只负责把话题 Markdown 整理得干净、紧凑、好检索。",
      "规则：",
      "1. 保留所有仍然有效的具体事实、偏好、细节和日期标记；",
      "2. 合并意思重复或高度相似的条目；",
      "3. 按 `# 标题` + `## 日期或小类` + `- 条目` 的简洁 Markdown 输出；",
      `4. 严禁编造原文未提及的信息，严禁过度抽象导致细节丢失；总长控制在 ${TOPIC_MAX_OUTPUT_CHARS} 字以内。`,
      "只输出 JSON：{\"content\":\"# ...\"}。",
    ].join("\n");

    for (const task of tasks) {
      let originalText = "";
      let userPrompt = "";
      if (task.kind === "merge") {
        const parts = [task.target, ...task.sources].map((title) => {
          const body = readText(memory.topicFile(title), "").trim();
          return `### 话题「${title}」\n${body}`;
        });
        originalText = parts.join("\n\n");
        userPrompt = `请将以下近义话题合并整理为主标题「${task.target}」：\n\n${originalText}`;
      } else {
        originalText = task.text;
        userPrompt = `请整理话题「${task.target}」：\n\n${originalText}`;
      }

      const res = await callLLM(
        config,
        [
          { role: "system", content: topicSystem },
          { role: "user", content: userPrompt },
        ],
        {
          maxTokens: 1600,
          model: config.model.sideModel,
          temperature: 0.2,
          json: true,
          attempts: BACKGROUND_ATTEMPTS,
          timeoutMs: BACKGROUND_TIMEOUT_MS,
        },
      );
      recordUsage(paths, config, {
        model: res.model,
        provider: config.model.provider,
        promptTokens: res.usage.prompt_tokens,
        completionTokens: res.usage.completion_tokens,
        cacheHitTokens: res.usage.prompt_cache_hit_tokens,
        cacheMissTokens: res.usage.prompt_cache_miss_tokens,
        peak: isPeak(config, now),
        kind: "tidy",
      });

      const parsed = parseJSON<TidyContentResult>(res.content);
      const cleaned = stripModelLeaks(String(parsed?.content ?? "")).trim().slice(0, TOPIC_MAX_OUTPUT_CHARS);
      if (!passesLengthGuard(task.kind === "merge" ? "merge" : "topic", originalText.length, cleaned.length)) {
        continue;
      }

      memory.writeTopic(task.target, cleaned);
      if (task.kind === "merge") {
        for (const src of task.sources) {
          if (src !== task.target) {
            memory.archiveTopic(src, day);
            delete state.topics[src];
          }
        }
        mergedCount += 1;
      }
      tidiedTopics += 1;
      state.topics[task.target] = {
        hash: sha256(cleaned),
        chars: cleaned.length,
        items: countListItems(cleaned),
        tidiedAt: now,
      };
    }

    // 阶段三：web/notes.md 精简
    if (notesNeedsTidy) {
      const notesRes = await callLLM(
        config,
        [
          {
            role: "system",
            content: [
              "你是个人笔记整理器，负责把零散的读书与网页摘录整理干净。",
              `规则：保留日期标记和有意思的摘录/想法，合并重复项，总长控制在 ${NOTES_MAX_OUTPUT_CHARS} 字以内，不要编造原文没有的内容。`,
              "只输出 JSON：{\"content\":\"...\"}。",
            ].join("\n"),
          },
          {
            role: "user",
            content: `请整理以下笔记：\n\n${notesText}`,
          },
        ],
        {
          maxTokens: 2000,
          model: config.model.sideModel,
          temperature: 0.2,
          json: true,
          attempts: BACKGROUND_ATTEMPTS,
          timeoutMs: BACKGROUND_TIMEOUT_MS,
        },
      );
      recordUsage(paths, config, {
        model: notesRes.model,
        provider: config.model.provider,
        promptTokens: notesRes.usage.prompt_tokens,
        completionTokens: notesRes.usage.completion_tokens,
        cacheHitTokens: notesRes.usage.prompt_cache_hit_tokens,
        cacheMissTokens: notesRes.usage.prompt_cache_miss_tokens,
        peak: isPeak(config, now),
        kind: "tidy",
      });

      const parsedNotes = parseJSON<TidyContentResult>(notesRes.content);
      const cleanedNotes = stripModelLeaks(String(parsedNotes?.content ?? ""))
        .trim()
        .slice(0, NOTES_MAX_OUTPUT_CHARS);
      if (passesLengthGuard("notes", notesText.length, cleanedNotes.length)) {
        backupFile(paths, nFile, "notes");
        writeNotes(paths, cleanedNotes + "\n");
        tidiedNotes = 1;
        state.notes = {
          hash: sha256(cleanedNotes),
          chars: cleanedNotes.length,
          items: countListItems(cleanedNotes),
          tidiedAt: now,
        };
      }
    }

    if (mergedCount > 0 || tidiedTopics > 0 || tidiedNotes > 0) {
      state.lastRunAt = now;
      if (options.trigger === "auto") state.lastAutoDay = day;
      if (options.trigger === "manual") state.lastManualAt = now;
      delete state.lastError;
      saveWeeklyTidyState(paths, state);

      let timelineText = "";
      if (mergedCount > 0 && tidiedNotes > 0) {
        timelineText = `合并并整理了 ${tidiedTopics} 个话题和自己的笔记`;
      } else if (mergedCount > 0) {
        timelineText = `合并并整理了 ${tidiedTopics} 个话题`;
      } else if (tidiedTopics > 0 && tidiedNotes > 0) {
        timelineText = `整理了 ${tidiedTopics} 个话题和自己的笔记`;
      } else if (tidiedTopics > 0) {
        timelineText = `整理了 ${tidiedTopics} 个话题`;
      } else {
        timelineText = "整理了自己的笔记";
      }

      appendTimeline(paths, config, { kind: "memory", text: timelineText, ts: now, meta: { day } });
      emit({ type: "timeline", event: { ts: now, kind: "memory", text: timelineText } });
      onChange();

      const parts: string[] = [];
      if (tidiedTopics > 0) parts.push(`更新了 ${tidiedTopics} 个话题`);
      if (tidiedNotes > 0) parts.push("精简了笔记");
      return {
        ok: true,
        code: "ok",
        mergedCount,
        tidiedTopics,
        tidiedNotes,
        detail: `整理完成：${parts.join("、")}（旧版本已备份/归档）。`,
      };
    }

    saveWeeklyTidyState(paths, state);
    return {
      ok: true,
      code: "nothing-to-tidy",
      mergedCount: 0,
      tidiedTopics: 0,
      tidiedNotes: 0,
      detail: "话题和笔记目前都很整齐，暂时不需要再整理。",
    };
  } catch (error) {
    const detail = error instanceof Error ? error.message : "话题整理失败。";
    state.lastError = { at: now, code: "model-error", detail };
    saveWeeklyTidyState(paths, state);
    return {
      ok: false,
      code: "model-error",
      mergedCount,
      tidiedTopics,
      tidiedNotes,
      detail,
    };
  }
}
