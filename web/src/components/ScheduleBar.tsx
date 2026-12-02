import { useRef, useState } from "react";
import { Minus, Moon, Plus, Sun } from "lucide-react";
import { clockToMin, minToClock } from "../api";

export interface ScheduleBarProps {
  wakeMin: number;
  sleepMin: number;
  onChange: (next: { wakeMin: number; sleepMin: number }) => void;
}

const DAY_MINUTES = 1440;
const SNAP_MIN = 15;
const MIN_AWAKE = 360; // 6 小时（与 src/schedule.ts 保持一致）
const MAX_AWAKE = 1200; // 20 小时

const PRESETS: { label: string; wakeMin: number; sleepMin: number }[] = [
  { label: "早睡早起", wakeMin: 7 * 60 + 30, sleepMin: 23 * 60 },
  { label: "日常作息", wakeMin: 8 * 60, sleepMin: 30 },
  { label: "稍晚一点", wakeMin: 9 * 60 + 30, sleepMin: 90 },
  { label: "夜猫子", wakeMin: 11 * 60, sleepMin: 3 * 60 },
];

function normMin(m: number): number {
  return ((Math.round(m) % DAY_MINUTES) + DAY_MINUTES) % DAY_MINUTES;
}

function awakeDuration(wakeMin: number, sleepMin: number): number {
  return (normMin(sleepMin) - normMin(wakeMin) + DAY_MINUTES) % DAY_MINUTES;
}

function snapMin(m: number, step = SNAP_MIN): number {
  return normMin(Math.round(m / step) * step);
}

function circularDist(a: number, b: number): number {
  const diff = Math.abs(normMin(a) - normMin(b));
  return Math.min(diff, DAY_MINUTES - diff);
}

function clampWakeForSleep(rawWake: number, fixedSleep: number): number {
  const cand = snapMin(rawWake);
  const dur = awakeDuration(cand, fixedSleep);
  if (dur >= MIN_AWAKE && dur <= MAX_AWAKE) return cand;
  const minBound = normMin(fixedSleep - MIN_AWAKE);
  const maxBound = normMin(fixedSleep - MAX_AWAKE);
  return circularDist(cand, minBound) <= circularDist(cand, maxBound) ? minBound : maxBound;
}

function clampSleepForWake(rawSleep: number, fixedWake: number): number {
  const cand = snapMin(rawSleep);
  const dur = awakeDuration(fixedWake, cand);
  if (dur >= MIN_AWAKE && dur <= MAX_AWAKE) return cand;
  const minBound = normMin(fixedWake + MIN_AWAKE);
  const maxBound = normMin(fixedWake + MAX_AWAKE);
  return circularDist(cand, minBound) <= circularDist(cand, maxBound) ? minBound : maxBound;
}

function formatDuration(minutes: number): string {
  if (minutes === 0) return "24 小时";
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m === 0 ? `${h} 小时` : `${h} 小时 ${m} 分`;
}

export function ScheduleBar({ wakeMin, sleepMin, onChange }: ScheduleBarProps) {
  const trackRef = useRef<HTMLDivElement>(null);
  const [dragging, setDragging] = useState<"wake" | "sleep" | null>(null);
  const [editingField, setEditingField] = useState<"wake" | "sleep" | null>(null);
  const [draftClock, setDraftClock] = useState("");

  const safeWake = normMin(wakeMin);
  const safeSleep = normMin(sleepMin);
  const awakeMin = awakeDuration(safeWake, safeSleep);
  const sleepDurMin = awakeMin === 0 ? 0 : DAY_MINUTES - awakeMin;
  const isCrossMidnight = safeSleep < safeWake;
  const isInvalid = awakeMin === 0 || awakeMin < MIN_AWAKE || awakeMin > MAX_AWAKE;

  const wakePct = (safeWake / DAY_MINUTES) * 100;
  const sleepPct = (safeSleep / DAY_MINUTES) * 100;

  const segments =
    safeWake <= safeSleep
      ? [{ left: wakePct, width: Math.max(0, sleepPct - wakePct) }]
      : [
          { left: wakePct, width: 100 - wakePct },
          { left: 0, width: sleepPct },
        ];

  function minuteFromClientX(clientX: number): number {
    const rect = trackRef.current?.getBoundingClientRect();
    if (!rect || rect.width <= 0) return 0;
    const ratio = Math.min(1, Math.max(0, (clientX - rect.left) / rect.width));
    return ratio * DAY_MINUTES;
  }

  function moveHandle(which: "wake" | "sleep", rawMin: number) {
    if (which === "wake") {
      onChange({ wakeMin: clampWakeForSleep(rawMin, safeSleep), sleepMin: safeSleep });
    } else {
      onChange({ wakeMin: safeWake, sleepMin: clampSleepForWake(rawMin, safeWake) });
    }
  }

  function stepHandle(which: "wake" | "sleep", deltaMin: number) {
    if (which === "wake") {
      moveHandle("wake", safeWake + deltaMin);
    } else {
      moveHandle("sleep", safeSleep + deltaMin);
    }
  }

  function startEdit(which: "wake" | "sleep") {
    setEditingField(which);
    setDraftClock(minToClock(which === "wake" ? safeWake : safeSleep));
  }

  function commitEdit(which: "wake" | "sleep") {
    if (draftClock) {
      const parsed = normMin(clockToMin(draftClock));
      if (which === "wake") {
        onChange({ wakeMin: parsed, sleepMin: safeSleep });
      } else {
        onChange({ wakeMin: safeWake, sleepMin: parsed });
      }
    }
    setEditingField(null);
  }

  return (
    <div className="space-y-3.5">
      {/* 1. 顶部：醒 / 睡时间数字 + 清醒时长摘要 */}
      <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-2">
        {/* 左侧：醒来 */}
        <div className="min-w-0">
          <div className="mb-1 inline-flex items-center gap-1 text-[10px] text-ink-faint">
            <Sun className="h-3 w-3 text-gold" />
            <span>醒来</span>
          </div>
          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => stepHandle("wake", -SNAP_MIN)}
              className="grid h-6 w-6 place-items-center rounded-md border border-line/70 bg-paper/70 text-ink-soft transition hover:border-sea/40 hover:text-ink"
              title="提前 15 分钟"
              aria-label="醒来时间提前 15 分钟"
            >
              <Minus className="h-3 w-3" />
            </button>
            {editingField === "wake" ? (
              <input
                type="time"
                autoFocus
                value={draftClock}
                onChange={(e) => setDraftClock(e.target.value)}
                onBlur={() => commitEdit("wake")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit("wake");
                  if (e.key === "Escape") setEditingField(null);
                }}
                className="input-warm w-[92px] py-0.5 px-1.5 font-mono text-[14px]"
              />
            ) : (
              <button
                type="button"
                onClick={() => startEdit("wake")}
                title="点击输入精确时间"
                className="tabular rounded-lg px-1.5 py-0.5 font-mono text-[20px] font-medium leading-none text-ink transition hover:bg-sea/10 hover:text-sea-deep"
              >
                {minToClock(safeWake)}
              </button>
            )}
            <button
              type="button"
              onClick={() => stepHandle("wake", SNAP_MIN)}
              className="grid h-6 w-6 place-items-center rounded-md border border-line/70 bg-paper/70 text-ink-soft transition hover:border-sea/40 hover:text-ink"
              title="延后 15 分钟"
              aria-label="醒来时间延后 15 分钟"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>

        {/* 中间摘要 */}
        <div className="text-center">
          <div
            className={`inline-flex items-center rounded-full px-2.5 py-1 text-[10.5px] font-medium ${
              isInvalid
                ? "bg-[#b4553f]/12 text-[#b4553f]"
                : "bg-sea/10 text-sea-deep"
            }`}
          >
            清醒 {formatDuration(awakeMin)}
          </div>
          <div className="mt-1 text-[10px] text-ink-faint">
            {isInvalid ? "应在 6–20 小时" : `睡 ${formatDuration(sleepDurMin)}`}
          </div>
        </div>

        {/* 右侧：入睡 */}
        <div className="min-w-0 text-right">
          <div className="mb-1 inline-flex items-center justify-end gap-1 text-[10px] text-ink-faint">
            {isCrossMidnight ? (
              <span className="rounded bg-ink/[0.06] px-1 py-0.2 text-[9px] text-ink-soft">次日</span>
            ) : null}
            <span>入睡</span>
            <Moon className="h-3 w-3 text-sea" />
          </div>
          <div className="flex items-center justify-end gap-1">
            <button
              type="button"
              onClick={() => stepHandle("sleep", -SNAP_MIN)}
              className="grid h-6 w-6 place-items-center rounded-md border border-line/70 bg-paper/70 text-ink-soft transition hover:border-sea/40 hover:text-ink"
              title="提前 15 分钟"
              aria-label="入睡时间提前 15 分钟"
            >
              <Minus className="h-3 w-3" />
            </button>
            {editingField === "sleep" ? (
              <input
                type="time"
                autoFocus
                value={draftClock}
                onChange={(e) => setDraftClock(e.target.value)}
                onBlur={() => commitEdit("sleep")}
                onKeyDown={(e) => {
                  if (e.key === "Enter") commitEdit("sleep");
                  if (e.key === "Escape") setEditingField(null);
                }}
                className="input-warm w-[92px] py-0.5 px-1.5 font-mono text-[14px]"
              />
            ) : (
              <button
                type="button"
                onClick={() => startEdit("sleep")}
                title="点击输入精确时间"
                className="tabular rounded-lg px-1.5 py-0.5 font-mono text-[20px] font-medium leading-none text-ink transition hover:bg-sea/10 hover:text-sea-deep"
              >
                {minToClock(safeSleep)}
              </button>
            )}
            <button
              type="button"
              onClick={() => stepHandle("sleep", SNAP_MIN)}
              className="grid h-6 w-6 place-items-center rounded-md border border-line/70 bg-paper/70 text-ink-soft transition hover:border-sea/40 hover:text-ink"
              title="延后 15 分钟"
              aria-label="入睡时间延后 15 分钟"
            >
              <Plus className="h-3 w-3" />
            </button>
          </div>
        </div>
      </div>

      {/* 2. 中部：24 小时横向昼夜轨道 */}
      <div>
        <div
          ref={trackRef}
          onPointerDown={(e) => {
            if (e.target !== e.currentTarget && !(e.target as HTMLElement).dataset.trackBg) return;
            const clicked = minuteFromClientX(e.clientX);
            const target =
              circularDist(clicked, safeWake) <= circularDist(clicked, safeSleep) ? "wake" : "sleep";
            moveHandle(target, clicked);
          }}
          className="relative flex h-9 cursor-pointer touch-none items-center select-none"
        >
          {/* 睡眠底轨 */}
          <div
            data-track-bg="1"
            className="relative h-2.5 w-full overflow-hidden rounded-full bg-ink/10"
          >
            {/* 清醒高亮段（支持跨午夜两段） */}
            {segments.map((seg, idx) => (
              <div
                key={idx}
                data-track-bg="1"
                style={{ left: `${seg.left}%`, width: `${seg.width}%` }}
                className="absolute inset-y-0 bg-gradient-to-r from-gold/55 via-sea/50 to-coral/40"
              />
            ))}
          </div>

          {/* 太阳把手（醒来） */}
          <button
            type="button"
            role="slider"
            tabIndex={0}
            aria-label="醒来时间"
            aria-valuemin={0}
            aria-valuemax={1425}
            aria-valuenow={safeWake}
            aria-valuetext={minToClock(safeWake)}
            style={{ left: `${wakePct}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging("wake");
            }}
            onPointerMove={(e) => {
              if (dragging !== "wake") return;
              moveHandle("wake", minuteFromClientX(e.clientX));
            }}
            onPointerUp={(e) => {
              if (dragging === "wake") {
                e.currentTarget.releasePointerCapture(e.pointerId);
                setDragging(null);
              }
            }}
            onPointerCancel={() => setDragging(null)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                stepHandle("wake", -SNAP_MIN);
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                stepHandle("wake", SNAP_MIN);
              }
            }}
            className={`absolute top-1/2 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-gold bg-paper-light shadow-sm transition-transform focus:outline-none focus:ring-2 focus:ring-gold/40 ${
              dragging === "wake" ? "z-20 scale-115 cursor-grabbing" : "z-10 cursor-grab hover:scale-110"
            }`}
          >
            <Sun className="h-3.5 w-3.5 text-gold" />
          </button>

          {/* 月亮把手（入睡） */}
          <button
            type="button"
            role="slider"
            tabIndex={0}
            aria-label="入睡时间"
            aria-valuemin={0}
            aria-valuemax={1425}
            aria-valuenow={safeSleep}
            aria-valuetext={minToClock(safeSleep)}
            style={{ left: `${sleepPct}%` }}
            onPointerDown={(e) => {
              e.stopPropagation();
              e.currentTarget.setPointerCapture(e.pointerId);
              setDragging("sleep");
            }}
            onPointerMove={(e) => {
              if (dragging !== "sleep") return;
              moveHandle("sleep", minuteFromClientX(e.clientX));
            }}
            onPointerUp={(e) => {
              if (dragging === "sleep") {
                e.currentTarget.releasePointerCapture(e.pointerId);
                setDragging(null);
              }
            }}
            onPointerCancel={() => setDragging(null)}
            onKeyDown={(e) => {
              if (e.key === "ArrowLeft") {
                e.preventDefault();
                stepHandle("sleep", -SNAP_MIN);
              } else if (e.key === "ArrowRight") {
                e.preventDefault();
                stepHandle("sleep", SNAP_MIN);
              }
            }}
            className={`absolute top-1/2 grid h-6 w-6 -translate-x-1/2 -translate-y-1/2 place-items-center rounded-full border-2 border-sea bg-paper-light shadow-sm transition-transform focus:outline-none focus:ring-2 focus:ring-sea/40 ${
              dragging === "sleep" ? "z-20 scale-115 cursor-grabbing" : "z-10 cursor-grab hover:scale-110"
            }`}
          >
            <Moon className="h-3.5 w-3.5 text-sea" />
          </button>
        </div>

        {/* 刻度行 */}
        <div className="flex justify-between font-mono text-[9.5px] text-ink-faint">
          <span>00:00</span>
          <span>06:00</span>
          <span>12:00</span>
          <span>18:00</span>
          <span>24:00</span>
        </div>
      </div>

      {/* 3. 底部：一键预设胶囊 */}
      <div className="flex flex-wrap items-center gap-1.5">
        {PRESETS.map((preset) => {
          const active = safeWake === preset.wakeMin && safeSleep === preset.sleepMin;
          return (
            <button
              key={preset.label}
              type="button"
              onClick={() => onChange({ wakeMin: preset.wakeMin, sleepMin: preset.sleepMin })}
              className={`rounded-full border px-2.5 py-1 text-[11px] transition ${
                active
                  ? "border-sea/50 bg-sea/15 font-medium text-sea-deep"
                  : "border-line/70 bg-paper/60 text-ink-soft hover:border-sea/35 hover:text-ink"
              }`}
            >
              {preset.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
