import { afterEach, describe, expect, it, vi } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { DEFAULT_CONFIG, ensureLayout, paths } from "../src/config.js";
import { MemoryStore } from "../src/memory.js";
import { callLLM } from "../src/llm.js";
import { providerAllowsNonEssential } from "../src/provider.js";
import { localNetworkAvailable } from "../src/network.js";
import { listFiles, readText } from "../src/store.js";
import {
  loadWeeklyTidyState,
  passesLengthGuard,
  runWeeklyTidy,
  saveWeeklyTidyState,
  shouldRunAutoWeeklyTidy,
  shouldTidyTopic,
} from "../src/weeklyTidy.js";

vi.mock("../src/llm.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/llm.js")>();
  return {
    ...actual,
    callLLM: vi.fn(),
  };
});

vi.mock("../src/provider.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/provider.js")>();
  return {
    ...actual,
    providerAllowsNonEssential: vi.fn(() => true),
  };
});

vi.mock("../src/network.js", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/network.js")>();
  return {
    ...actual,
    localNetworkAvailable: vi.fn(() => true),
  };
});

const roots: string[] = [];

function setup() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-tidy-"));
  roots.push(root);
  const p = paths(root);
  ensureLayout(p);
  const cfg = structuredClone(DEFAULT_CONFIG);
  cfg.model.apiKey = "sk-test-key";
  cfg.model.model = "deepseek-chat";
  cfg.model.sideModel = "deepseek-chat";
  const memory = new MemoryStore(p, cfg);
  memory.ensure();
  return { p, cfg, memory };
}

function llmResponse(json: unknown) {
  return {
    content: JSON.stringify(json),
    toolCalls: [],
    model: "deepseek-chat",
    usage: { prompt_tokens: 50, completion_tokens: 30, prompt_cache_hit_tokens: 0, prompt_cache_miss_tokens: 50 },
  };
}

afterEach(() => {
  vi.clearAllMocks();
  vi.mocked(providerAllowsNonEssential).mockReturnValue(true);
  vi.mocked(localNetworkAvailable).mockReturnValue(true);
  for (const root of roots.splice(0)) {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

describe("weekly topic & notes tidy", () => {
  it("deduplicates exact or contained entries in memory.appendTopic", () => {
    const { p, memory } = setup();
    memory.appendTopic("咖啡", "喜欢喝冰美式和澳白，不太加糖。", "2026-12-01");
    memory.appendTopic("咖啡", "喜欢喝冰美式和澳白，不太加糖。", "2026-12-02");
    memory.appendTopic("咖啡", "喜欢喝冰美式", "2026-12-02");

    const content = readText(memory.topicFile("咖啡"), "");
    const items = content.split("\n").filter((l) => l.trimStart().startsWith("- "));
    expect(items).toHaveLength(1);
    expect(p.topics).toBeTruthy();
  });

  it("Guardrail 1: skips repeated manual tidy with 0 LLM calls when content hash is unchanged", async () => {
    const { p, cfg, memory } = setup();
    const longTopic = `# 音乐\n\n${Array.from({ length: 10 }, (_, i) => `- 第 ${i + 1} 条记录：${"喜欢听后摇和爵士".repeat(4)}`).join("\n")}\n`;
    memory.writeTopic("音乐", longTopic);

    const tidiedContent = `# 音乐\n\n## 偏好\n- 喜欢听后摇、爵士和纯音乐，工作时常循环播放（2026-12-01），${"细节补充".repeat(60)}`;
    vi.mocked(callLLM).mockResolvedValueOnce(llmResponse({ content: tidiedContent }));

    const now = new Date("2026-12-05T14:00:00+08:00").getTime();
    const first = await runWeeklyTidy(
      { config: cfg, paths: p, memory, emit: vi.fn(), onChange: vi.fn() },
      { trigger: "manual", now },
    );
    expect(first.ok).toBe(true);
    expect(first.code).toBe("ok");
    expect(first.tidiedTopics).toBe(1);
    expect(callLLM).toHaveBeenCalledTimes(1);
    expect(vi.mocked(callLLM).mock.calls[0]?.[2]?.thinking).not.toBe(false);

    vi.mocked(callLLM).mockClear();
    const second = await runWeeklyTidy(
      { config: cfg, paths: p, memory, emit: vi.fn(), onChange: vi.fn() },
      { trigger: "manual", now: now + 60_000 },
    );
    expect(second.ok).toBe(true);
    expect(second.code).toBe("nothing-to-tidy");
    expect(callLLM).not.toHaveBeenCalled();
  });

  it("Guardrail 2: blocks re-tidy within 7 days on minor additions, allows on >= 120 chars or >= 3 items", () => {
    const now = new Date("2026-12-05T14:00:00+08:00").getTime();
    const base = `# 旅行\n\n${"- 喜欢去海边城市散步看日落".repeat(35)}`;
    const record = {
      hash: "old-hash",
      chars: base.trim().length,
      items: 1,
      tidiedAt: now - 2 * 86_400_000,
    };

    const minorAdd = `${base}\n- 顺手补了一句二十字以内的记录`;
    expect(shouldTidyTopic(minorAdd, record, now)).toBe(false);

    const majorCharsAdd = `${base}\n- ${"补充了很多新的具体行程与细节。".repeat(10)}`;
    expect(shouldTidyTopic(majorCharsAdd, record, now)).toBe(true);

    const threeItemsAdd = `${base}\n- 一\n- 二\n- 三`;
    expect(shouldTidyTopic(threeItemsAdd, record, now)).toBe(true);
  });

  it("Guardrail 3: rejects concurrent calls as busy and respects manual cooldown", async () => {
    const { p, cfg, memory } = setup();
    const longTopic = `# 电影\n\n${"喜欢看科幻和悬疑片，最近重温了星际穿越。".repeat(30)}`;
    memory.writeTopic("电影", longTopic);

    let resolveLLM!: (val: ReturnType<typeof llmResponse>) => void;
    vi.mocked(callLLM).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveLLM = resolve;
        }) as ReturnType<typeof callLLM>,
    );

    const now = new Date("2026-12-05T14:00:00+08:00").getTime();
    const pending = runWeeklyTidy(
      { config: cfg, paths: p, memory, emit: vi.fn(), onChange: vi.fn() },
      { trigger: "manual", now },
    );
    const concurrent = await runWeeklyTidy(
      { config: cfg, paths: p, memory, emit: vi.fn(), onChange: vi.fn() },
      { trigger: "manual", now },
    );
    expect(concurrent.ok).toBe(false);
    expect(concurrent.code).toBe("busy");

    resolveLLM(llmResponse({ content: `# 电影\n\n- 喜欢科幻与悬疑片，重温过星际穿越。${"细节".repeat(90)}` }));
    await pending;

    // 冷却期内即使大幅追加也不在 10 分钟内重复触发
    memory.appendTopic("电影", "新增内容详情：".repeat(60), "2026-12-05");
    const cooled = await runWeeklyTidy(
      { config: cfg, paths: p, memory, emit: vi.fn(), onChange: vi.fn() },
      { trigger: "manual", now: now + 2 * 60_000 },
    );
    expect(cooled.code).toBe("cooldown");
  });

  it("Guardrail 4: rejects overly truncated LLM output and preserves original file", async () => {
    const { p, cfg, memory } = setup();
    const original = `# 摄影\n\n${"周末喜欢带着胶片机去老街扫街，拍建筑光影和街角小猫。".repeat(25)}`;
    memory.writeTopic("摄影", original);

    expect(passesLengthGuard("topic", 500, 30)).toBe(false);
    vi.mocked(callLLM).mockResolvedValueOnce(llmResponse({ content: "# 摄影\n\n- 喜欢拍照。" }));

    const res = await runWeeklyTidy(
      { config: cfg, paths: p, memory, emit: vi.fn(), onChange: vi.fn() },
      { trigger: "manual", now: new Date("2026-12-05T14:00:00+08:00").getTime() },
    );
    expect(res.tidiedTopics).toBe(0);
    expect(readText(memory.topicFile("摄影"), "").trim()).toBe(original.trim());
  });

  it("merges synonymous topics safely, creates backups, and archives source to topics/archived", async () => {
    const { p, cfg, memory } = setup();
    memory.writeTopic("舞萌", "# 舞萌\n\n- 周末常去机厅打舞萌。\n- 最近在练 13+ 谱面。");
    memory.writeTopic("音游与舞萌", "# 音游与舞萌\n\n- 喜欢音游，尤其是舞萌和 Phigros。");

    vi.mocked(callLLM)
      .mockResolvedValueOnce(llmResponse({ merges: [{ target: "音游与舞萌", sources: ["舞萌"] }] }))
      .mockResolvedValueOnce(
        llmResponse({
          content:
            "# 音游与舞萌\n\n## 偏好与近况\n- 喜欢音游，尤其是舞萌和 Phigros，周末常去机厅打舞萌。\n- 最近在集中练习 13+ 难度的谱面，手感比之前稳了不少。",
        }),
      );

    const res = await runWeeklyTidy(
      { config: cfg, paths: p, memory, emit: vi.fn(), onChange: vi.fn() },
      { trigger: "manual", now: new Date("2026-12-05T14:00:00+08:00").getTime() },
    );

    expect(res.ok).toBe(true);
    expect(res.mergedCount).toBe(1);
    expect(memory.topicTitles()).toEqual(["音游与舞萌"]);
    expect(fs.existsSync(memory.topicFile("舞萌"))).toBe(false);

    const archived = listFiles(path.join(p.topics, "archived"), ".md");
    expect(archived).toHaveLength(1);
    expect(path.basename(archived[0])).toContain("舞萌");

    const backups = listFiles(p.backups, ".md");
    expect(backups.length).toBeGreaterThanOrEqual(2);
  });

  it("gates auto weekly tidy by weekend/overdue interval, peak, budget, and sleep phase", () => {
    const { p, cfg, memory } = setup();
    memory.writeTopic("测试话题", `# 测试话题\n\n${"超长记录内容".repeat(120)}`);

    const state = loadWeeklyTidyState(p);
    state.lastAutoDay = "2026-12-01";
    saveWeeklyTidyState(p, state);

    const okPolicy = { allowConsolidation: true, isPeak: false, budgetState: "ok" };

    // 2026-12-04 是周五（工作日），距 12-01 仅 3 天 (< 9 天) -> false
    expect(
      shouldRunAutoWeeklyTidy({
        config: cfg,
        paths: p,
        memory,
        schedule: { day: "2026-12-04", phase: "awake" },
        policy: okPolicy,
        agentBusy: false,
      }),
    ).toBe(false);

    // 2026-12-07 是周一（工作日），距 12-01 刚好 6 天 (周末已过但 < 9 天) -> false；改为周六 2026-12-07? 查：2026-12-05 是周六，距 11-28 是 7 天 (>= 6)
    state.lastAutoDay = "2026-11-28";
    saveWeeklyTidyState(p, state);
    expect(
      shouldRunAutoWeeklyTidy({
        config: cfg,
        paths: p,
        memory,
        schedule: { day: "2026-12-05", phase: "awake" }, // 周六
        policy: okPolicy,
        agentBusy: false,
      }),
    ).toBe(true);

    // 错过周末，距 11-28 已 10 天 (>= 9) 的周二工作日 -> true
    expect(
      shouldRunAutoWeeklyTidy({
        config: cfg,
        paths: p,
        memory,
        schedule: { day: "2026-12-08", phase: "awake" },
        policy: okPolicy,
        agentBusy: false,
      }),
    ).toBe(true);

    // 峰时 / 预算紧张 / 睡着 -> false
    expect(
      shouldRunAutoWeeklyTidy({
        config: cfg,
        paths: p,
        memory,
        schedule: { day: "2026-12-05", phase: "awake" },
        policy: { allowConsolidation: true, isPeak: true, budgetState: "ok" },
        agentBusy: false,
      }),
    ).toBe(false);
    expect(
      shouldRunAutoWeeklyTidy({
        config: cfg,
        paths: p,
        memory,
        schedule: { day: "2026-12-05", phase: "awake" },
        policy: { allowConsolidation: true, isPeak: false, budgetState: "tight" },
        agentBusy: false,
      }),
    ).toBe(false);
    expect(
      shouldRunAutoWeeklyTidy({
        config: cfg,
        paths: p,
        memory,
        schedule: { day: "2026-12-05", phase: "asleep" },
        policy: okPolicy,
        agentBusy: false,
      }),
    ).toBe(false);
  });
});
