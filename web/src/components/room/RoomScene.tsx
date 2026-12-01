import { useCallback, useRef, type CSSProperties, type MouseEvent } from "react";
import { assetUrl } from "../../api";
import type { RoomDeskState, RoomEnvState, RoomLiveView, RoomShelfView, RoomWeather } from "../../types";
import { StickerImage } from "../StickerImage";
import { AvatarPresencePin, getPinAnchorPoint } from "./AvatarPresencePin";
import { DeskItemSvg } from "./DeskDrawer";
import { KeepsakeSvg } from "./ShelfDrawer";
import {
  LAMP_POOL_CENTER,
  LAMP_SHADE_CENTER,
  SKY_PALETTE,
  STAGE_HEIGHT,
  STAGE_HOTSPOTS,
  STAGE_IMAGE_SRC,
  STAGE_SLOTS,
  STAGE_WIDTH,
  TANK_WATER_BOX,
  VINYL_PLATTER_CENTER,
  WINDOW_VIEWPORT,
  type StageRect,
} from "./roomStageConfig";

export interface RoomFeedbackBubble {
  id: number;
  text: string;
  sticker?: { name: string; url: string };
  animation?: "bubbles" | "lamp" | "breeze" | "tuck" | "ripple";
}

function rectStyle(rect: StageRect): CSSProperties {
  return {
    left: `${rect.left}%`,
    top: `${rect.top}%`,
    width: `${rect.width}%`,
    height: `${rect.height}%`,
  };
}

/** Layer 1：窗外天色、云雾、星月、远海与雨丝（透过窗洞透明区显现，带微视差） */
function WindowSkyLayer({
  timeOfDay,
  weather,
  windowOpen,
}: {
  timeOfDay: RoomLiveView["timeOfDay"];
  weather: RoomWeather;
  windowOpen: boolean;
}) {
  const sky = SKY_PALETTE[timeOfDay];

  return (
    <div
      className="pointer-events-none absolute z-[1] overflow-hidden"
      style={rectStyle(WINDOW_VIEWPORT)}
      aria-hidden="true"
    >
      <div
        className="absolute inset-[-8px] transition-transform duration-300 ease-out"
        style={{
          transform: "translate3d(calc(var(--room-px, 0) * -4.5px), calc(var(--room-py, 0) * -3px), 0)",
        }}
      >
        <svg viewBox="0 0 200 320" preserveAspectRatio="xMidYMid slice" className="block h-full w-full">
          <defs>
            <linearGradient id="room-stage-sky" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor={sky.top} />
              <stop offset="56%" stopColor={sky.mid} />
              <stop offset="100%" stopColor={sky.bottom} />
            </linearGradient>
            <radialGradient id="room-celestial-glow" cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor={sky.night ? "#f8eed6" : "#fff9e8"} stopOpacity={sky.night ? "0.42" : "0.68"} />
              <stop offset="55%" stopColor={sky.night ? "#d6e5ee" : "#fce8c7"} stopOpacity={sky.night ? "0.12" : "0.24"} />
              <stop offset="100%" stopColor="#ffffff" stopOpacity="0" />
            </radialGradient>
          </defs>

          {/* 渐变天空 */}
          <rect x="0" y="0" width="200" height="320" fill="url(#room-stage-sky)" />

          {/* 天体：夜晚弯月与星点 / 白昼柔光日晕 */}
          {sky.night ? (
            <g>
              <circle cx="144" cy="68" r="34" fill="url(#room-celestial-glow)" />
              {/* 柔和弯月 */}
              <path
                d="M148 53 A14 14 0 1 0 158 74 A11 11 0 1 1 148 53 Z"
                fill="#f7edd6"
                opacity="0.92"
              />
              {/* 星点 */}
              <circle cx="48" cy="48" r="1.5" fill="#fbf6ee" className="room-star-1" />
              <circle cx="84" cy="72" r="1.2" fill="#fbf6ee" opacity="0.72" />
              <circle cx="122" cy="40" r="1.4" fill="#fbf6ee" className="room-star-2" />
              <circle cx="62" cy="96" r="1.1" fill="#fbf6ee" opacity="0.6" />
              <circle cx="170" cy="106" r="1.3" fill="#fbf6ee" className="room-star-1" />
              <circle cx="38" cy="128" r="1.1" fill="#fbf6ee" opacity="0.55" />
              <circle cx="126" cy="120" r="1.2" fill="#fbf6ee" className="room-star-2" />
            </g>
          ) : (
            <g>
              <circle cx="148" cy="74" r="48" fill="url(#room-celestial-glow)" />
              {weather !== "rain" ? (
                <circle
                  cx="148"
                  cy="74"
                  r="14"
                  fill="#fffaf0"
                  opacity={timeOfDay === "dusk" || timeOfDay === "dawn" ? 0.72 : 0.58}
                />
              ) : null}
            </g>
          )}

          {/* 缓慢飘动的云影（非雨天时显现） */}
          {weather !== "rain" ? (
            <g opacity={sky.night ? 0.16 : 0.48} className="room-cloud-drift">
              <ellipse cx="64" cy="84" rx="34" ry="9" fill="#fbf6ee" />
              <ellipse cx="82" cy="80" rx="22" ry="7" fill="#fbf6ee" />
              <ellipse cx="142" cy="138" rx="38" ry="8" fill="#fbf6ee" opacity="0.75" />
            </g>
          ) : null}

          {/* 远景：远海或淡彩远山 */}
          {weather === "sea" ? (
            <g>
              <rect x="0" y="216" width="200" height="104" fill={sky.seaFill} opacity={sky.night ? 0.85 : 0.68} />
              <line x1="0" y1="216" x2="200" y2="216" stroke="#fbf6ee" strokeOpacity={sky.night ? 0.24 : 0.45} strokeWidth="1.2" />
              <g className="room-sea-shimmer" stroke="#fbf6ee" strokeLinecap="round" fill="none">
                <path d="M22 232 Q48 228 74 232 T126 232 T178 232" strokeWidth="1.4" opacity={sky.night ? 0.28 : 0.52} />
                <path d="M10 250 Q42 246 76 250 T140 250 T192 250" strokeWidth="1.2" opacity={sky.night ? 0.22 : 0.4} />
                <path d="M32 270 Q68 266 104 270 T172 270" strokeWidth="1.1" opacity={sky.night ? 0.18 : 0.34} />
              </g>
            </g>
          ) : (
            <g>
              <path
                d="M0 248 Q44 222 92 238 T176 226 L200 232 L200 320 L0 320 Z"
                fill={sky.hillFar}
                opacity={sky.night ? 0.82 : 0.48}
              />
              <path
                d="M0 266 Q58 248 118 262 T200 252 L200 320 L0 320 Z"
                fill={sky.hillNear}
                opacity={sky.night ? 0.88 : 0.56}
              />
            </g>
          )}

          {/* 雨天雾气与细密斜雨丝 */}
          {weather === "rain" ? (
            <g>
              <rect x="0" y="0" width="200" height="320" fill={sky.night ? "#0f1922" : "#6c808f"} opacity="0.18" />
              <g
                stroke="#f4f8fa"
                strokeWidth="1.15"
                strokeLinecap="round"
                opacity={sky.night ? 0.46 : 0.65}
                className="room-rain-1"
              >
                <line x1="28" y1="10" x2="16" y2="54" />
                <line x1="68" y1="36" x2="56" y2="82" />
                <line x1="114" y1="18" x2="102" y2="62" />
                <line x1="158" y1="42" x2="146" y2="88" />
                <line x1="42" y1="128" x2="30" y2="174" />
                <line x1="94" y1="146" x2="82" y2="192" />
                <line x1="146" y1="132" x2="134" y2="178" />
                <line x1="184" y1="164" x2="172" y2="210" />
                <line x1="64" y1="224" x2="52" y2="268" />
                <line x1="128" y1="234" x2="116" y2="278" />
              </g>
              <g
                stroke="#e8f1f5"
                strokeWidth="1"
                strokeLinecap="round"
                opacity={sky.night ? 0.34 : 0.5}
                className="room-rain-2"
              >
                <line x1="48" y1="-8" x2="36" y2="34" />
                <line x1="92" y1="62" x2="80" y2="104" />
                <line x1="138" y1="8" x2="126" y2="50" />
                <line x1="176" y1="78" x2="164" y2="120" />
                <line x1="24" y1="168" x2="12" y2="210" />
                <line x1="76" y1="188" x2="64" y2="230" />
                <line x1="162" y1="196" x2="150" y2="238" />
              </g>
            </g>
          ) : null}

          {/* 开窗时的一道微弱通透折光 */}
          {windowOpen ? (
            <polygon points="104,0 132,0 118,320 92,320" fill="#fffdf7" opacity={sky.night ? 0.08 : 0.16} />
          ) : null}
        </svg>
      </div>
    </div>
  );
}

/** Layer 3：物件微动态叠加层（窗风、唱片转动与音符、鱼缸小鱼与冒泡、盖被星光） */
function InteractiveEffectsLayer({
  env,
  live,
  feedback,
}: {
  env: RoomEnvState;
  live: RoomLiveView;
  feedback: RoomFeedbackBubble | null;
}) {
  const showBreeze = env.windowOpen || env.weather === "breeze" || feedback?.animation === "breeze";
  const showFeedBurst = live.fishFedRecently || feedback?.animation === "bubbles";

  return (
    <div className="pointer-events-none absolute inset-0 z-[3] overflow-hidden" aria-hidden="true">
      {/* 1. 开窗/微风时的细微气流丝 */}
      {showBreeze ? (
        <svg
          viewBox="0 0 260 220"
          className="absolute left-[11%] top-[16%] h-[34%] w-[24%] overflow-visible"
        >
          <path
            d="M12 64 C58 50, 96 76, 152 60 C172 54, 184 44, 178 36"
            fill="none"
            stroke="#fbf6ee"
            strokeWidth="1.8"
            strokeLinecap="round"
            opacity={env.windowOpen ? 0.62 : 0.34}
            className="room-breeze-1"
          />
          <path
            d="M24 128 C78 114, 124 140, 188 122"
            fill="none"
            stroke="#fbf6ee"
            strokeWidth="1.4"
            strokeLinecap="round"
            opacity={env.windowOpen ? 0.48 : 0.25}
            className="room-breeze-2"
          />
        </svg>
      ) : null}

      {/* 2. 唱片机运转时的黑胶微光泽与飘浮音符 */}
      {env.recordPlaying ? (
        <>
          <div
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{
              left: `${VINYL_PLATTER_CENTER.x}%`,
              top: `${VINYL_PLATTER_CENTER.y}%`,
              width: "7.8%",
              height: "4.0%",
            }}
          >
            <div
              className="room-vinyl-spin h-full w-full rounded-full opacity-55"
              style={{
                background:
                  "conic-gradient(from 0deg, transparent 0deg, rgba(251,246,238,0.55) 28deg, transparent 62deg, transparent 180deg, rgba(251,246,238,0.38) 208deg, transparent 242deg)",
              }}
            />
          </div>
          <div
            className="absolute select-none font-serif text-gold"
            style={{ left: "58.2%", top: "42.5%" }}
          >
            <span className="room-note-1 inline-block text-[14px]">♫</span>
            <span className="room-note-2 ml-1.5 inline-block text-[11px] opacity-80">♪</span>
          </div>
        </>
      ) : null}

      {/* 3. 玻璃鱼缸内的小鱼游动与持续冒泡 */}
      <div className="absolute overflow-hidden" style={rectStyle(TANK_WATER_BOX)}>
        <svg viewBox="0 0 120 74" className="block h-full w-full">
          {/* 轻柔水面反光 */}
          <path
            d="M4 7 Q30 4 60 7 T116 7"
            fill="none"
            stroke="#fbf6ee"
            strokeWidth="1.2"
            opacity="0.45"
            className="room-sea-shimmer"
          />

          {/* 游动小珊瑚鱼 */}
          <g className="room-fish-swim">
            <ellipse cx="0" cy="0" rx="7.5" ry="4.1" fill="#d47255" stroke="#7c412f" strokeWidth="0.9" />
            <path d="M6.5 0 L13 -4.2 Q11 0 13 4.2 Z" fill="#cf7257" opacity="0.9" />
            <path d="M-1 -3.6 Q1 -6.5 3.2 -3.4" fill="#df886d" opacity="0.85" />
            <circle cx="-3.6" cy="-0.8" r="1" fill="#2f2a24" />
            <circle cx="-3.9" cy="-1.1" r="0.35" fill="#fbf6ee" />
          </g>

          {/* 日常慢升泡泡 */}
          <circle cx="32" cy="54" r="1.8" fill="#fbf6ee" fillOpacity="0.65" stroke="#5f827b" strokeWidth="0.5" className="room-bubble-1" />
          <circle cx="88" cy="58" r="1.4" fill="#fbf6ee" fillOpacity="0.6" stroke="#5f827b" strokeWidth="0.45" className="room-bubble-2" />
          <circle cx="62" cy="60" r="1.2" fill="#fbf6ee" fillOpacity="0.55" className="room-bubble-3" />

          {/* 刚喂食时的欢快泡泡簇与下沉鱼食 */}
          {showFeedBurst ? (
            <g>
              <circle cx="48" cy="52" r="2.2" fill="#fbf6ee" fillOpacity="0.85" stroke="#5f827b" strokeWidth="0.5" className="room-bubble-fast-1" />
              <circle cx="56" cy="48" r="1.7" fill="#fbf6ee" fillOpacity="0.8" className="room-bubble-fast-2" />
              <circle cx="72" cy="50" r="2.0" fill="#fbf6ee" fillOpacity="0.82" className="room-bubble-fast-3" />
              <circle cx="42" cy="14" r="1.1" fill="#b8924b" opacity="0.85" className="room-food-drop" />
              <circle cx="58" cy="12" r="1.0" fill="#b8924b" opacity="0.8" className="room-food-drop" />
              <circle cx="68" cy="15" r="1.1" fill="#b8924b" opacity="0.75" className="room-food-drop" />
            </g>
          ) : null}
        </svg>
      </div>

      {/* 4. 刚轻盖过被子时的暖色小星点 */}
      {live.tuckedRecently ? (
        <div
          className="absolute text-[11px] text-paper-light/85"
          style={{ left: "83.5%", top: "77.5%" }}
        >
          <span className="room-star-1 inline-block drop-shadow-sm">✦</span>
        </div>
      ) : null}
    </div>
  );
}

/** Layer 3b：书桌留物、便利贴与她的手写回条角标 */
function DeskArtifactsLayer({
  desk,
  unreadDeskReplies,
}: {
  desk: RoomDeskState;
  unreadDeskReplies: number;
}) {
  const visibleItems = desk.items.slice(-3);
  const hasWaitingNote = desk.notes.some((n) => n.status === "waiting");
  const hasAnyReply = desk.replies.length > 0;

  return (
    <div className="pointer-events-none absolute inset-0 z-[3] overflow-hidden" aria-hidden="true">
      {/* 桌面摆放的小物（最多 3 件） */}
      {visibleItems.map((item, idx) => {
        const slot = STAGE_SLOTS.deskGifts[idx] ?? STAGE_SLOTS.deskGifts[0];
        const waiting = item.status === "waiting";
        return (
          <div
            key={item.id}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
          >
            {waiting ? (
              <span className="absolute inset-[-4px] rounded-full bg-gold/25 blur-[5px]" />
            ) : null}
            <DeskItemSvg
              catalogId={item.catalogId}
              noticed={!waiting}
              className="relative h-6 w-6 drop-shadow-[0_2px_3px_rgba(47,42,36,0.22)] sm:h-7 sm:w-7"
            />
          </div>
        );
      })}

      {/* 桌角便利贴 / 她的手写回条提示 */}
      {unreadDeskReplies > 0 ? (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${STAGE_SLOTS.deskNote.x}%`, top: `${STAGE_SLOTS.deskNote.y}%` }}
        >
          <div className="soft-pulse flex items-center gap-1 rounded-md border border-coral/75 bg-[#fff8ef] px-1.5 py-0.5 shadow-sm -rotate-3">
            <span className="h-1.5 w-1.5 rounded-full bg-coral" />
            <span className="serif text-[9.5px] font-medium text-coral-deep">回条</span>
          </div>
        </div>
      ) : hasWaitingNote ? (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{ left: `${STAGE_SLOTS.deskNote.x}%`, top: `${STAGE_SLOTS.deskNote.y}%` }}
        >
          <div className="h-4 w-5 rotate-3 rounded-[3px] border border-[#cbb68c] bg-[#fbf0cf] shadow-[0_2px_5px_rgba(47,42,36,0.18)]" />
        </div>
      ) : hasAnyReply ? (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 opacity-85"
          style={{ left: `${STAGE_SLOTS.deskNote.x}%`, top: `${STAGE_SLOTS.deskNote.y}%` }}
        >
          <div className="h-3.5 w-5 -rotate-2 rounded-[3px] border border-coral/45 bg-[#fffaf2] shadow-sm" />
        </div>
      ) : null}
    </div>
  );
}

/** Layer 3c：时间陈列架纪念物（置物架 / 鱼缸 / 窗台）与软木板剪报微缩图 */
function ShelfKeepsakesLayer({
  shelf,
  unreadKeepsakes,
}: {
  shelf: RoomShelfView;
  unreadKeepsakes: number;
}) {
  const shelfItems = shelf.keepsakes.filter((k) => k.spot === "shelf");
  const tankItems = shelf.keepsakes.filter((k) => k.spot === "tank");
  const windowItems = shelf.keepsakes.filter((k) => k.spot === "window");
  const previewPins = shelf.pins.slice(0, 4);

  return (
    <div className="pointer-events-none absolute inset-0 z-[3] overflow-hidden" aria-hidden="true">
      {/* 置物架纪念物 */}
      {shelfItems.map((item, idx) => {
        const slot = STAGE_SLOTS.shelfKeepsakes[idx];
        if (!slot) return null;
        return (
          <div
            key={item.id}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
          >
            <KeepsakeSvg
              iconKey={item.iconKey}
              className="h-5 w-5 drop-shadow-[0_2px_2px_rgba(47,42,36,0.2)] sm:h-6 sm:w-6"
            />
          </div>
        );
      })}

      {/* 鱼缸底纪念物（贝壳 / 鹅卵石） */}
      {tankItems.map((item, idx) => {
        const slot = STAGE_SLOTS.tankKeepsakes[idx];
        if (!slot) return null;
        return (
          <div
            key={item.id}
            className="absolute -translate-x-1/2 -translate-y-1/2 opacity-90"
            style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
          >
            <KeepsakeSvg iconKey={item.iconKey} className="h-4 w-4 sm:h-5 sm:w-5" />
          </div>
        );
      })}

      {/* 窗台纪念物（小绿植 / 玻璃棱镜） */}
      {windowItems.map((item, idx) => {
        const slot = STAGE_SLOTS.windowKeepsakes[idx];
        if (!slot) return null;
        return (
          <div
            key={item.id}
            className="absolute -translate-x-1/2 -translate-y-1/2"
            style={{ left: `${slot.x}%`, top: `${slot.y}%` }}
          >
            <KeepsakeSvg
              iconKey={item.iconKey}
              className="h-5 w-5 drop-shadow-[0_2px_2px_rgba(47,42,36,0.2)] sm:h-6 sm:w-6"
            />
          </div>
        );
      })}

      {/* 新长出未查看物件的暖金色星点 */}
      {unreadKeepsakes > 0 ? (
        <div className="absolute" style={{ left: "81.2%", top: "16.8%" }}>
          <span className="soft-pulse inline-flex h-4 w-4 items-center justify-center rounded-full bg-[#fffaf0]/95 text-[10px] text-gold shadow-sm">
            ✦
          </span>
        </div>
      ) : null}

      {/* 软木板上的微缩纸片/拍立得 */}
      {previewPins.length > 0 ? (
        <div
          className="absolute grid grid-cols-2 gap-1 p-1.5"
          style={rectStyle(STAGE_SLOTS.corkboard)}
        >
          {previewPins.map((pin, idx) => (
            <div
              key={pin.id}
              className={`h-full w-full rounded-[2px] border shadow-[0_1px_2px_rgba(47,42,36,0.2)] ${
                pin.kind === "photo"
                  ? "border-paper-light bg-[#f8f3ea]"
                  : "border-[#cbb68c] bg-[#fbf0cf]"
              } ${idx % 2 === 0 ? "-rotate-3" : "rotate-2"}`}
            />
          ))}
        </div>
      ) : null}
    </div>
  );
}

/** Layer 4：全局光影氛围层（窗光斜射、昼夜色温、台灯暖光光锥、深夜鱼缸微光） */
function LightingAtmosphereLayer({
  env,
  live,
}: {
  env: RoomEnvState;
  live: RoomLiveView;
}) {
  const sky = SKY_PALETTE[live.timeOfDay];
  const isRain = env.weather === "rain";
  const beamOpacity = isRain
    ? sky.sunbeamOpacity * 0.25
    : env.windowOpen
      ? Math.min(1, sky.sunbeamOpacity * 1.18)
      : sky.sunbeamOpacity;

  const nightWash = sky.night
    ? env.lampOn
      ? "rgba(20, 32, 46, 0.36)"
      : "rgba(14, 24, 36, 0.56)"
    : sky.ambientWash;

  const lampBloomOpacity = sky.night ? 0.95 : live.timeOfDay === "dusk" || live.timeOfDay === "dawn" ? 0.72 : 0.45;

  return (
    <div className="pointer-events-none absolute inset-0 z-[4] overflow-hidden" aria-hidden="true">
      {/* 1. 窗边斜落自然光 / 月光束 */}
      <div
        className="absolute inset-0 transition-opacity duration-700"
        style={{
          opacity: beamOpacity,
          background: `linear-gradient(128deg, ${sky.sunbeamColor} 0%, ${sky.sunbeamColor} 32%, transparent 74%)`,
          clipPath: "polygon(10.5% 13%, 29% 13%, 52% 86%, 12% 80%)",
          mixBlendMode: "screen",
        }}
      />

      {/* 2. 昼夜整体色温 / 夜晚柔暗遮罩 */}
      <div
        className="absolute inset-0 transition-colors duration-700"
        style={{
          backgroundColor: nightWash,
          mixBlendMode: sky.night ? "multiply" : sky.ambientBlend,
        }}
      />

      {/* 3. 台灯点亮：灯罩内发光 + 桌面暖金光斑（closest-side 确保边缘完全自然消散，无硬边界） */}
      <div
        className="absolute inset-0 transition-opacity duration-500"
        style={{
          opacity: env.lampOn ? lampBloomOpacity : 0,
        }}
      >
        {/* 灯罩暖色内透光 */}
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${LAMP_SHADE_CENTER.x}%`,
            top: `${LAMP_SHADE_CENTER.y}%`,
            width: "36%",
            height: "48%",
            background:
              "radial-gradient(ellipse closest-side at center, rgba(255, 226, 158, 0.88) 0%, rgba(246, 194, 108, 0.44) 28%, rgba(246, 194, 108, 0.14) 58%, rgba(246, 194, 108, 0.03) 82%, transparent 100%)",
            mixBlendMode: "screen",
          }}
        />
        {/* 落向书桌与摊开书本的宽柔和光池 */}
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2"
          style={{
            left: `${LAMP_POOL_CENTER.x}%`,
            top: `${LAMP_POOL_CENTER.y}%`,
            width: "66%",
            height: "68%",
            background:
              "radial-gradient(ellipse closest-side at center, rgba(255, 214, 140, 0.44) 0%, rgba(245, 192, 110, 0.20) 40%, rgba(245, 192, 110, 0.06) 72%, transparent 100%)",
            mixBlendMode: "screen",
          }}
        />
      </div>

      {/* 4. 夜晚鱼缸海绿微光 */}
      {sky.night ? (
        <div
          className="absolute -translate-x-1/2 -translate-y-1/2 transition-opacity duration-700"
          style={{
            left: "72.4%",
            top: "52.8%",
            width: "38%",
            height: "44%",
            opacity: env.lampOn ? 0.48 : 0.9,
            background:
              "radial-gradient(ellipse closest-side at center, rgba(136, 198, 190, 0.48) 0%, rgba(105, 166, 158, 0.20) 42%, rgba(105, 166, 158, 0.05) 72%, transparent 100%)",
            mixBlendMode: "screen",
          }}
        />
      ) : null}
    </div>
  );
}

/** 透明无侵入交互热区按钮（平时完全隐身，悬停呈现极轻光晕与小标签） */
function HotspotButton({
  rect,
  label,
  hint,
  labelPos = "top",
  onClick,
}: {
  rect: StageRect;
  label: string;
  hint: string;
  labelPos?: "top" | "bottom";
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={`${label}：${hint}`}
      className="group absolute cursor-pointer rounded-2xl border border-transparent bg-transparent transition duration-250 hover:border-paper-light/30 hover:bg-paper-light/[0.06] hover:shadow-[inset_0_0_24px_rgba(255,250,240,0.28)] focus-visible:border-coral/70 focus-visible:outline-none"
      style={rectStyle(rect)}
    >
      <span
        className={`pointer-events-none absolute left-1/2 z-10 w-max -translate-x-1/2 rounded-full border border-line/85 bg-paper-light/95 px-2.5 py-0.5 text-[11px] text-ink shadow-sm backdrop-blur-sm opacity-0 transition duration-200 group-hover:opacity-100 group-focus-visible:opacity-100 ${
          labelPos === "top" ? "bottom-[calc(100%+6px)]" : "top-[calc(100%+6px)]"
        }`}
      >
        <span className="font-medium">{label}</span>
        <span className="ml-1 text-ink-faint">· {hint}</span>
      </span>
    </button>
  );
}

/** 锚定在头像定位针附近的互动短气泡 + 表情包卡片（自动避让左右与顶部边界） */
function PinAnchoredFeedback({
  feedback,
  live,
}: {
  feedback: RoomFeedbackBubble;
  live: RoomLiveView;
}) {
  const pin = getPinAnchorPoint(live);

  let posStyle: CSSProperties;
  let originClass: string;

  if (pin.x > 64) {
    // 位于右侧（床/鱼缸）：气泡贴着图钉左上方展开，绝不裁切右边界
    posStyle = {
      right: `${Math.min(82, Math.max(4, 100 - pin.x + 4.8))}%`,
      top: `${Math.max(5, pin.y - 23)}%`,
    };
    originClass = "origin-bottom-right";
  } else if (pin.x < 34) {
    // 位于左侧（窗/书桌左侧）：气泡贴着图钉右上方展开，绝不裁切左边界
    posStyle = {
      left: `${Math.min(62, Math.max(4, pin.x + 4.8))}%`,
      top: `${Math.max(5, pin.y - 23)}%`,
    };
    originClass = "origin-bottom-left";
  } else {
    // 居中区域（书桌右角/唱片机）：居中浮在图钉上方
    posStyle = {
      left: `${pin.x}%`,
      top: `${Math.max(5, pin.y - 26)}%`,
      transform: "translateX(-50%)",
    };
    originClass = "origin-bottom";
  }

  return (
    <div
      key={feedback.id}
      className="pointer-events-none absolute z-[7] max-w-[min(320px,78%)]"
      style={posStyle}
    >
      <div
        className={`room-feedback-pop ${originClass} flex items-center gap-2.5 rounded-2xl border border-line/85 bg-paper-light/95 px-3.5 py-2.5 shadow-lg backdrop-blur-md`}
      >
        {feedback.sticker ? (
          <div className="shrink-0">
            <StickerImage
              src={assetUrl(feedback.sticker.url)}
              alt={feedback.sticker.name}
              className="h-12 w-12 object-contain sm:h-14 sm:w-14"
            />
          </div>
        ) : null}
        <p className="text-[12.5px] leading-relaxed text-ink">{feedback.text}</p>
      </div>
    </div>
  );
}

export function RoomScene({
  env,
  live,
  desk,
  unreadDeskReplies,
  shelf,
  unreadKeepsakes,
  feedback,
  onInteract,
}: {
  env: RoomEnvState;
  live: RoomLiveView;
  desk: RoomDeskState;
  unreadDeskReplies: number;
  shelf: RoomShelfView;
  unreadKeepsakes: number;
  feedback: RoomFeedbackBubble | null;
  onInteract: (
    action: "toggle_lamp" | "toggle_window" | "toggle_record" | "feed_fish" | "poke" | "shelf" | "corkboard" | "desk",
  ) => void;
}) {
  const stageRef = useRef<HTMLDivElement | null>(null);
  const sky = SKY_PALETTE[live.timeOfDay];

  const handleMouseMove = useCallback((event: MouseEvent<HTMLDivElement>) => {
    const el = stageRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    const nx = ((event.clientX - rect.left) / rect.width - 0.5) * 2;
    const ny = ((event.clientY - rect.top) / rect.height - 0.5) * 2;
    el.style.setProperty("--room-px", nx.toFixed(3));
    el.style.setProperty("--room-py", ny.toFixed(3));
  }, []);

  const handleMouseLeave = useCallback(() => {
    const el = stageRef.current;
    if (!el) return;
    el.style.setProperty("--room-px", "0");
    el.style.setProperty("--room-py", "0");
  }, []);

  return (
    <div
      ref={stageRef}
      onMouseMove={handleMouseMove}
      onMouseLeave={handleMouseLeave}
      className="relative w-full select-none overflow-hidden rounded-2xl border border-line/75 bg-paper-deep/60 shadow-sm"
      style={{
        aspectRatio: `${STAGE_WIDTH} / ${STAGE_HEIGHT}`,
      }}
      role="region"
      aria-label="她的房间场景舞台"
    >
      {/* Layer 1: 窗外动态天色与天气层（带轻视差） */}
      <WindowSkyLayer timeOfDay={live.timeOfDay} weather={env.weather} windowOpen={env.windowOpen} />

      {/* Layer 2: 3/4 视角精绘房间底图（窗洞透明） */}
      <img
        src={STAGE_IMAGE_SRC}
        alt="她的房间"
        draggable={false}
        className="pointer-events-none relative z-[2] block h-full w-full object-cover"
      />

      {/* Layer 3: 家具物件动态效果层（窗风、黑胶转动、小鱼与冒泡） */}
      <InteractiveEffectsLayer env={env} live={live} feedback={feedback} />

      {/* Layer 3b: 书桌留物、便利贴与回条角标 */}
      <DeskArtifactsLayer desk={desk} unreadDeskReplies={unreadDeskReplies} />

      {/* Layer 3c: 纪念物陈列架与软木板微缩剪报 */}
      <ShelfKeepsakesLayer shelf={shelf} unreadKeepsakes={unreadKeepsakes} />

      {/* Layer 4 (光影): 窗光束、昼夜色温、台灯暖光光锥、深夜鱼缸微光 */}
      <LightingAtmosphereLayer env={env} live={live} />

      {/* Layer 3 (交互热区): 透明无侵入点击层（置于光影之上确保标签清晰） */}
      <div className="absolute inset-0 z-[5]">
        <HotspotButton
          rect={STAGE_HOTSPOTS.window}
          label={env.windowOpen ? "窗开着一条缝" : "飘窗"}
          hint={env.windowOpen ? "点击合上" : "点击开条缝"}
          labelPos="bottom"
          onClick={() => onInteract("toggle_window")}
        />
        {/* 台灯热区放在窗户之后，确保左下重叠区域优先触发开关灯 */}
        <HotspotButton
          rect={STAGE_HOTSPOTS.lamp}
          label={env.lampOn ? "台灯亮着" : "台灯关着"}
          hint={env.lampOn ? "点击关灯" : "点击开灯"}
          labelPos="top"
          onClick={() => onInteract("toggle_lamp")}
        />
        <HotspotButton
          rect={STAGE_HOTSPOTS.desk}
          label={unreadDeskReplies > 0 ? "书桌 · 有新回条" : "书桌一角"}
          hint={unreadDeskReplies > 0 ? "点击查看她的手写回条" : "放点小东西 / 贴便利贴"}
          labelPos="top"
          onClick={() => onInteract("desk")}
        />
        <HotspotButton
          rect={STAGE_HOTSPOTS.shelf}
          label={shelf.keepsakes.length > 0 ? `陈列架 · ${shelf.keepsakes.length} 件纪念物` : "墙面置物架"}
          hint="点击查看纪念物"
          labelPos="bottom"
          onClick={() => onInteract("shelf")}
        />
        <HotspotButton
          rect={STAGE_HOTSPOTS.corkboard}
          label={shelf.pins.length > 0 ? `软木板 · ${shelf.pins.length} 张剪报` : "软木板"}
          hint="钉一句话或一张照片"
          labelPos="bottom"
          onClick={() => onInteract("corkboard")}
        />
        <HotspotButton
          rect={STAGE_HOTSPOTS.record}
          label={env.recordPlaying ? "旧唱片机正在转" : "旧唱片机"}
          hint={env.recordPlaying ? "点击暂停" : "点击放一张唱片"}
          labelPos="top"
          onClick={() => onInteract("toggle_record")}
        />
        <HotspotButton
          rect={STAGE_HOTSPOTS.tank}
          label="小鱼缸"
          hint="点击喂食"
          labelPos="top"
          onClick={() => onInteract("feed_fish")}
        />
      </div>

      {/* Layer 4 (角色位置): 头像定位针 Avatar Presence Pin */}
      <AvatarPresencePin
        live={live}
        nightDim={sky.night && !env.lampOn}
        hideTooltip={Boolean(feedback)}
        onPoke={() => onInteract("poke")}
      />

      {/* Layer 5: 锚定在定位针旁的互动短气泡与表情包 */}
      {feedback ? <PinAnchoredFeedback feedback={feedback} live={live} /> : null}
    </div>
  );
}
