import { useEffect, useRef, useState } from "react";
import { Coffee, Eye, Sparkles, Timer, Volume2 } from "lucide-react";
import type {
  ActiveCoexistSession,
  CoexistMode,
  CoexistSessionRecord,
  RoomCoexistGesture,
} from "../../types";
import { Card } from "../ui";

function formatDuration(sec: number): string {
  const safe = Math.max(0, Math.floor(sec));
  const h = Math.floor(safe / 3600);
  const m = Math.floor((safe % 3600) / 60);
  const s = safe % 60;
  if (h > 0) {
    return `${String(h).padStart(2, "0")}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
  }
  return `${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`;
}

export function CoexistBar({
  activeSession,
  recentSessions,
  stats,
  busy,
  onStart,
  onStop,
  onGesture,
}: {
  activeSession: ActiveCoexistSession | null;
  recentSessions: CoexistSessionRecord[];
  stats: { todayMinutes: number; totalMinutes: number; totalSessions: number };
  busy: boolean;
  onStart: (mode: CoexistMode) => Promise<void>;
  onStop: (completed: boolean) => Promise<void>;
  onGesture: (kind: RoomCoexistGesture) => Promise<void>;
}) {
  const [now, setNow] = useState(() => Date.now());
  const autoStoppedId = useRef<string | null>(null);

  useEffect(() => {
    if (!activeSession) {
      autoStoppedId.current = null;
      return;
    }
    setNow(Date.now());
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [activeSession?.id]);

  useEffect(() => {
    if (!activeSession || activeSession.mode === "endless" || activeSession.targetEndAt === null) return;
    if (now >= activeSession.targetEndAt && autoStoppedId.current !== activeSession.id) {
      autoStoppedId.current = activeSession.id;
      void onStop(true);
    }
  }, [activeSession, now, onStop]);

  const displayClock = activeSession
    ? activeSession.targetEndAt !== null
      ? formatDuration(Math.ceil((activeSession.targetEndAt - now) / 1000))
      : formatDuration(Math.floor((now - activeSession.startedAt) / 1000))
    : "00:00";

  return (
    <div className="space-y-4">
      <Card className="p-5">
        <div className="flex flex-wrap items-center justify-between gap-4">
          <div className="space-y-1">
            <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-ink-faint">
              <Timer className="h-3.5 w-3.5 text-sea" />
              <span>安静共处</span>
            </div>
            <div className="text-[14px] font-medium text-ink">
              {activeSession ? "她正安静坐在书桌另一角陪着你" : "在书桌旁坐一会儿"}
            </div>
            <div className="text-[11.5px] text-ink-soft">
              今日共处 {stats.todayMinutes} 分钟 · 累计 {stats.totalSessions} 次（{stats.totalMinutes} 分钟）
            </div>
          </div>

          {activeSession ? (
            <div className="flex flex-wrap items-center gap-2.5">
              <div className="rounded-xl border border-sea/25 bg-sea/10 px-3.5 py-2 text-[18px] font-medium text-sea-deep tabular">
                {displayClock}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onGesture("water")}
                className="btn-ghost text-[12px]"
              >
                <Coffee className="h-3.5 w-3.5" />
                递杯温水
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onGesture("stretch")}
                className="btn-ghost text-[12px]"
              >
                <Sparkles className="h-3.5 w-3.5" />
                伸个懒腰
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onGesture("glimpse")}
                className="btn-ghost text-[12px]"
              >
                <Eye className="h-3.5 w-3.5" />
                看一眼她
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStop(false)}
                className="btn-primary text-[12px]"
              >
                结束
              </button>
            </div>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStart("25m")}
                className="btn-primary text-[12.5px]"
              >
                25 分钟
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStart("45m")}
                className="btn-ghost text-[12.5px]"
              >
                45 分钟
              </button>
              <button
                type="button"
                disabled={busy}
                onClick={() => void onStart("endless")}
                className="btn-ghost text-[12.5px]"
              >
                不限时
              </button>
            </div>
          )}
        </div>
      </Card>

      <Card className="p-5">
        <div className="mb-3 flex items-center justify-between">
          <div className="flex items-center gap-2 text-[11px] uppercase tracking-[0.16em] text-ink-faint">
            <Volume2 className="h-3.5 w-3.5 text-gold" />
            <span>最近共处</span>
          </div>
          <span className="text-[11px] text-ink-faint">满 1 分钟才记入房间小记</span>
        </div>
        {recentSessions.length === 0 ? (
          <p className="text-[12px] text-ink-faint">
            还没有留下陪坐记录。选一段安静的时间，在房间里各自待一会儿吧。
          </p>
        ) : (
          <ul className="space-y-2">
            {recentSessions.map((item) => (
              <li
                key={item.id}
                className="flex flex-wrap items-center justify-between gap-2 rounded-xl border border-line/60 bg-paper-light/60 px-3.5 py-2.5 text-[12.5px]"
              >
                <span className="text-ink">{item.note}</span>
                <span className="text-[11px] text-ink-faint tabular">
                  {item.dayKey} · {Math.max(1, Math.round(item.durationSec / 60))} 分钟
                </span>
              </li>
            ))}
          </ul>
        )}
      </Card>
    </div>
  );
}
