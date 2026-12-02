import { useEffect, useRef, useState } from "react";
import {
  Archive,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  Cpu,
  Database,
  FileText,
  LoaderCircle,
  RefreshCw,
  Server,
  Terminal,
  Wand2,
} from "lucide-react";
import { invoke } from "@tauri-apps/api/core";
import { api, isTauri } from "../api";
import type { DebugPayload } from "../types";
import { Badge, Card, Loading, SectionTitle } from "./ui";

type DebugTab = "system" | "now" | "raw" | "tools" | "history";
type RawStateTab = "life" | "own" | "deferred";

interface PendingCatchUpView {
  plannedAt?: number;
  windowEnd?: number;
  attempts?: number;
  nextRetryAt?: number;
  lastErrorKind?: string;
  lastError?: string;
  createdAt?: number;
}

const debugTabs: { key: DebugTab; label: string }[] = [
  { key: "system", label: "系统提示词" },
  { key: "now", label: "此刻" },
  { key: "raw", label: "原始输出" },
  { key: "tools", label: "工具调用" },
  { key: "history", label: "历史" },
];

const rawStateTabs: { key: RawStateTab; label: string }[] = [
  { key: "life", label: "life.json" },
  { key: "own", label: "own.json" },
  { key: "deferred", label: "deferred.json" },
];

function Pre({ text }: { text: string }) {
  const [open, setOpen] = useState(false);
  const [overflowing, setOverflowing] = useState(false);
  const ref = useRef<HTMLPreElement>(null);

  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => setOverflowing(el.scrollHeight > el.clientHeight + 2);
    measure();
    const observer = new ResizeObserver(measure);
    observer.observe(el);
    return () => observer.disconnect();
  }, [text, open]);

  return (
    <div>
      <pre
        ref={ref}
        className={`rounded-xl border border-line/60 bg-[rgba(255,252,247,0.5)] p-3.5 font-mono text-[10.5px] leading-5 whitespace-pre-wrap break-words text-ink-soft ${
          open ? "" : "max-h-[430px] overflow-auto"
        }`}
      >
        {text || "（空）"}
      </pre>
      {overflowing || open ? (
        <div className="mt-2 flex items-center justify-end gap-3 text-[10px] text-ink-faint">
          <button
            type="button"
            onClick={() => void navigator.clipboard.writeText(text)}
            className="transition hover:text-coral"
          >
            复制
          </button>
          <button type="button" onClick={() => setOpen((value) => !value)} className="transition hover:text-coral">
            {open ? "收起" : `展开全文（${text.length} 字）`}
          </button>
        </div>
      ) : null}
    </div>
  );
}

export function DebugView({ showToast }: { showToast: (text: string, kind?: "info" | "error") => void }) {
  const [data, setData] = useState<DebugPayload | null>(null);
  const [tab, setTab] = useState<DebugTab>("system");
  const [rawOpen, setRawOpen] = useState(false);
  const [rawTab, setRawTab] = useState<RawStateTab>("life");
  const [refreshing, setRefreshing] = useState(false);
  const [consolidating, setConsolidating] = useState(false);

  async function load(show = false) {
    setRefreshing(true);
    try {
      setData(await api.debug());
      if (show) showToast("已经刷新。");
    } catch (error) {
      showToast(error instanceof Error ? error.message : "读取调试信息失败。", "error");
    } finally {
      setRefreshing(false);
    }
  }

  useEffect(() => {
    void load();
  }, []);

  async function consolidate() {
    if (consolidating) return;
    setConsolidating(true);
    try {
      const result = await api.consolidate();
      if (result.ok) {
        showToast("记忆整理完成，旧版本已备份。");
        await load();
      } else {
        const lastConsolidate = data?.memory.lastConsolidate ?? "还没有";
        const message =
          result.code === "no-inbox"
            ? `没有新的记忆碎片（最近一次整理：${lastConsolidate}）。她平时用 remember 记下的东西才会进这个队列。`
            : result.code === "no-diary"
              ? result.detail ?? "还没有日记可整理。"
              : result.code === "model-error"
                ? `模型调用失败：${result.detail ?? "未知原因"}`
                : result.code === "parse-error"
                  ? "模型回来的东西解析不出来，旧记忆先留着。"
                  : result.code === "busy"
                    ? result.detail ?? "她正在说话，稍后再整理。"
                    : result.detail ?? "整理失败。";
        showToast(message, result.code === "no-inbox" ? "info" : "error");
        await load();
      }
    } catch (error) {
      showToast(error instanceof Error ? error.message : "整理失败。", "error");
    } finally {
      setConsolidating(false);
    }
  }

  if (!data) {
    return (
      <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
        <SectionTitle eyebrow="DEBUG" title="调试" desc="看她在想什么，也看她哪里卡住了。" />
        <Loading />
      </div>
    );
  }

  const turn = data.lastTurn;
  const catchUp =
    (data.own as { pendingCatchUp?: PendingCatchUpView | null } | undefined)?.pendingCatchUp ?? null;
  const turnText =
    tab === "system"
      ? turn?.system ?? ""
      : tab === "now"
        ? turn?.nowBlock ?? ""
        : tab === "raw"
          ? turn?.raw ?? ""
          : tab === "tools"
            ? JSON.stringify(turn?.toolCalls ?? [], null, 2)
            : JSON.stringify(turn?.history ?? [], null, 2);
  const rawJsonText =
    rawTab === "life"
      ? JSON.stringify(data.life, null, 2)
      : rawTab === "own"
        ? JSON.stringify(data.own, null, 2)
        : JSON.stringify(data.deferred, null, 2);

  return (
    <div className="mx-auto w-full max-w-6xl px-5 py-7 sm:px-8">
      <SectionTitle
        eyebrow="DEBUG"
        title="调试"
        desc="给愿意看细节的人。这里的东西不会影响她怎么说话。"
        action={
          <div className="flex items-center gap-2">
            <button type="button" onClick={() => void load(true)} className="btn-ghost">
              {refreshing ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
              刷新
            </button>
            <button
              type="button"
              onClick={() => void consolidate()}
              disabled={consolidating}
              title={data?.memory.inboxCount === 0 ? "当前没有待整理的碎片" : undefined}
              className="btn-primary"
            >
              {consolidating ? <LoaderCircle className="h-3.5 w-3.5 animate-spin" /> : <Wand2 className="h-3.5 w-3.5" />}
              整理记忆
            </button>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[9.5px] uppercase tracking-[0.16em] text-ink-faint">
              <Server className="h-3 w-3" />
              运行与服务
            </div>
            <span className="font-mono text-[10px] text-ink-faint">v{data.version}</span>
          </div>
          <div className="text-[12.5px] text-ink">
            {data.status.rhythm.label} · {data.status.busy ? "正在想" : "安静着"}
          </div>
          <div className="mt-1 text-[10px] text-ink-faint">
            {data.wake?.lastWakeAt
              ? `最近唤醒 ${new Date(data.wake.lastWakeAt).toLocaleTimeString("zh-CN", { hour: "2-digit", minute: "2-digit" })}${data.wake.recentFailures ? ` · 唤醒后失败 ${data.wake.recentFailures} 次` : ""}`
              : "最近没有检测到睡眠中断"}
          </div>
          <div className="mt-2 flex items-center justify-between gap-2 text-[10px] text-ink-faint">
            <span className="font-mono">
              {isTauri() ? "端口自动分配" : `端口 ${window.location.port || data.config.ui.port}`}
            </span>
            {isTauri() ? (
              <button
                type="button"
                onClick={() => void invoke("open_logs").catch(() => showToast("打不开日志目录。", "error"))}
                className="inline-flex items-center gap-1 text-sea-deep hover:text-coral"
              >
                <FileText className="h-3 w-3" />
                打开日志
              </button>
            ) : null}
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[9.5px] uppercase tracking-[0.16em] text-ink-faint">
              <Database className="h-3 w-3" />
              今日用量
            </div>
            <Badge tone={data.status.pricing.peakEnabled && data.status.pricing.isPeak ? "coral" : "sea"}>
              {!data.status.pricing.peakEnabled ? "峰谷关闭" : data.status.pricing.isPeak ? "高峰" : "空闲"} ·{" "}
              {data.status.pricing.budgetState}
            </Badge>
          </div>
          <div className="font-mono text-[14px] text-ink">¥{data.usage.costCny.toFixed(3)}</div>
          <div className="mt-1 text-[10px] text-ink-faint">
            {data.usage.calls} 次调用 · {data.usage.promptTokens + data.usage.completionTokens} token
          </div>
          <div className="mt-1.5 font-mono text-[10px] text-ink-faint">
            延后队列 {data.deferred.length} 项{catchUp ? " · 有待补跑窗口" : ""}
          </div>
        </Card>

        <Card className="p-4">
          <div className="mb-2 flex items-center justify-between gap-2">
            <div className="inline-flex items-center gap-1.5 text-[9.5px] uppercase tracking-[0.16em] text-ink-faint">
              <Archive className="h-3 w-3" />
              记忆整理
            </div>
            <span className="rounded-full bg-sea/10 px-1.5 py-0.5 font-mono text-[9px] text-sea-deep">
              {data.memory.inboxCount} 个碎片
            </span>
          </div>
          <div className="text-[12px] leading-5 text-ink">
            上次整理 <span className="font-mono">{data.memory.lastConsolidate ?? "还没有"}</span>
          </div>
          {data.memory.lastError ? (
            <>
              <div className="mt-1 font-mono text-[9.5px] text-ink-faint">
                {new Date(data.memory.lastError.at).toLocaleString("zh-CN")} · {data.memory.lastError.code}
              </div>
              {data.memory.lastError.detail ? (
                <div className="mt-0.5 text-[10px] leading-4 text-ink-faint">{data.memory.lastError.detail}</div>
              ) : null}
            </>
          ) : (
            <p className="mt-1 text-[10px] text-ink-faint">最近没有整理失败。</p>
          )}
        </Card>
      </div>

      <div className="mt-5 grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
        <Card className="min-w-0 p-5 sm:p-6">
          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-ink-faint">
              <Terminal className="h-3 w-3" />
              最近一轮
            </div>
            <div className="flex flex-wrap gap-1">
              {debugTabs.map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => setTab(item.key)}
                  className={`rounded-full px-2.5 py-1 text-[10px] transition ${
                    tab === item.key ? "bg-ink text-paper" : "text-ink-faint hover:bg-white/50"
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>
          </div>
          {turn ? (
            <>
              <div className="mb-2 flex flex-wrap items-center gap-2 text-[9px] text-ink-faint">
                <span>
                  {new Date(turn.at).toLocaleString("zh-CN")} ·{" "}
                  {turn.silent ? "这一轮没有开口" : `${turn.bubbles.length} 个气泡`}
                </span>
                {turn.leaks?.length ? (
                  <span className="rounded-full bg-coral/12 px-2 py-0.5 font-mono text-[9px] text-coral">
                    已拦截泄漏：{turn.leaks.join(", ")}
                  </span>
                ) : null}
              </div>
              <Pre key={tab} text={turnText} />
            </>
          ) : (
            <p className="py-12 text-center text-[11px] text-ink-faint">还没有跑过一轮。去聊一句就有了。</p>
          )}
        </Card>

        <div className="min-w-0 space-y-4">
          <Card className="p-4">
            <div className="mb-2 flex items-center justify-between gap-2">
              <div className="inline-flex items-center gap-1.5 text-[10px] uppercase tracking-[0.16em] text-ink-faint">
                <Cpu className="h-3 w-3" />
                模型与诊断
              </div>
              <span
                className={`rounded-full px-1.5 py-0.5 font-mono text-[9px] ${
                  data.provider.state === "ok" ? "bg-sea/10 text-sea-deep" : "bg-coral/10 text-coral"
                }`}
              >
                {data.provider.state}
              </span>
            </div>
            <div className="flex items-center justify-between gap-2">
              <div className="truncate font-mono text-[12px] text-ink">{data.config.model.model}</div>
              {data.config.model.apiKey ? (
                <Badge tone="sea">
                  <CheckCircle2 className="h-2.5 w-2.5" /> Key
                </Badge>
              ) : (
                <Badge tone="coral">缺少 Key</Badge>
              )}
            </div>
            <div className="mt-0.5 truncate font-mono text-[9px] text-ink-faint">{data.config.model.baseUrl}</div>
            <div className="mt-2 text-[11.5px] leading-5 text-ink">{data.provider.label}</div>
            <div className="mt-0.5 text-[10px] text-ink-faint">{data.provider.detail}</div>
            <div className="mt-1.5 font-mono text-[9.5px] text-ink-faint">
              连续失败 {data.provider.consecutiveFailures} 次
              {data.provider.openUntil
                ? ` · 熔断到 ${new Date(data.provider.openUntil).toLocaleTimeString("zh-CN")}`
                : ""}
              {data.provider.retryAt ? ` · 限流到 ${new Date(data.provider.retryAt).toLocaleTimeString("zh-CN")}` : ""}
            </div>
            <div className="mt-0.5 font-mono text-[9.5px] text-ink-faint">
              探活 {data.provider.lastProbeAt ? new Date(data.provider.lastProbeAt).toLocaleTimeString("zh-CN") : "-"} ·{" "}
              {data.provider.lastProbeAt ? (data.provider.lastProbeOk ? "可达" : "失败") : "未探测"}
            </div>
            {data.lastLlmError ? (
              <div className="mt-2.5 rounded-lg border border-coral/20 bg-coral/[0.04] px-2.5 py-2 text-[10px] leading-4">
                <div className="mb-1 flex items-center justify-between gap-2">
                  <span className="font-medium text-coral">最近一次失败</span>
                  <span className="rounded-full bg-coral/10 px-1.5 py-0.5 font-mono text-[9px] text-coral">
                    {data.lastLlmError.kind}
                  </span>
                </div>
                <div className="text-[11px] leading-4 text-ink">{data.lastLlmError.message}</div>
                <div className="mt-1 font-mono text-[9.5px] text-ink-faint">
                  {new Date(data.lastLlmError.at).toLocaleString("zh-CN")} · 第 {data.lastLlmError.attempts} 次尝试
                </div>
                <div className="mt-0.5 font-mono text-[9.5px] text-ink-faint">
                  {data.lastLlmError.code || "no-code"} · HTTP {data.lastLlmError.status || "-"}
                </div>
                <div className="mt-0.5 truncate font-mono text-[9.5px] text-ink-faint">{data.lastLlmError.model}</div>
              </div>
            ) : data.provider.lastFailure ? (
              <div className="mt-2.5 rounded-lg bg-ink/[0.03] px-2.5 py-2 font-mono text-[9.5px] leading-4 text-ink-faint">
                <span className="text-ink-soft">{data.provider.lastFailure.kind}</span> ·{" "}
                {data.provider.lastFailure.message}
                {data.provider.lastFailure.code ? ` · ${data.provider.lastFailure.code}` : ""}
                {data.provider.lastFailure.status ? ` · HTTP ${data.provider.lastFailure.status}` : ""}
              </div>
            ) : null}
          </Card>

          {catchUp ? (
            <Card className="p-4">
              <div className="mb-2 flex items-center justify-between gap-2">
                <div className="text-[10px] uppercase tracking-[0.16em] text-ink-faint">待补跑</div>
                <span className="rounded-full bg-sea/10 px-1.5 py-0.5 font-mono text-[9px] text-sea-deep">
                  {catchUp.attempts ?? 0} 次
                </span>
              </div>
              <div className="text-[11.5px] leading-5 text-ink">
                {catchUp.plannedAt ? new Date(catchUp.plannedAt).toLocaleString("zh-CN") : "时间未知"}
              </div>
              <div className="mt-1.5 font-mono text-[9.5px] text-ink-faint">
                下次重试 {catchUp.nextRetryAt ? new Date(catchUp.nextRetryAt).toLocaleTimeString("zh-CN") : "-"}
              </div>
              <div className="mt-0.5 font-mono text-[9.5px] text-ink-faint">
                {catchUp.lastErrorKind || "unknown"} · {catchUp.lastError || "没有记录"}
              </div>
            </Card>
          ) : null}
        </div>
      </div>

      <div className="mt-5">
        <Card className="p-4">
          <button
            type="button"
            onClick={() => setRawOpen((value) => !value)}
            className="flex w-full items-center justify-between gap-3 text-left"
          >
            <div className="flex items-center gap-2">
              {rawOpen ? (
                <ChevronDown className="h-3.5 w-3.5 text-ink-soft" />
              ) : (
                <ChevronRight className="h-3.5 w-3.5 text-ink-soft" />
              )}
              <span className="text-[10.5px] uppercase tracking-[0.16em] text-ink-faint">底层状态（JSON）</span>
              <span className="text-[10.5px] text-ink-faint">life.json · own.json · deferred.json</span>
            </div>
            <span className="text-[10.5px] text-ink-faint">{rawOpen ? "收起" : "展开"}</span>
          </button>

          {rawOpen ? (
            <div className="mt-3 border-t border-line/50 pt-3">
              <div className="mb-3 flex flex-wrap gap-1">
                {rawStateTabs.map((item) => (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => setRawTab(item.key)}
                    className={`rounded-full px-2.5 py-1 text-[10px] transition ${
                      rawTab === item.key ? "bg-ink text-paper" : "text-ink-faint hover:bg-white/50"
                    }`}
                  >
                    {item.label}
                  </button>
                ))}
              </div>
              <Pre key={rawTab} text={rawJsonText} />
            </div>
          ) : null}
        </Card>
      </div>
    </div>
  );
}
