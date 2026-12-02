import { useMemo, useState } from "react";
import { ChevronDown, ChevronUp, Gift, StickyNote, Trash2, X } from "lucide-react";
import { formatTime, relativeTime } from "../../api";
import type {
  DeskCatalogItem,
  DeskPlacedItem,
  DeskReplyEntry,
  DeskStickyNote,
  RoomDeskState,
  RoomLiveView,
} from "../../types";

const MAX_DAILY_ITEMS = 2;
const MAX_DAILY_NOTES = 2;
const MAX_NOTE_CHARS = 40;

/** 纸绘风日常小物 SVG（区分 waiting 原貌与 noticed 已尝过/收好的形态） */
export function DeskItemSvg({
  catalogId,
  noticed = false,
  className = "h-7 w-7",
}: {
  catalogId: string;
  noticed?: boolean;
  className?: string;
}) {
  switch (catalogId) {
    case "orange_soda":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M13 4 H19 V8 L21 12 V26 A2 2 0 0 1 19 28 H13 A2 2 0 0 1 11 26 V12 L13 8 Z"
            fill="#fbf6ee"
            stroke="#5a493a"
            strokeWidth="1.5"
          />
          <rect
            x="12"
            y={noticed ? "21" : "13"}
            width="8"
            height={noticed ? "6" : "14"}
            rx="1"
            fill="#df8453"
            opacity="0.85"
          />
          <line x1="12.5" y1="4" x2="19.5" y2="4" stroke="#cf7257" strokeWidth="2" strokeLinecap="round" />
          {!noticed ? <circle cx="15" cy="18" r="1" fill="#fbf6ee" /> : null}
        </svg>
      );

    case "warm_tea":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          {!noticed ? (
            <path
              d="M12 9 Q10 6 13 4 M18 9 Q16 6 19 4"
              fill="none"
              stroke="#b8924b"
              strokeWidth="1.3"
              strokeLinecap="round"
            />
          ) : null}
          <path
            d="M8 13 H21 V20 A6 6 0 0 1 15 26 H14 A6 6 0 0 1 8 20 Z"
            fill="#fbf6ee"
            stroke="#5a493a"
            strokeWidth="1.5"
          />
          {!noticed ? <ellipse cx="14.5" cy="15" rx="5" ry="1.5" fill="#9c7a4c" opacity="0.65" /> : null}
          <path d="M21 15 H23.5 A2.5 2.5 0 0 1 23.5 20 H21" fill="none" stroke="#5a493a" strokeWidth="1.5" />
          <line x1="6" y1="27" x2="23" y2="27" stroke="#8a7560" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );

    case "apple_slices":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <ellipse cx="16" cy="23" rx="11" ry="4" fill="#fbf6ee" stroke="#5a493a" strokeWidth="1.5" />
          <path d="M9 21 A6 6 0 0 1 18 17 L14 22 Z" fill="#f5e6c8" stroke="#cf7257" strokeWidth="1.4" />
          {!noticed ? (
            <path d="M15 22 A6 6 0 0 1 23 18 L19 23 Z" fill="#f5e6c8" stroke="#cf7257" strokeWidth="1.4" />
          ) : null}
          <line x1="16" y1="11" x2="15" y2="20" stroke="#8a7560" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case "candy":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <polygon points="5,13 10,16 5,19" fill="#e8cbb9" stroke="#5a493a" strokeWidth="1.3" />
          <polygon points="27,13 22,16 27,19" fill="#e8cbb9" stroke="#5a493a" strokeWidth="1.3" />
          <ellipse
            cx="16"
            cy="16"
            rx={noticed ? "5" : "6.5"}
            ry={noticed ? "2.5" : "4.8"}
            fill={noticed ? "#fbf6ee" : "#cf7257"}
            fillOpacity="0.85"
            stroke="#5a493a"
            strokeWidth="1.4"
          />
        </svg>
      );

    case "small_flower":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          {noticed ? (
            <rect x="11" y="18" width="10" height="9" rx="2" fill="#dceae7" stroke="#5f827b" strokeWidth="1.3" />
          ) : null}
          <path d="M16 26 Q15 19 16 13" fill="none" stroke="#5f827b" strokeWidth="1.6" strokeLinecap="round" />
          <circle cx="16" cy="9" r="4.2" fill="#fbf6ee" stroke="#8a7560" strokeWidth="1.1" />
          <circle cx="16" cy="9" r="2" fill="#d9a44e" />
        </svg>
      );

    case "postcard":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <rect
            x="5"
            y="9"
            width="22"
            height="15"
            rx="2"
            transform={noticed ? "rotate(-4 16 16)" : undefined}
            fill="#f7ecd8"
            stroke="#6e5a47"
            strokeWidth="1.4"
          />
          <rect x="21" y="11.5" width="3.5" height="4.2" fill="#cf7257" opacity="0.8" />
          <line x1="8.5" y1="15" x2="16" y2="15" stroke="#9b8772" strokeWidth="1.2" strokeLinecap="round" />
          <line x1="8.5" y1="18.5" x2="14" y2="18.5" stroke="#9b8772" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );

    case "umbrella":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <line x1="16" y1="6" x2="16" y2="25" stroke="#5a493a" strokeWidth="1.5" strokeLinecap="round" />
          <path d="M16 25 A2.2 2.2 0 0 0 20.4 25" fill="none" stroke="#5a493a" strokeWidth="1.5" strokeLinecap="round" />
          <polygon points="16,7 11,21 21,21" fill="#5f827b" fillOpacity="0.85" stroke="#3f5f59" strokeWidth="1.3" />
        </svg>
      );

    case "vinyl":
    default:
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <circle cx="19" cy="16" r="8" fill="#2f2a24" />
          <circle cx="19" cy="16" r="2.6" fill="#cf7257" />
          <rect x="5" y="8" width="14" height="16" rx="1.8" fill="#dfd0ba" stroke="#6e5a47" strokeWidth="1.4" />
        </svg>
      );
  }
}

interface HistoryRow {
  id: string;
  ts: number;
  kind: "reply" | "item" | "note";
  summary: string;
  sub?: string;
}

export function waitingCopy(live?: RoomLiveView, routineAction?: string): string {
  if (routineAction === "outdoors") return "她还在外面，回房间就会看到";
  if (routineAction === "bath") return "她去洗澡了，出来回书桌就会看到";
  if (
    live?.rhythmPhase === "asleep" ||
    live?.posture === "sleeping" ||
    live?.posture === "sleepy_bed" ||
    routineAction === "nap"
  ) {
    return "她正睡着，醒来去书桌时会看到";
  }
  if (live?.anchor === "desk") return "就在她手边，正准备看";
  if (live?.anchor === "window") return "她在窗边，回书桌时就会看到";
  if (live?.anchor === "tank") return "她在鱼缸前，回书桌时就会看到";
  if (live?.anchor === "record") return "她在听唱片，回书桌时就会看到";
  return "在桌角等她回书桌时看见";
}

function buildRecentHistory(desk: RoomDeskState, waitingText: string): HistoryRow[] {
  const rows: HistoryRow[] = [];
  for (const r of desk.replies) {
    rows.push({
      id: `r-${r.id}`,
      ts: r.createdAt,
      kind: "reply",
      summary: `她的回条：「${r.replyText}」`,
      sub: r.dayKey,
    });
  }
  for (const item of [...desk.items, ...(desk.archivedItems ?? [])]) {
    rows.push({
      id: `i-${item.id}`,
      ts: item.placedAt,
      kind: "item",
      summary: `放下了 ${item.name}`,
      sub: item.status === "noticed" ? item.outcome ?? "她看到了" : waitingText,
    });
  }
  for (const note of [...desk.notes, ...(desk.archivedNotes ?? [])]) {
    rows.push({
      id: `n-${note.id}`,
      ts: note.createdAt,
      kind: "note",
      summary: `贴了便利贴：「${note.text}」`,
      sub: note.status === "replied" ? "已收到回条" : waitingText,
    });
  }
  return rows.sort((a, b) => b.ts - a.ts).slice(0, 10);
}

export function DeskDrawer({
  open,
  desk,
  catalog,
  live,
  routineAction,
  busy,
  ownerName,
  herName,
  onClose,
  onPlaceItem,
  onPlaceNote,
  onDeleteNote,
}: {
  open: boolean;
  desk: RoomDeskState;
  catalog: DeskCatalogItem[];
  live?: RoomLiveView;
  routineAction?: string;
  busy: boolean;
  ownerName: string;
  herName: string;
  onClose: () => void;
  onPlaceItem: (catalogId: string) => Promise<void>;
  onPlaceNote: (text: string) => Promise<boolean>;
  onDeleteNote: (id: string) => Promise<void>;
}) {
  const [noteInput, setNoteInput] = useState("");
  const [historyOpen, setHistoryOpen] = useState(false);
  const waitingText = waitingCopy(live, routineAction);

  const allItemsMap = useMemo(() => {
    const map = new Map<string, DeskPlacedItem>();
    for (const item of [...(desk.archivedItems ?? []), ...desk.items]) {
      map.set(item.id, item);
    }
    return map;
  }, [desk.archivedItems, desk.items]);

  const historyRows = useMemo(() => buildRecentHistory(desk, waitingText), [desk, waitingText]);

  if (!open) return null;

  const itemsRemaining = Math.max(0, MAX_DAILY_ITEMS - desk.daily.itemsPlaced);
  const notesRemaining = Math.max(0, MAX_DAILY_NOTES - desk.daily.notesPlaced);
  const noteCharCount = Array.from(noteInput.trim()).length;
  const latestReply: DeskReplyEntry | undefined = desk.replies[0];

  async function handleNoteSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (!noteInput.trim() || noteCharCount > MAX_NOTE_CHARS || notesRemaining <= 0 || busy) return;
    const ok = await onPlaceNote(noteInput);
    if (ok) setNoteInput("");
  }

  return (
    <div className="paper-card relative space-y-5 border-coral/25 p-5 shadow-md">
      <div className="flex items-start justify-between gap-3">
        <div>
          <div className="text-[10.5px] uppercase tracking-[0.18em] text-ink-faint">Desk Corner</div>
          <h3 className="mt-0.5 text-[15px] font-semibold text-ink">{herName}的书桌一角</h3>
          <p className="mt-0.5 text-[12px] text-ink-soft">
            顺手放样小东西或压张纸条，不用立刻聊天；她醒着得空时会看见。
          </p>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="rounded-lg p-1.5 text-ink-faint transition hover:bg-paper-deep/60 hover:text-ink"
          aria-label="收起书桌抽屉"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* 1. 她的最新手写回条（置顶） */}
      {latestReply ? (
        <div className="rounded-2xl border border-coral/30 bg-[#fffaf2] px-4 py-3.5 shadow-[0_4px_18px_rgba(82,61,42,0.04)]">
          <div className="mb-1.5 flex items-center justify-between text-[11px] text-ink-faint">
            <span className="font-medium text-coral-deep">{herName}压在桌角的回条</span>
            <span className="tabular">
              {latestReply.dayKey} · {formatTime(latestReply.createdAt)}（{relativeTime(latestReply.createdAt)}）
            </span>
          </div>
          <p className="serif text-[14.5px] leading-7 text-ink">{latestReply.replyText}</p>
          {latestReply.referencedItemIds.length > 0 ? (
            <div className="mt-2.5 flex flex-wrap gap-1.5">
              {latestReply.referencedItemIds.map((itemId) => {
                const item = allItemsMap.get(itemId);
                if (!item) return null;
                return (
                  <span
                    key={itemId}
                    className="inline-flex items-center gap-1 rounded-full border border-line/75 bg-paper-light px-2.5 py-0.5 text-[11px] text-ink-soft"
                  >
                    <span className="font-medium text-ink">{item.name}</span>
                    <span>· {item.outcome ?? "收在桌角了"}</span>
                  </span>
                );
              })}
            </div>
          ) : null}
        </div>
      ) : null}

      {/* 2. 放样小东西（2x4 网格） */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
            <Gift className="h-3.5 w-3.5 text-coral" />
            <span>放样小东西</span>
          </div>
          <span className="text-[11.5px] text-ink-faint">
            {itemsRemaining > 0 ? `今天还可以放 ${itemsRemaining} 样` : "今天已经放满 2 样啦"}
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
          {catalog.map((item) => {
            const disabled = busy || itemsRemaining <= 0;
            return (
              <button
                key={item.id}
                type="button"
                disabled={disabled}
                onClick={() => void onPlaceItem(item.id)}
                title={item.hint}
                className={`flex items-center gap-2.5 rounded-xl border px-3 py-2 text-left transition ${
                  disabled
                    ? "cursor-not-allowed border-line/50 bg-paper-light/40 opacity-50"
                    : "border-line/80 bg-paper-light/80 hover:border-coral/45 hover:bg-[#fffcf7]"
                }`}
              >
                <DeskItemSvg catalogId={item.id} className="h-7 w-7 shrink-0" />
                <div className="min-w-0">
                  <div className="truncate text-[12.5px] font-medium text-ink">{item.name}</div>
                  <div className="truncate text-[10.5px] text-ink-faint">{item.defaultOutcome}</div>
                </div>
              </button>
            );
          })}
        </div>
      </div>

      {/* 3. 贴一张便利贴 */}
      <div className="space-y-2.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-1.5 text-[12.5px] font-medium text-ink">
            <StickyNote className="h-3.5 w-3.5 text-gold" />
            <span>贴一张便利贴</span>
          </div>
          <span className="text-[11.5px] text-ink-faint">
            {notesRemaining > 0 ? `今天还可以贴 ${notesRemaining} 张` : "今天已经贴过 2 张啦"}
          </span>
        </div>

        <form onSubmit={(e) => void handleNoteSubmit(e)} className="space-y-2">
          <textarea
            rows={2}
            value={noteInput}
            disabled={busy || notesRemaining <= 0}
            onChange={(e) => setNoteInput(e.target.value)}
            placeholder={
              notesRemaining > 0
                ? `给${herName}留句短话，比如「今天加班晚点回」「汽水冰过了」…`
                : `等${herName}先把桌上的便利贴看完吧`
            }
            className="input-warm resize-none text-[13px]"
          />
          <div className="flex items-center justify-between gap-3">
            <span className="text-[11px] text-ink-faint">
              她醒着、得空时会看到，在桌角给{ownerName}留张回条。
            </span>
            <div className="flex items-center gap-2.5 shrink-0">
              <span
                className={`text-[11px] tabular ${
                  noteCharCount > MAX_NOTE_CHARS ? "text-coral-deep font-medium" : "text-ink-faint"
                }`}
              >
                {noteCharCount} / {MAX_NOTE_CHARS}
              </span>
              <button
                type="submit"
                disabled={busy || notesRemaining <= 0 || noteCharCount === 0 || noteCharCount > MAX_NOTE_CHARS}
                className="btn-primary py-1.5 px-3.5 text-[12px]"
              >
                贴在桌角
              </button>
            </div>
          </div>
        </form>

        {/* 当前贴在桌面的便签列表（支持撤回/撕掉） */}
        {desk.notes.length > 0 ? (
          <div className="space-y-1.5 pt-1">
            {desk.notes.map((note: DeskStickyNote) => (
              <div
                key={note.id}
                className="flex items-center justify-between gap-2 rounded-xl border border-line/65 bg-[#fcf6e8]/80 px-3 py-2 text-[12px]"
              >
                <div className="min-w-0">
                  <span className="text-ink">「{note.text}」</span>
                  <span className="ml-2 text-[11px] text-ink-faint">
                    {note.status === "replied" ? "· 她已看过并回了纸条" : `· ${waitingText}`}
                  </span>
                </div>
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => void onDeleteNote(note.id)}
                  title={note.status === "waiting" ? "撤回这张便利贴" : "收起这张旧便签"}
                  className="shrink-0 rounded-lg p-1 text-ink-faint transition hover:bg-paper-deep/60 hover:text-coral-deep"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                </button>
              </div>
            ))}
          </div>
        ) : null}
      </div>

      {/* 4. 近期来往小记（折叠） */}
      {historyRows.length > 0 ? (
        <div className="border-t border-line/55 pt-3">
          <button
            type="button"
            onClick={() => setHistoryOpen((v) => !v)}
            className="flex w-full items-center justify-between text-[11.5px] text-ink-soft hover:text-ink"
          >
            <span>近期书桌来往小记（{historyRows.length}）</span>
            {historyOpen ? <ChevronUp className="h-3.5 w-3.5" /> : <ChevronDown className="h-3.5 w-3.5" />}
          </button>
          {historyOpen ? (
            <ul className="mt-2.5 space-y-1.5">
              {historyRows.map((row) => (
                <li
                  key={row.id}
                  className="flex flex-wrap items-baseline justify-between gap-2 rounded-lg bg-paper-inset px-3 py-1.5 text-[11.5px]"
                >
                  <span className={row.kind === "reply" ? "serif text-ink" : "text-ink-soft"}>
                    {row.summary}
                    {row.sub ? <span className="ml-1.5 text-ink-faint">· {row.sub}</span> : null}
                  </span>
                  <span className="text-[10.5px] text-ink-faint tabular">{relativeTime(row.ts)}</span>
                </li>
              ))}
            </ul>
          ) : null}
        </div>
      ) : null}
    </div>
  );
}
