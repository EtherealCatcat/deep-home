import { useRef, useState } from "react";
import { Check, ImagePlus, Pencil, Pin, Sparkles, Trash2, Type, X } from "lucide-react";
import { assetUrl, formatDay } from "../../api";
import { prepareImage } from "../../image";
import type { KeepsakeView, RoomPin, RoomShelfView } from "../../types";

const MAX_PINS = 24;
const MAX_QUOTE_CHARS = 140;
const MAX_CAPTION_CHARS = 60;

/** 纸绘风纪念物小 SVG（供舞台与陈列架卡片共用） */
export function KeepsakeSvg({
  iconKey,
  className = "h-8 w-8",
}: {
  iconKey: string;
  className?: string;
}) {
  switch (iconKey) {
    case "shell":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M16 7 C9 7 5 14 7 21 L12 24 H20 L25 21 C27 14 23 7 16 7 Z"
            fill="#fbf6ee"
            stroke="#5a493a"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <path d="M16 8 V24 M11 10 L14 24 M21 10 L18 24" stroke="#c8b49b" strokeWidth="1.1" />
        </svg>
      );
    case "bookmark":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M10 5 H22 V26 L16 21 L10 26 Z"
            fill="#f3dec7"
            stroke="#6e5a47"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="16" cy="10" r="1.8" fill="#cf7257" />
        </svg>
      );
    case "leaf":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M16 26 V18 M16 18 C8 18 6 10 12 7 C14 10 16 11 16 11 C16 11 18 10 20 7 C26 10 24 18 16 18 Z"
            fill="#e4b75b"
            fillOpacity="0.88"
            stroke="#6e5a47"
            strokeWidth="1.4"
            strokeLinejoin="round"
          />
        </svg>
      );
    case "jar":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <rect x="12" y="5" width="8" height="4" rx="1" fill="#b99672" stroke="#5a493a" strokeWidth="1.3" />
          <path
            d="M11 9 H21 L23 13 V25 A2 2 0 0 1 21 27 H11 A2 2 0 0 1 9 25 V13 Z"
            fill="#e3f0ed"
            fillOpacity="0.86"
            stroke="#5f827b"
            strokeWidth="1.5"
          />
          <circle cx="14" cy="20" r="1.8" fill="#cf7257" opacity="0.7" />
          <circle cx="18" cy="22" r="1.4" fill="#b8924b" opacity="0.75" />
        </svg>
      );
    case "sprout":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path d="M10 19 H22 L20 27 H12 Z" fill="#cf7257" fillOpacity="0.82" stroke="#5a493a" strokeWidth="1.4" />
          <path d="M16 19 V12" stroke="#5f827b" strokeWidth="1.6" strokeLinecap="round" />
          <path d="M16 13 C11 12 9 8 12 6 C15 7 16 10 16 13 Z" fill="#6f9c88" stroke="#3f5f59" strokeWidth="1.1" />
          <path d="M16 13 C21 12 23 8 20 6 C17 7 16 10 16 13 Z" fill="#5f827b" stroke="#3f5f59" strokeWidth="1.1" />
        </svg>
      );
    case "prism":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <line x1="16" y1="3" x2="16" y2="9" stroke="#8a7763" strokeWidth="1.3" />
          <polygon
            points="16,9 24,23 8,23"
            fill="#eef6f8"
            fillOpacity="0.88"
            stroke="#5e8794"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <line x1="13" y1="19" x2="20" y2="19" stroke="#cf7257" strokeWidth="1.2" opacity="0.65" />
          <line x1="11" y1="21" x2="21" y2="21" stroke="#b8924b" strokeWidth="1.2" opacity="0.65" />
        </svg>
      );
    case "stone":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <ellipse cx="16" cy="20" rx="10" ry="6.5" fill="#d8cfc4" stroke="#5a493a" strokeWidth="1.5" />
          <path d="M11 18 Q16 15 21 18" fill="none" stroke="#fbf6ee" strokeWidth="1.3" strokeLinecap="round" />
        </svg>
      );
    case "mug":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <rect x="8" y="10" width="13" height="15" rx="3" fill="#e6b08a" stroke="#5a493a" strokeWidth="1.5" />
          <path d="M21 13 H24 A2.5 2.5 0 0 1 24 20 H21" fill="none" stroke="#5a493a" strokeWidth="1.5" />
          <path d="M12 7 Q13 4 15 7" fill="none" stroke="#b8924b" strokeWidth="1.2" strokeLinecap="round" />
        </svg>
      );
    case "candle":
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <rect x="11" y="14" width="10" height="12" rx="2" fill="#fbf6ee" stroke="#6e5a47" strokeWidth="1.4" />
          <path d="M16 6 C18 9 18 11.5 16 12.5 C14 11.5 14 9 16 6 Z" fill="#e6b24c" stroke="#b87b2b" strokeWidth="1" />
          <line x1="8" y1="27" x2="24" y2="27" stroke="#8a7763" strokeWidth="1.5" strokeLinecap="round" />
        </svg>
      );
    case "tray":
    default:
      return (
        <svg viewBox="0 0 32 32" className={className} aria-hidden="true">
          <path
            d="M5 17 H27 L25 23 H7 Z"
            fill="#c7a078"
            stroke="#5a493a"
            strokeWidth="1.5"
            strokeLinejoin="round"
          />
          <circle cx="13" cy="15" r="2.2" fill="#cf7257" opacity="0.85" />
          <circle cx="19" cy="15" r="2.2" fill="#5f827b" opacity="0.85" />
        </svg>
      );
  }
}

export function ShelfDrawer({
  open,
  tab,
  shelf,
  busy,
  herName,
  onTabChange,
  onClose,
  onAddPin,
  onUpdatePin,
  onDeletePin,
}: {
  open: boolean;
  tab: "shelf" | "pinboard";
  shelf: RoomShelfView;
  busy: boolean;
  herName: string;
  onTabChange: (tab: "shelf" | "pinboard") => void;
  onClose: () => void;
  onAddPin: (payload: { kind: "quote" | "photo"; text?: string; source?: string; dataUrl?: string }) => Promise<boolean>;
  onUpdatePin: (id: string, payload: { text?: string; source?: string }) => Promise<boolean>;
  onDeletePin: (id: string) => Promise<void>;
}) {
  const [composeMode, setComposeMode] = useState<"none" | "quote" | "photo">("none");
  const [quoteText, setQuoteText] = useState("");
  const [sourceText, setSourceText] = useState("");
  const [photoDataUrl, setPhotoDataUrl] = useState("");
  const [photoCaption, setPhotoCaption] = useState("");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [editText, setEditText] = useState("");
  const [editSource, setEditSource] = useState("");
  const [localError, setLocalError] = useState("");
  const fileRef = useRef<HTMLInputElement | null>(null);

  if (!open) return null;

  const pinLimitReached = shelf.pins.length >= MAX_PINS;

  async function handlePickFile(e: React.ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = "";
    if (!file) return;
    setLocalError("");
    try {
      const prepared = await prepareImage(file);
      setPhotoDataUrl(prepared.dataUrl);
      setComposeMode("photo");
    } catch (error) {
      setLocalError(error instanceof Error ? error.message : "照片处理失败。");
    }
  }

  async function handleSubmitQuote(e: React.FormEvent) {
    e.preventDefault();
    setLocalError("");
    const ok = await onAddPin({ kind: "quote", text: quoteText, source: sourceText });
    if (ok) {
      setQuoteText("");
      setSourceText("");
      setComposeMode("none");
    }
  }

  async function handleSubmitPhoto(e: React.FormEvent) {
    e.preventDefault();
    setLocalError("");
    if (!photoDataUrl) return;
    const ok = await onAddPin({
      kind: "photo",
      dataUrl: photoDataUrl,
      text: photoCaption,
      source: sourceText,
    });
    if (ok) {
      setPhotoDataUrl("");
      setPhotoCaption("");
      setSourceText("");
      setComposeMode("none");
    }
  }

  function startEdit(pin: RoomPin) {
    setEditingId(pin.id);
    setEditText(pin.text);
    setEditSource(pin.source ?? "");
  }

  async function saveEdit(id: string) {
    const ok = await onUpdatePin(id, { text: editText, source: editSource });
    if (ok) setEditingId(null);
  }

  return (
    <div className="paper-card relative space-y-5 border-gold/30 p-5 shadow-md">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="text-[10.5px] uppercase tracking-[0.18em] text-ink-faint">
            {tab === "shelf" ? "Memory Shelf" : "Corkboard"}
          </div>
          <h3 className="mt-0.5 text-[15px] font-semibold text-ink">
            {tab === "shelf" ? `${herName}的时间陈列架` : "墙面软木板"}
          </h3>
          <p className="mt-0.5 text-[12px] text-ink-soft">
            {tab === "shelf"
              ? "一起走过的日子会悄悄长成小物件，放在架子、鱼缸和窗台上。"
              : "把难忘的话或照片钉在墙上，留成你们自己的剪报。"}
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="inline-flex rounded-xl border border-line/70 bg-paper-light/70 p-0.5 text-[12px]">
            <button
              type="button"
              onClick={() => onTabChange("shelf")}
              className={`rounded-lg px-3 py-1 transition ${
                tab === "shelf" ? "bg-paper-deep font-medium text-ink" : "text-ink-soft hover:text-ink"
              }`}
            >
              陈列架（{shelf.keepsakes.length}）
            </button>
            <button
              type="button"
              onClick={() => onTabChange("pinboard")}
              className={`rounded-lg px-3 py-1 transition ${
                tab === "pinboard" ? "bg-paper-deep font-medium text-ink" : "text-ink-soft hover:text-ink"
              }`}
            >
              软木板（{shelf.pins.length}）
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-ink-faint transition hover:bg-paper-deep/60 hover:text-ink"
            aria-label="收起陈列架"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {tab === "shelf" ? (
        shelf.keepsakes.length === 0 ? (
          <div className="rounded-2xl border border-dashed border-line/80 bg-paper-light/50 px-5 py-8 text-center">
            <p className="serif text-[14px] text-ink-soft">
              架子还空着，日子慢慢攒，东西会自己长出来。
            </p>
          </div>
        ) : (
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
            {shelf.keepsakes.map((item: KeepsakeView) => (
              <div
                key={item.id}
                className="flex items-start gap-3.5 rounded-2xl border border-line/75 bg-paper-light/80 px-4 py-3.5"
              >
                <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl border border-line/65 bg-[#fbf6ee]">
                  <KeepsakeSvg iconKey={item.iconKey} className="h-8 w-8" />
                </div>
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <span className="inline-flex items-center gap-1.5 text-[13.5px] font-medium text-ink">
                      {item.name}
                      {!item.seen ? (
                        <Sparkles className="h-3 w-3 text-gold" aria-label="新长出来的物件" />
                      ) : null}
                    </span>
                    <span className="text-[11px] text-ink-faint tabular">{item.date}</span>
                  </div>
                  <p className="text-[12px] leading-relaxed text-ink-soft">{item.story}</p>
                </div>
              </div>
            ))}
          </div>
        )
      ) : (
        <div className="space-y-4">
          {/* 顶部新增操作条 */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy || pinLimitReached}
                onClick={() => {
                  setLocalError("");
                  setComposeMode((m) => (m === "quote" ? "none" : "quote"));
                }}
                className="btn-ghost py-1.5 px-3 text-[12px]"
              >
                <Type className="h-3.5 w-3.5 text-coral" />
                钉一句话
              </button>
              <button
                type="button"
                disabled={busy || pinLimitReached}
                onClick={() => fileRef.current?.click()}
                className="btn-ghost py-1.5 px-3 text-[12px]"
              >
                <ImagePlus className="h-3.5 w-3.5 text-sea" />
                贴一张照片
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/png,image/jpeg,image/webp"
                onChange={(e) => void handlePickFile(e)}
                className="hidden"
              />
            </div>
            <span className="text-[11.5px] text-ink-faint tabular">
              {shelf.pins.length} / {MAX_PINS} 张
            </span>
          </div>

          {localError ? <p className="text-[12px] text-coral-deep">{localError}</p> : null}

          {/* 文字剪报表单 */}
          {composeMode === "quote" ? (
            <form
              onSubmit={(e) => void handleSubmitQuote(e)}
              className="space-y-2.5 rounded-2xl border border-line/80 bg-paper-light/85 p-3.5"
            >
              <textarea
                rows={2}
                value={quoteText}
                onChange={(e) => setQuoteText(e.target.value)}
                placeholder="摘一句想留下来经常看到的话…"
                className="input-warm resize-none text-[13px]"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <input
                  type="text"
                  value={sourceText}
                  onChange={(e) => setSourceText(e.target.value)}
                  placeholder="来源标签（可选，如 聊天 / 日记）"
                  className="input-warm max-w-[220px] py-1.5 text-[12px]"
                />
                <div className="flex items-center gap-2">
                  <span className="text-[11px] text-ink-faint tabular">
                    {Array.from(quoteText.trim()).length} / {MAX_QUOTE_CHARS}
                  </span>
                  <button
                    type="button"
                    onClick={() => setComposeMode("none")}
                    className="btn-ghost py-1.5 px-3 text-[12px]"
                  >
                    取消
                  </button>
                  <button
                    type="submit"
                    disabled={busy || !quoteText.trim() || Array.from(quoteText.trim()).length > MAX_QUOTE_CHARS}
                    className="btn-primary py-1.5 px-3.5 text-[12px]"
                  >
                    钉上墙
                  </button>
                </div>
              </div>
            </form>
          ) : null}

          {/* 拍立得照片表单 */}
          {composeMode === "photo" && photoDataUrl ? (
            <form
              onSubmit={(e) => void handleSubmitPhoto(e)}
              className="space-y-3 rounded-2xl border border-line/80 bg-paper-light/85 p-3.5"
            >
              <div className="flex flex-wrap items-start gap-3">
                <img
                  src={photoDataUrl}
                  alt="待贴照片预览"
                  className="h-24 w-24 rounded-xl border border-line/70 object-cover"
                />
                <div className="min-w-[200px] flex-1 space-y-2">
                  <input
                    type="text"
                    value={photoCaption}
                    onChange={(e) => setPhotoCaption(e.target.value)}
                    placeholder={`写一句短图注（可选，最多 ${MAX_CAPTION_CHARS} 字）`}
                    className="input-warm py-1.5 text-[12.5px]"
                  />
                  <input
                    type="text"
                    value={sourceText}
                    onChange={(e) => setSourceText(e.target.value)}
                    placeholder="日期或地点标签（可选）"
                    className="input-warm py-1.5 text-[12px]"
                  />
                </div>
              </div>
              <div className="flex justify-end gap-2">
                <button
                  type="button"
                  onClick={() => {
                    setPhotoDataUrl("");
                    setComposeMode("none");
                  }}
                  className="btn-ghost py-1.5 px-3 text-[12px]"
                >
                  取消
                </button>
                <button type="submit" disabled={busy} className="btn-primary py-1.5 px-3.5 text-[12px]">
                  贴上软木板
                </button>
              </div>
            </form>
          ) : null}

          {/* 剪报墙列表 */}
          {shelf.pins.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-line/80 bg-paper-light/50 px-5 py-8 text-center">
              <p className="text-[13px] text-ink-soft">
                软木板还是空的，挑一句喜欢的话或一张照片钉在上面吧。
              </p>
            </div>
          ) : (
            <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
              {shelf.pins.map((pin) => {
                const isEditing = editingId === pin.id;
                return (
                  <div
                    key={pin.id}
                    className="group relative flex flex-col justify-between rounded-2xl border border-line/80 bg-[#fffaf2] p-3.5 shadow-[0_4px_14px_rgba(82,61,42,0.04)]"
                  >
                    {pin.kind === "photo" && pin.imageFile ? (
                      <div className="mb-2.5 overflow-hidden rounded-xl border border-line/60 bg-paper-light">
                        <img
                          src={assetUrl(`/api/room/pins/file/${encodeURIComponent(pin.imageFile)}`)}
                          alt={pin.text || "墙上的照片"}
                          className="max-h-48 w-full object-cover"
                        />
                      </div>
                    ) : null}

                    {isEditing ? (
                      <div className="space-y-2">
                        <textarea
                          rows={2}
                          value={editText}
                          onChange={(e) => setEditText(e.target.value)}
                          className="input-warm resize-none text-[12.5px]"
                        />
                        <div className="flex items-center justify-between gap-2">
                          <input
                            type="text"
                            value={editSource}
                            onChange={(e) => setEditSource(e.target.value)}
                            placeholder="来源标签"
                            className="input-warm max-w-[160px] py-1 text-[11.5px]"
                          />
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => setEditingId(null)}
                              className="rounded-lg px-2 py-1 text-[11.5px] text-ink-soft hover:bg-paper-deep/60"
                            >
                              取消
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void saveEdit(pin.id)}
                              className="inline-flex items-center gap-1 rounded-lg bg-sea px-2.5 py-1 text-[11.5px] text-white"
                            >
                              <Check className="h-3 w-3" />
                              保存
                            </button>
                          </div>
                        </div>
                      </div>
                    ) : (
                      <>
                        {pin.text ? (
                          <p className="serif text-[13.5px] leading-relaxed text-ink">{pin.text}</p>
                        ) : (
                          <p className="text-[12px] italic text-ink-faint">一张没写字的拍立得</p>
                        )}
                        <div className="mt-2.5 flex items-center justify-between gap-2 text-[11px] text-ink-faint">
                          <span className="inline-flex items-center gap-1 truncate">
                            <Pin className="h-3 w-3 text-coral/75" />
                            <span>{pin.source || formatDay(pin.dayKey)}</span>
                          </span>
                          <div className="flex items-center gap-1 opacity-70 transition group-hover:opacity-100">
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => startEdit(pin)}
                              title="编辑文字"
                              className="rounded-md p-1 hover:bg-paper-deep/60 hover:text-ink"
                            >
                              <Pencil className="h-3 w-3" />
                            </button>
                            <button
                              type="button"
                              disabled={busy}
                              onClick={() => void onDeletePin(pin.id)}
                              title="取下"
                              className="rounded-md p-1 hover:bg-paper-deep/60 hover:text-coral-deep"
                            >
                              <Trash2 className="h-3 w-3" />
                            </button>
                          </div>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}
    </div>
  );
}
