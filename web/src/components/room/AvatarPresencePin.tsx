import { useEffect, useRef, useState } from "react";
import {
  BookOpen,
  Cloud,
  CloudMoon,
  Coffee,
  Fish,
  Moon,
  Music,
  Pencil,
  Sparkles,
  Sunrise,
  Wind,
} from "lucide-react";
import { useAvatar } from "../../avatar";
import type { RoomLiveView, RoomPosture } from "../../types";
import {
  ANCHOR_FALLBACK_POINTS,
  POSTURE_PIN_ANCHORS,
  POSTURE_PIN_META,
  type PostureBadgeKind,
} from "./roomStageConfig";

function PostureBadgeIcon({ kind, color }: { kind: PostureBadgeKind; color: string }) {
  const props = { className: "h-3 w-3 shrink-0", style: { color }, strokeWidth: 2.1 };
  switch (kind) {
    case "moon":
      return <Moon {...props} />;
    case "sunrise":
      return <Sunrise {...props} />;
    case "cloud_moon":
      return <CloudMoon {...props} />;
    case "book":
      return <BookOpen {...props} />;
    case "pencil":
      return <Pencil {...props} />;
    case "tea":
      return <Coffee {...props} />;
    case "fish":
      return <Fish {...props} />;
    case "music":
      return <Music {...props} />;
    case "window":
      return <Wind {...props} />;
    case "curled":
      return <Cloud {...props} />;
    case "coexist":
      return <Sparkles {...props} />;
  }
}

function resolveRingColor(live: RoomLiveView): string {
  if (live.posture === "coexisting") return "#5f827b";
  if (live.posture === "sleeping") return "#7a8b9a";
  if (live.moodTone === "bright") return "#cf7257";
  if (live.moodTone === "low") return "#9d8882";
  return "#c9b399";
}

function resolveRippleColor(live: RoomLiveView): string {
  if (live.posture === "coexisting") return "rgba(95, 130, 123, 0.45)";
  if (live.moodTone === "bright") return "rgba(207, 114, 87, 0.36)";
  return "rgba(184, 146, 75, 0.32)";
}

export function AvatarPresencePin({
  live,
  nightDim,
  hideTooltip = false,
  onPoke,
}: {
  live: RoomLiveView;
  nightDim: boolean;
  hideTooltip?: boolean;
  onPoke: () => void;
}) {
  const avatar = useAvatar();
  const [pokeSeq, setPokeSeq] = useState(0);
  const [pokeKind, setPokeKind] = useState<"bounce" | "tuck" | null>(null);
  const resetTimer = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (resetTimer.current) window.clearTimeout(resetTimer.current);
    };
  }, []);

  const pos = POSTURE_PIN_ANCHORS[live.posture] ?? ANCHOR_FALLBACK_POINTS[live.anchor];
  const meta = POSTURE_PIN_META[live.posture];
  const ringColor = resolveRingColor(live);
  const rippleColor = resolveRippleColor(live);

  const isSleeping = live.posture === "sleeping";
  const isCoexisting = live.posture === "coexisting";
  const isQuiet = Boolean(meta.calmStill);

  const handleClick = () => {
    setPokeSeq((n) => n + 1);
    setPokeKind(live.canPoke ? "bounce" : "tuck");
    if (resetTimer.current) window.clearTimeout(resetTimer.current);
    resetTimer.current = window.setTimeout(() => setPokeKind(null), 900);
    onPoke();
  };

  // Tooltip 靠近边缘时自动对齐，避免裁切
  const tooltipAlignClass =
    pos.x > 74
      ? "right-0 translate-x-0"
      : pos.x < 26
        ? "left-0 translate-x-0"
        : "left-1/2 -translate-x-1/2";

  const ariaAction = isSleeping ? "她睡着了，点击轻轻盖被子" : "轻戳一下她";
  const bodyMotionClass =
    pokeKind === "bounce"
      ? "room-pin-bounce"
      : isQuiet
        ? ""
        : meta.sway
          ? "room-pin-sway"
          : "room-pin-float";

  return (
    <div
      className="pointer-events-none absolute z-[6]"
      style={{
        left: `${pos.x}%`,
        top: `${pos.y}%`,
        transition:
          "left 820ms cubic-bezier(0.22, 1, 0.36, 1), top 820ms cubic-bezier(0.22, 1, 0.36, 1)",
      }}
    >
      {/* 锚点定位容器：底部中心严格对齐 (pos.x%, pos.y%) */}
      <div className="relative -translate-x-1/2 -translate-y-full">
        {/* 1. 落地柔和椭圆投影 + 呼吸波纹 */}
        <div className="pointer-events-none absolute bottom-[-4px] left-1/2 -translate-x-1/2">
          <div
            className={`h-2.5 w-8 rounded-full bg-ink/25 blur-[2.5px] ${
              isQuiet ? "opacity-70" : "room-pin-shadow"
            }`}
          />
          {!isQuiet ? (
            <span
              className="room-pin-ripple absolute left-1/2 top-1/2 h-4 w-10 -translate-x-1/2 -translate-y-1/2 rounded-full border"
              style={{ borderColor: rippleColor }}
            />
          ) : null}
          {pokeKind === "tuck" ? (
            <span
              key={`tuck-${pokeSeq}`}
              className="room-tuck-ripple absolute left-1/2 top-1/2 h-8 w-14 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-gold/60 bg-gold/15"
            />
          ) : null}
          {pokeKind === "bounce" ? (
            <span
              key={`poke-${pokeSeq}`}
              className="room-tuck-ripple absolute left-1/2 top-1/2 h-7 w-12 -translate-x-1/2 -translate-y-1/2 rounded-full border-2"
              style={{ borderColor: ringColor }}
            />
          ) : null}
        </div>

        {/* 2. 可交互图钉主体 */}
        <button
          type="button"
          onClick={handleClick}
          aria-label={`${meta.shortLabel} · ${ariaAction}`}
          className="group pointer-events-auto relative block cursor-pointer border-0 bg-transparent p-0 focus:outline-none"
        >
          {/* 顶部飘浮微元素（zzz / 热茶蒸汽 / 音符 / 陪坐光环） */}
          {meta.floating === "zzz" ? (
            <div className="pointer-events-none absolute -right-2 -top-4 flex flex-col items-start font-serif text-ink-soft/80">
              <span className="room-zzz-1 text-[11px] leading-none">z</span>
              <span className="room-zzz-2 ml-2 -mt-0.5 text-[9px] leading-none opacity-75">z</span>
            </div>
          ) : null}

          {meta.floating === "steam" ? (
            <svg
              viewBox="0 0 28 20"
              className="pointer-events-none absolute -top-4 left-1/2 h-4 w-7 -translate-x-1/2 overflow-visible"
              aria-hidden="true"
            >
              <path
                d="M9 17 C7 12, 12 8, 9 3"
                fill="none"
                stroke="#b8924b"
                strokeWidth="1.4"
                strokeLinecap="round"
                className="room-steam-1"
              />
              <path
                d="M18 18 C16 13, 21 9, 18 4"
                fill="none"
                stroke="#b8924b"
                strokeWidth="1.2"
                strokeLinecap="round"
                className="room-steam-2"
              />
            </svg>
          ) : null}

          {meta.floating === "notes" ? (
            <div className="pointer-events-none absolute -right-3 -top-3 select-none text-[13px] font-medium text-gold">
              <span className="room-note-1 inline-block">♫</span>
            </div>
          ) : null}

          {/* 图钉本体容器（含浮动/果冻回弹/悬停抬升） */}
          <div
            key={pokeKind === "bounce" ? `pin-${pokeSeq}` : "pin-idle"}
            className={`relative transition-transform duration-300 ease-out group-hover:-translate-y-1 group-hover:scale-[1.06] group-focus-visible:scale-[1.06] ${bodyMotionClass}`}
            style={{
              filter: nightDim && !isSleeping ? "brightness(0.92)" : undefined,
            }}
          >
            {/* 陪坐模式温和海绿外光晕 */}
            {isCoexisting ? (
              <span
                className="pointer-events-none absolute left-1/2 top-[27px] h-[58px] w-[58px] -translate-x-1/2 -translate-y-1/2 rounded-full bg-sea/25 blur-[6px]"
                aria-hidden="true"
              />
            ) : null}

            {/* 纸感水滴外框 SVG（底部尖端直指锚点，窄屏自动缩小比例） */}
            <div className="relative h-[56px] w-[46px] sm:h-[66px] sm:w-[54px] md:h-[72px] md:w-[58px]">
              <svg
                viewBox="0 0 58 72"
                className="block h-full w-full overflow-visible"
                style={{
                  filter: "drop-shadow(0 5px 10px rgba(47, 42, 36, 0.22))",
                }}
                aria-hidden="true"
              >
                {/* 纸感米白水滴轮廓 */}
                <path
                  d="M29 2 C43.9 2 56 14.1 56 29 C56 41.2 47.4 51.3 36.4 59.6 C32.8 62.3 30.5 66.2 29 70 C27.5 66.2 25.2 62.3 21.6 59.6 C10.6 51.3 2 41.2 2 29 C2 14.1 14.1 2 29 2 Z"
                  fill="#fbf6ee"
                  stroke={ringColor}
                  strokeWidth="2.1"
                  strokeLinejoin="round"
                />
                {/* 极细内圈装饰环 */}
                <circle
                  cx="29"
                  cy="29"
                  r="22.8"
                  fill="none"
                  stroke={ringColor}
                  strokeOpacity="0.32"
                  strokeWidth="1"
                />
              </svg>

              {/* 圆形聊天头像主体（同步 useAvatar，支持用户自定义头像） */}
              <div
                className="absolute left-1/2 top-[40.3%] aspect-square w-[74%] -translate-x-1/2 -translate-y-1/2 overflow-hidden rounded-full bg-paper-deep ring-1 ring-ink/10"
              >
                <img
                  src={avatar}
                  alt={meta.shortLabel}
                  draggable={false}
                  className={`h-full w-full object-cover transition duration-500 ${
                    isSleeping
                      ? "brightness-[0.82] contrast-[0.92] saturate-[0.78]"
                      : live.posture === "bed_curled"
                        ? "brightness-[0.94] saturate-[0.88]"
                        : ""
                  }`}
                />
                {isSleeping ? (
                  <div className="pointer-events-none absolute inset-0 bg-[#1e2d3b]/20" />
                ) : null}
              </div>

              {/* 右下角姿态微徽章 */}
              <span
                className="absolute bottom-[13px] right-[-3px] flex h-[22px] w-[22px] items-center justify-center rounded-full border bg-paper-light shadow-sm transition-transform duration-200 group-hover:scale-110"
                style={{ borderColor: `${meta.accentColor}66` }}
                title={meta.shortLabel}
              >
                <PostureBadgeIcon kind={meta.badge} color={meta.accentColor} />
              </span>
            </div>
          </div>

          {/* 悬停浮现当下状态胶囊（存在互动气泡时自动避让，避免重叠） */}
          {!hideTooltip ? (
            <div
              className={`pointer-events-none absolute bottom-[calc(100%+8px)] ${tooltipAlignClass} z-20 w-max max-w-[230px] origin-bottom scale-95 opacity-0 transition duration-200 group-hover:scale-100 group-hover:opacity-100 group-focus-visible:scale-100 group-focus-visible:opacity-100`}
            >
              <div className="rounded-xl border border-line/85 bg-paper-light/95 px-2.5 py-1.5 text-left shadow-md backdrop-blur-sm">
                <div className="flex items-center gap-1.5 text-[11.5px] font-medium text-ink">
                  <span
                    className="inline-block h-1.5 w-1.5 rounded-full"
                    style={{ backgroundColor: meta.accentColor }}
                  />
                  <span>{meta.shortLabel}</span>
                  <span className="text-[10.5px] font-normal text-ink-faint">
                    · {isSleeping ? "点击盖被子" : "轻戳一下"}
                  </span>
                </div>
                <p className="mt-0.5 text-[11px] leading-snug text-ink-soft">{live.caption}</p>
              </div>
            </div>
          ) : null}
        </button>
      </div>
    </div>
  );
}

export function getPinAnchorPoint(live: RoomLiveView) {
  return POSTURE_PIN_ANCHORS[live.posture] ?? ANCHOR_FALLBACK_POINTS[live.anchor];
}

export type { RoomPosture };
