import { useEffect, useMemo, useState } from "react";
import { Sparkles, X } from "lucide-react";
import { APP_VERSION } from "../../../src/version";
import changelogRaw from "../../../CHANGELOG.md?raw";
import { latestChangelog } from "../changelog";
import { Markdown } from "./Markdown";

const SEEN_KEY = "deephome.changelog.seen";

function readSeen(): string {
  try {
    return localStorage.getItem(SEEN_KEY) ?? "";
  } catch {
    return APP_VERSION;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, APP_VERSION);
  } catch {
    // 存不了就算了，下次再说一遍。
  }
}

export function ChangelogDialog({ enabled }: { enabled: boolean }) {
  const entry = useMemo(() => latestChangelog(changelogRaw, APP_VERSION), []);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!enabled || !entry) return;
    if (readSeen() === APP_VERSION) return;
    setOpen(true);
  }, [enabled, entry]);

  useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        markSeen();
        setOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  if (!open || !entry) return null;

  const close = () => {
    markSeen();
    setOpen(false);
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#2c3a36]/35 p-4 backdrop-blur-[3px]"
      role="presentation"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) close();
      }}
    >
      <div
        className="paper-card flex max-h-[82vh] w-full max-w-[640px] flex-col overflow-hidden bg-[#fbf6ee]"
        role="dialog"
        aria-modal="true"
        aria-labelledby="changelog-title"
      >
        <div className="flex items-start justify-between gap-4 border-b border-line/70 px-6 py-5">
          <div className="min-w-0">
            <div className="mb-1 flex items-center gap-2 text-[10px] font-semibold uppercase tracking-[0.22em] text-coral/80">
              <Sparkles className="h-3.5 w-3.5" />
              更新内容
            </div>
            <h2 id="changelog-title" className="serif text-[24px] font-semibold tracking-tight text-ink">
              更新到 v{APP_VERSION}
            </h2>
            <p className="mt-1 text-[12.5px] text-ink-soft">
              {entry.date ? `${entry.date} · ` : ""}这一版带来的变化
            </p>
          </div>
          <button
            type="button"
            onClick={close}
            className="btn-ghost -mr-1 -mt-1 grid h-9 w-9 shrink-0 place-items-center rounded-full p-0"
            aria-label="关闭"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        <div
          className="min-h-0 flex-1 overflow-y-auto px-6 py-5"
          onClick={(event) => {
            const anchor = (event.target as HTMLElement).closest("a");
            const href = anchor?.getAttribute("href") ?? "";
            if (!anchor || !/^https?:\/\//i.test(href)) return;
            event.preventDefault();
            window.open(href, "_blank", "noopener,noreferrer");
          }}
        >
          <Markdown text={entry.body} className="text-[13.5px] leading-7" />
        </div>
        <div className="flex items-center justify-end border-t border-line/70 px-6 py-4">
          <button type="button" className="btn-primary" onClick={close}>
            知道了
          </button>
        </div>
      </div>
    </div>
  );
}
