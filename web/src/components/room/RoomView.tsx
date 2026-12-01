import { useCallback, useEffect, useRef, useState } from "react";
import { CloudRain, Disc3, LampDesk, Sun, Volume2, VolumeX, Waves, Wind } from "lucide-react";
import { api } from "../../api";
import type {
  CoexistMode,
  RoomCoexistGesture,
  RoomSnapshot,
  RoomWeather,
  Status,
} from "../../types";
import { Badge, SectionTitle } from "../ui";
import { AmbientAudioEngine, loadAudioPrefs, saveAudioPrefs } from "./AmbientAudio";
import { CoexistBar } from "./CoexistBar";
import { RoomScene, type RoomFeedbackBubble } from "./RoomScene";

const WEATHER_OPTIONS: { value: RoomWeather; label: string; icon: typeof Sun }[] = [
  { value: "clear", label: "晴朗", icon: Sun },
  { value: "breeze", label: "微风", icon: Wind },
  { value: "rain", label: "雨天", icon: CloudRain },
  { value: "sea", label: "远海", icon: Waves },
];

export function RoomView({
  status,
  roomTick,
  showToast,
}: {
  status: Status | null;
  roomTick: number;
  showToast: (text: string, kind?: "info" | "error") => void;
}) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<RoomFeedbackBubble | null>(null);
  const [audioPrefs, setAudioPrefs] = useState(loadAudioPrefs);

  const audioRef = useRef<AmbientAudioEngine | null>(null);
  const feedbackTimer = useRef<number | null>(null);

  const pushFeedback = useCallback(
    (next: Omit<RoomFeedbackBubble, "id">) => {
      if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current);
      setFeedback({ id: Date.now(), ...next });
      feedbackTimer.current = window.setTimeout(() => setFeedback(null), 4200);
    },
    [],
  );

  const refreshRoom = useCallback(async () => {
    try {
      const next = await api.room();
      setSnapshot(next);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "房间状态加载失败。", "error");
    }
  }, [showToast]);

  useEffect(() => {
    void refreshRoom();
  }, [refreshRoom, roomTick, status?.rhythm.phase]);

  useEffect(() => {
    const engine = new AmbientAudioEngine();
    audioRef.current = engine;
    return () => {
      if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current);
      engine.dispose();
      audioRef.current = null;
    };
  }, []);

  useEffect(() => {
    if (!snapshot || !audioRef.current) return;
    audioRef.current.sync({
      enabled: audioPrefs.enabled,
      weather: snapshot.env.weather,
      windowOpen: snapshot.env.windowOpen,
      recordPlaying: snapshot.env.recordPlaying,
      volume: audioPrefs.volume,
    });
  }, [
    audioPrefs.enabled,
    audioPrefs.volume,
    snapshot?.env.weather,
    snapshot?.env.windowOpen,
    snapshot?.env.recordPlaying,
  ]);

  const updateAudioPrefs = useCallback((patch: Partial<{ enabled: boolean; volume: number }>) => {
    setAudioPrefs((prev) => {
      const next = { ...prev, ...patch };
      saveAudioPrefs(next);
      return next;
    });
  }, []);

  const handleInteract = useCallback(
    async (
      action:
        | "toggle_lamp"
        | "toggle_window"
        | "set_weather"
        | "toggle_record"
        | "feed_fish"
        | "poke"
        | "shelf",
      weather?: RoomWeather,
    ) => {
      if (action === "shelf") {
        pushFeedback({ text: "置物架还空着，以后会放她捡来的纪念品" });
        return;
      }
      setBusy(true);
      try {
        const res = await api.roomInteract({ action, weather });
        setSnapshot(res.snapshot);
        pushFeedback(res.feedback);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "房间互动失败。", "error");
      } finally {
        setBusy(false);
      }
    },
    [pushFeedback, showToast],
  );

  const handleCoexistStart = useCallback(
    async (mode: CoexistMode) => {
      setBusy(true);
      try {
        const next = await api.roomCoexistStart(mode);
        setSnapshot(next);
        pushFeedback({ text: "她在书桌另一角坐了下来，安安静静陪着你" });
      } catch (error) {
        showToast(error instanceof Error ? error.message : "开启陪坐失败。", "error");
      } finally {
        setBusy(false);
      }
    },
    [pushFeedback, showToast],
  );

  const handleCoexistStop = useCallback(
    async (completed: boolean) => {
      setBusy(true);
      try {
        const res = await api.roomCoexistStop(completed);
        setSnapshot(res.snapshot);
        if (completed) {
          showToast("这段安静共处的时间走完了。");
        } else if (res.record) {
          showToast("已经记下这段共处时光。");
        } else {
          pushFeedback({ text: "先各自忙别的吧，随时都能再坐一会儿" });
        }
      } catch (error) {
        showToast(error instanceof Error ? error.message : "结束陪坐失败。", "error");
      } finally {
        setBusy(false);
      }
    },
    [pushFeedback, showToast],
  );

  const handleCoexistGesture = useCallback(
    async (gesture: RoomCoexistGesture) => {
      setBusy(true);
      try {
        const res = await api.roomInteract({ action: "coexist_gesture", gesture });
        setSnapshot(res.snapshot);
        pushFeedback(res.feedback);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "小互动没成功。", "error");
      } finally {
        setBusy(false);
      }
    },
    [pushFeedback, showToast],
  );

  if (!snapshot) {
    return (
      <div className="mx-auto max-w-4xl px-6 py-8">
        <div className="paper-card p-8 text-center text-[13px] text-ink-soft">正在走进房间…</div>
      </div>
    );
  }

  const { env, live, recentSessions, stats } = snapshot;

  return (
    <div className="mx-auto max-w-4xl space-y-5 px-6 py-7">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <SectionTitle
            eyebrow="Room"
            title={status?.name ? `${status.name}的房间` : "她的房间"}
            desc={live.ambientHint}
          />
          <p className="mt-1.5 text-[13px] text-ink-soft">{live.caption}</p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <Badge tone={live.rhythmPhase === "asleep" ? "neutral" : "sea"}>
            {status?.rhythm.label ?? "醒着"}
          </Badge>
          {env.activeSession ? <Badge tone="gold">共处中</Badge> : null}
        </div>
      </div>

      {/* 环境与氛围音控制栏 */}
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-line/65 bg-paper-light/70 px-4 py-2.5">
        <div className="flex flex-wrap items-center gap-1.5">
          {WEATHER_OPTIONS.map((opt) => {
            const Icon = opt.icon;
            const active = env.weather === opt.value;
            return (
              <button
                key={opt.value}
                type="button"
                disabled={busy}
                onClick={() => void handleInteract("set_weather", opt.value)}
                className={`inline-flex items-center gap-1.5 rounded-xl px-2.5 py-1.5 text-[12px] transition ${
                  active
                    ? "bg-coral/12 font-medium text-coral-deep"
                    : "text-ink-soft hover:bg-paper-deep/60 hover:text-ink"
                }`}
              >
                <Icon className="h-3.5 w-3.5" />
                {opt.label}
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInteract("toggle_lamp")}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] transition ${
              env.lampOn
                ? "border-gold/35 bg-gold/12 text-[#876529]"
                : "border-line/70 text-ink-soft hover:text-ink"
            }`}
          >
            <LampDesk className="h-3.5 w-3.5" />
            {env.lampOn ? "开灯" : "关灯"}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => void handleInteract("toggle_record")}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] transition ${
              env.recordPlaying
                ? "border-sea/35 bg-sea/12 text-sea-deep"
                : "border-line/70 text-ink-soft hover:text-ink"
            }`}
          >
            <Disc3 className={`h-3.5 w-3.5 ${env.recordPlaying ? "animate-spin" : ""}`} />
            唱片
          </button>

          <div className="flex items-center gap-2 rounded-xl border border-line/70 bg-paper-light/80 px-2.5 py-1">
            <button
              type="button"
              onClick={() => updateAudioPrefs({ enabled: !audioPrefs.enabled })}
              className="inline-flex items-center gap-1 text-[12px] text-ink-soft hover:text-ink"
              title={audioPrefs.enabled ? "关闭离线氛围音" : "开启离线氛围音"}
            >
              {audioPrefs.enabled ? (
                <Volume2 className="h-3.5 w-3.5 text-sea" />
              ) : (
                <VolumeX className="h-3.5 w-3.5 text-ink-faint" />
              )}
              <span>{audioPrefs.enabled ? "氛围音" : "静音"}</span>
            </button>
            {audioPrefs.enabled ? (
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={audioPrefs.volume}
                onChange={(e) => updateAudioPrefs({ volume: Number(e.target.value) })}
                className="h-1 w-16 accent-sea"
                aria-label="氛围音量"
              />
            ) : null}
          </div>
        </div>
      </div>

      {/* 纸绘微缩房间 SVG */}
      <RoomScene
        env={env}
        live={live}
        feedback={feedback}
        onInteract={(action) => void handleInteract(action)}
      />

      {/* 安静共处（陪坐模式）与最近共处 */}
      <CoexistBar
        activeSession={env.activeSession}
        recentSessions={recentSessions}
        stats={stats}
        busy={busy}
        onStart={handleCoexistStart}
        onStop={handleCoexistStop}
        onGesture={handleCoexistGesture}
      />
    </div>
  );
}
