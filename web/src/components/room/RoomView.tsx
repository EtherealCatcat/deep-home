import { useCallback, useEffect, useRef, useState } from "react";
import {
  CloudRain,
  Disc3,
  Gift,
  LampDesk,
  Sparkles,
  StickyNote,
  Sun,
  Volume2,
  VolumeX,
  Waves,
  Wind,
} from "lucide-react";
import { api, relativeTime } from "../../api";
import type {
  CoexistMode,
  DeskCatalogItem,
  RoomCoexistGesture,
  RoomSnapshot,
  RoomWeather,
  Status,
} from "../../types";
import { Badge, SectionTitle } from "../ui";
import { AmbientAudioEngine, loadAudioPrefs, saveAudioPrefs } from "./AmbientAudio";
import { CoexistBar } from "./CoexistBar";
import { DeskDrawer } from "./DeskDrawer";
import { RoomScene, type RoomFeedbackBubble } from "./RoomScene";
import { ShelfDrawer } from "./ShelfDrawer";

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
  onRoomSeen,
}: {
  status: Status | null;
  roomTick: number;
  showToast: (text: string, kind?: "info" | "error") => void;
  onRoomSeen?: () => void;
}) {
  const [snapshot, setSnapshot] = useState<RoomSnapshot | null>(null);
  const [catalog, setCatalog] = useState<DeskCatalogItem[]>([]);
  const [deskOpen, setDeskOpen] = useState(false);
  const [shelfOpen, setShelfOpen] = useState(false);
  const [shelfTab, setShelfTab] = useState<"shelf" | "pinboard">("shelf");
  const [busy, setBusy] = useState(false);
  const [feedback, setFeedback] = useState<RoomFeedbackBubble | null>(null);
  const [audioPrefs, setAudioPrefs] = useState(loadAudioPrefs);

  const audioRef = useRef<AmbientAudioEngine | null>(null);
  const feedbackTimer = useRef<number | null>(null);

  const pushFeedback = useCallback((next: Omit<RoomFeedbackBubble, "id">) => {
    if (feedbackTimer.current) window.clearTimeout(feedbackTimer.current);
    setFeedback({ id: Date.now(), ...next });
    feedbackTimer.current = window.setTimeout(() => setFeedback(null), 4200);
  }, []);

  const refreshRoom = useCallback(async () => {
    try {
      const next = await api.room();
      setSnapshot(next);
    } catch (error) {
      showToast(error instanceof Error ? error.message : "房间状态加载失败。", "error");
    }
  }, [showToast]);

  useEffect(() => {
    void api
      .roomCatalog()
      .then((res) => setCatalog(res.catalog))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    void refreshRoom();
  }, [refreshRoom, roomTick, status?.rhythm.phase]);

  // 页面可见且有未读回条或新纪念物时，延迟 600ms 自动标记已读并清除侧栏角标
  useEffect(() => {
    if (!snapshot) return;
    const hasUnreadDesk = snapshot.unreadDeskReplies > 0;
    const hasUnreadShelf = snapshot.unreadKeepsakes > 0;
    if (!hasUnreadDesk && !hasUnreadShelf) return;

    const markSeen = () => {
      if (document.visibilityState !== "visible") return;
      const tasks: Promise<unknown>[] = [];
      if (hasUnreadDesk) tasks.push(api.roomDeskSeen());
      if (hasUnreadShelf) tasks.push(api.roomShelfSeen());
      void Promise.all(tasks)
        .then(() => {
          setSnapshot((prev) =>
            prev
              ? {
                  ...prev,
                  unreadDeskReplies: 0,
                  unreadKeepsakes: 0,
                  desk: {
                    ...prev.desk,
                    replies: prev.desk.replies.map((r) => ({ ...r, seen: true })),
                    notes: prev.desk.notes.map((n) => ({ ...n, seenByOwner: true })),
                  },
                  shelf: {
                    ...prev.shelf,
                    keepsakes: prev.shelf.keepsakes.map((k) => ({ ...k, seen: true })),
                  },
                }
              : prev,
          );
          onRoomSeen?.();
        })
        .catch(() => undefined);
    };

    const timer = window.setTimeout(markSeen, 600);
    const onVisible = () => {
      if (document.visibilityState === "visible") markSeen();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [snapshot?.unreadDeskReplies, snapshot?.unreadKeepsakes, onRoomSeen]);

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
        | "shelf"
        | "corkboard"
        | "desk",
      weather?: RoomWeather,
    ) => {
      if (action === "shelf") {
        setShelfTab("shelf");
        setShelfOpen((v) => (shelfTab === "shelf" ? !v : true));
        setDeskOpen(false);
        return;
      }
      if (action === "corkboard") {
        setShelfTab("pinboard");
        setShelfOpen((v) => (shelfTab === "pinboard" ? !v : true));
        setDeskOpen(false);
        return;
      }
      if (action === "desk") {
        setDeskOpen((v) => !v);
        setShelfOpen(false);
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

  const handlePlaceItem = useCallback(
    async (catalogId: string) => {
      setBusy(true);
      try {
        const res = await api.roomPlaceItem(catalogId);
        setSnapshot(res.snapshot);
        pushFeedback(res.feedback);
      } catch (error) {
        showToast(error instanceof Error ? error.message : "放东西没成功。", "error");
      } finally {
        setBusy(false);
      }
    },
    [pushFeedback, showToast],
  );

  const handlePlaceNote = useCallback(
    async (text: string): Promise<boolean> => {
      setBusy(true);
      try {
        const res = await api.roomPlaceNote(text);
        setSnapshot(res.snapshot);
        pushFeedback(res.feedback);
        return true;
      } catch (error) {
        showToast(error instanceof Error ? error.message : "贴便利贴失败。", "error");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [pushFeedback, showToast],
  );

  const handleDeleteNote = useCallback(
    async (id: string) => {
      setBusy(true);
      try {
        const res = await api.roomDeleteNote(id);
        setSnapshot(res.snapshot);
        pushFeedback({ text: "已经把那张便签从书桌角收起来了" });
      } catch (error) {
        showToast(error instanceof Error ? error.message : "移除便利贴失败。", "error");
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

  const handleAddPin = useCallback(
    async (payload: { kind: "quote" | "photo"; text?: string; source?: string; dataUrl?: string }): Promise<boolean> => {
      setBusy(true);
      try {
        const res = await api.roomAddPin(payload);
        setSnapshot((prev) => (prev ? { ...prev, shelf: res.shelf } : prev));
        pushFeedback({
          text: payload.kind === "photo" ? "把照片钉在了软木板上" : "把这句话钉在了软木板上",
        });
        return true;
      } catch (error) {
        showToast(error instanceof Error ? error.message : "没能钉到软木板上。", "error");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [pushFeedback, showToast],
  );

  const handleUpdatePin = useCallback(
    async (id: string, payload: { text?: string; source?: string }): Promise<boolean> => {
      setBusy(true);
      try {
        const res = await api.roomUpdatePin(id, payload);
        setSnapshot((prev) => (prev ? { ...prev, shelf: res.shelf } : prev));
        return true;
      } catch (error) {
        showToast(error instanceof Error ? error.message : "修改剪报失败。", "error");
        return false;
      } finally {
        setBusy(false);
      }
    },
    [showToast],
  );

  const handleDeletePin = useCallback(
    async (id: string) => {
      setBusy(true);
      try {
        const res = await api.roomDeletePin(id);
        setSnapshot((prev) => (prev ? { ...prev, shelf: res.shelf } : prev));
        pushFeedback({ text: "已经从软木板上取下来了" });
      } catch (error) {
        showToast(error instanceof Error ? error.message : "取下剪报失败。", "error");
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

  const { env, live, desk, unreadDeskReplies, shelf, unreadKeepsakes, recentSessions, stats } = snapshot;
  const herName = status?.name || "她";
  const ownerName = status?.ownerTitle || "你";
  const latestReply = desk.replies[0];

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

      {/* 环境、书桌抽屉入口与氛围音控制栏 */}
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
            onClick={() => {
              setDeskOpen((v) => !v);
              setShelfOpen(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] transition ${
              deskOpen || unreadDeskReplies > 0
                ? "border-coral/40 bg-coral/10 font-medium text-coral-deep"
                : "border-line/70 text-ink-soft hover:text-ink"
            }`}
          >
            <Gift className="h-3.5 w-3.5" />
            <span>留点东西 / 贴便签</span>
            {unreadDeskReplies > 0 ? (
              <span className="h-2 w-2 rounded-full bg-coral soft-pulse" />
            ) : null}
          </button>

          <button
            type="button"
            disabled={busy}
            onClick={() => {
              setShelfOpen((v) => !v);
              setDeskOpen(false);
            }}
            className={`inline-flex items-center gap-1.5 rounded-xl border px-2.5 py-1.5 text-[12px] transition ${
              shelfOpen || unreadKeepsakes > 0
                ? "border-gold/45 bg-gold/12 font-medium text-[#876529]"
                : "border-line/70 text-ink-soft hover:text-ink"
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            <span>陈列架 & 软木板</span>
            {unreadKeepsakes > 0 ? (
              <span className="h-2 w-2 rounded-full bg-gold soft-pulse" />
            ) : null}
          </button>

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

      {/* 最新手写回条摘要条（抽屉未展开且已有回条时显示） */}
      {!deskOpen && latestReply ? (
        <button
          type="button"
          onClick={() => setDeskOpen(true)}
          className="flex w-full items-start justify-between gap-3 rounded-2xl border border-coral/30 bg-[#fffaf2]/90 px-4 py-3 text-left shadow-sm transition hover:border-coral/50"
        >
          <div className="min-w-0 space-y-0.5">
            <div className="flex items-center gap-1.5 text-[11px] font-medium text-coral-deep">
              <StickyNote className="h-3.5 w-3.5" />
              <span>{herName}压在书桌角的回条</span>
              {unreadDeskReplies > 0 ? (
                <span className="rounded-full bg-coral/15 px-1.5 py-0.2 text-[10px]">新</span>
              ) : null}
            </div>
            <p className="serif line-clamp-2 text-[13.5px] leading-6 text-ink">{latestReply.replyText}</p>
          </div>
          <span className="shrink-0 text-[11px] text-ink-faint tabular">
            {relativeTime(latestReply.createdAt)} · 展开书桌
          </span>
        </button>
      ) : null}

      {/* 书桌交互抽屉（留物 / 贴便签 / 看回条） */}
      <DeskDrawer
        open={deskOpen}
        desk={desk}
        catalog={catalog}
        live={live}
        routineAction={status?.routine?.current?.action}
        busy={busy}
        ownerName={ownerName}
        herName={herName}
        onClose={() => setDeskOpen(false)}
        onPlaceItem={handlePlaceItem}
        onPlaceNote={handlePlaceNote}
        onDeleteNote={handleDeleteNote}
      />

      {/* 时间陈列架 & 墙面软木板抽屉 */}
      <ShelfDrawer
        open={shelfOpen}
        tab={shelfTab}
        shelf={shelf}
        busy={busy}
        herName={herName}
        onTabChange={setShelfTab}
        onClose={() => setShelfOpen(false)}
        onAddPin={handleAddPin}
        onUpdatePin={handleUpdatePin}
        onDeletePin={handleDeletePin}
      />

      {/* 五层微缩房间舞台 */}
      <RoomScene
        env={env}
        live={live}
        desk={desk}
        unreadDeskReplies={unreadDeskReplies}
        shelf={shelf}
        unreadKeepsakes={unreadKeepsakes}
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
