import { assetUrl } from "../../api";
import type { RoomAnchor, RoomEnvState, RoomLiveView, RoomPosture, RoomTimeOfDay } from "../../types";
import { StickerImage } from "../StickerImage";

export interface RoomFeedbackBubble {
  id: number;
  text: string;
  sticker?: { name: string; url: string };
  animation?: "bubbles" | "lamp" | "breeze" | "tuck" | "ripple";
}

const SKY_PALETTE: Record<RoomTimeOfDay, { top: string; bottom: string; wallTint: string; night: boolean }> = {
  dawn: { top: "#d9b9a6", bottom: "#f3dbc8", wallTint: "rgba(232, 198, 175, 0.14)", night: false },
  morning: { top: "#b8d0d6", bottom: "#e8efe9", wallTint: "rgba(255, 250, 240, 0.08)", night: false },
  afternoon: { top: "#c6d7da", bottom: "#f2eadb", wallTint: "rgba(250, 241, 224, 0.1)", night: false },
  dusk: { top: "#b58b7e", bottom: "#e7b99a", wallTint: "rgba(207, 114, 87, 0.12)", night: false },
  night: { top: "#27333b", bottom: "#3b4c56", wallTint: "rgba(38, 48, 56, 0.18)", night: true },
};

const ANCHOR_COORDS: Record<RoomAnchor, { x: number; y: number }> = {
  window: { x: 165, y: 215 },
  desk: { x: 255, y: 298 },
  record: { x: 425, y: 292 },
  tank: { x: 525, y: 270 },
  bed: { x: 660, y: 292 },
  shelf: { x: 445, y: 120 },
};

function CharacterFigure({
  posture,
  anchor,
  onPoke,
}: {
  posture: RoomPosture;
  anchor: RoomAnchor;
  onPoke: () => void;
}) {
  const pos = ANCHOR_COORDS[anchor];

  if (posture === "sleeping") {
    return (
      <g
        transform="translate(658, 292)"
        className="cursor-pointer transition-transform duration-500 hover:scale-[1.03]"
        onClick={onPoke}
      >
        <title>她睡着了，点击轻轻盖被子</title>
        {/* 露在被窝外的圆脑袋 */}
        <circle cx="-38" cy="-10" r="17" fill="#fbf6ee" stroke="#2f2a24" strokeWidth="1.8" />
        {/* 头发与小鲸鱼发卡 */}
        <path d="M-54,-12 C-52,-28 -25,-29 -22,-11 C-30,-16 -44,-16 -54,-12 Z" fill="#3c352d" />
        <path d="M-30,-20 Q-26,-25 -22,-20" fill="none" stroke="#5f827b" strokeWidth="2" strokeLinecap="round" />
        {/* 闭眼 */}
        <path d="M-44,-9 Q-41,-6 -38,-9" fill="none" stroke="#2f2a24" strokeWidth="1.4" strokeLinecap="round" />
        <path d="M-34,-9 Q-31,-6 -28,-9" fill="none" stroke="#2f2a24" strokeWidth="1.4" strokeLinecap="round" />
        {/* 呼吸起伏 Zzz */}
        <text x="-18" y="-26" fontSize="11" fill="#74695d" opacity="0.75" className="animate-pulse">
          z
        </text>
        <text x="-9" y="-34" fontSize="9" fill="#74695d" opacity="0.55" className="animate-pulse">
          z
        </text>
      </g>
    );
  }

  const isSeated =
    posture === "desk_reading" ||
    posture === "desk_doodling" ||
    posture === "desk_tea" ||
    posture === "coexisting" ||
    posture === "waking_bed" ||
    posture === "sleepy_bed" ||
    posture === "bed_curled";

  const isCrouching = posture === "tank_watching";
  const bodyY = isCrouching ? 12 : isSeated ? 2 : 0;

  return (
    <g
      transform={`translate(${pos.x}, ${pos.y})`}
      className="cursor-pointer transition-transform duration-500 hover:scale-[1.03]"
      onClick={onPoke}
    >
      <title>轻戳一下她</title>
      <g className="animate-[pulse_4s_ease-in-out_infinite]" style={{ transformOrigin: "0px 0px" }}>
        {/* 身体 */}
        {posture === "bed_curled" ? (
          <path
            d="M-20,16 Q-22,-6 0,-8 Q22,-6 20,16 Z"
            fill="#cf7257"
            fillOpacity="0.82"
            stroke="#2f2a24"
            strokeWidth="1.8"
          />
        ) : (
          <path
            d={`M-15,${24 + bodyY} L-12,${-2 + bodyY} Q0,${-7 + bodyY} 12,${-2 + bodyY} L15,${24 + bodyY} Z`}
            fill={posture === "coexisting" ? "#5f827b" : "#cf7257"}
            fillOpacity="0.82"
            stroke="#2f2a24"
            strokeWidth="1.8"
            strokeLinejoin="round"
          />
        )}

        {/* 头部 */}
        <circle cx="0" cy={-20 + bodyY} r="17" fill="#fbf6ee" stroke="#2f2a24" strokeWidth="1.8" />
        {/* 头发 */}
        <path
          d={`M-17,${-18 + bodyY} C-17,${-38 + bodyY} 17,${-38 + bodyY} 17,${-18 + bodyY} C11,${-25 + bodyY} -11,${-25 + bodyY} -17,${-18 + bodyY} Z`}
          fill="#3c352d"
        />
        {/* 侧边小发夹 */}
        <circle cx="10" cy={-26 + bodyY} r="2.6" fill="#b8924b" />

        {/* 表情 */}
        {posture === "sleepy_bed" || posture === "waking_bed" ? (
          <>
            <line x1="-8" y1={-19 + bodyY} x2="-3" y2={-19 + bodyY} stroke="#2f2a24" strokeWidth="1.6" strokeLinecap="round" />
            <line x1="3" y1={-19 + bodyY} x2="8" y2={-19 + bodyY} stroke="#2f2a24" strokeWidth="1.6" strokeLinecap="round" />
            <circle cx="0" cy={-13 + bodyY} r="1.8" fill="#cf7257" />
          </>
        ) : (
          <>
            <circle cx="-6" cy={-19 + bodyY} r="1.7" fill="#2f2a24" />
            <circle cx="6" cy={-19 + bodyY} r="1.7" fill="#2f2a24" />
            <circle cx="-10" cy={-15 + bodyY} r="2.4" fill="#cf7257" opacity="0.35" />
            <circle cx="10" cy={-15 + bodyY} r="2.4" fill="#cf7257" opacity="0.35" />
            <path
              d={
                posture === "bed_curled"
                  ? `M-3,${-13 + bodyY} Q0,${-15 + bodyY} 3,${-13 + bodyY}`
                  : `M-3,${-14 + bodyY} Q0,${-11 + bodyY} 3,${-14 + bodyY}`
              }
              fill="none"
              stroke="#2f2a24"
              strokeWidth="1.4"
              strokeLinecap="round"
            />
          </>
        )}

        {/* 姿态小道具 */}
        {posture === "desk_tea" ? (
          <g transform={`translate(18, ${8 + bodyY})`}>
            <rect x="-5" y="-5" width="10" height="9" rx="2" fill="#fbf6ee" stroke="#2f2a24" strokeWidth="1.4" />
            <path d="M-2,-9 Q0,-13 2,-9" fill="none" stroke="#a39484" strokeWidth="1.2" strokeLinecap="round" />
          </g>
        ) : null}
        {posture === "record_vibe" ? (
          <text x="16" y={-28 + bodyY} fontSize="13" fill="#b8924b">
            ♪
          </text>
        ) : null}
      </g>
    </g>
  );
}

export function RoomScene({
  env,
  live,
  feedback,
  onInteract,
}: {
  env: RoomEnvState;
  live: RoomLiveView;
  feedback: RoomFeedbackBubble | null;
  onInteract: (action: "toggle_lamp" | "toggle_window" | "toggle_record" | "feed_fish" | "poke" | "shelf") => void;
}) {
  const sky = SKY_PALETTE[live.timeOfDay];
  const anchorPos = ANCHOR_COORDS[live.anchor];
  const bubbleX = Math.min(620, Math.max(180, anchorPos.x));
  const bubbleY = Math.max(66, anchorPos.y - 88);

  return (
    <div className="relative overflow-hidden rounded-2xl border border-line/70 bg-paper-light/70 shadow-sm">
      <svg viewBox="0 0 800 480" className="block h-auto w-full select-none" role="img" aria-label="她的房间">
        <defs>
          <linearGradient id="room-sky" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor={sky.top} />
            <stop offset="100%" stopColor={sky.bottom} />
          </linearGradient>
          <radialGradient id="lamp-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#f5c97b" stopOpacity="0.48" />
            <stop offset="60%" stopColor="#f5c97b" stopOpacity="0.16" />
            <stop offset="100%" stopColor="#f5c97b" stopOpacity="0" />
          </radialGradient>
          <radialGradient id="tank-glow" cx="50%" cy="50%" r="50%">
            <stop offset="0%" stopColor="#7db2ab" stopOpacity="0.36" />
            <stop offset="100%" stopColor="#7db2ab" stopOpacity="0" />
          </radialGradient>
          <clipPath id="window-pane-clip">
            <rect x="86" y="74" width="148" height="156" rx="8" />
          </clipPath>
        </defs>

        {/* 1. 墙面与地板 */}
        <rect x="0" y="0" width="800" height="334" fill="#f5ede0" />
        <rect x="0" y="0" width="800" height="334" fill={sky.wallTint} />
        <rect x="0" y="334" width="800" height="146" fill="#e5d5bf" />
        <line x1="0" y1="334" x2="800" y2="334" stroke="#c8b49b" strokeWidth="2" />
        {/* 地板木纹 */}
        <line x1="0" y1="376" x2="800" y2="376" stroke="#d5c2aa" strokeWidth="1" />
        <line x1="0" y1="422" x2="800" y2="422" stroke="#d5c2aa" strokeWidth="1" />
        <line x1="180" y1="334" x2="150" y2="480" stroke="#d5c2aa" strokeWidth="1" opacity="0.6" />
        <line x1="420" y1="334" x2="430" y2="480" stroke="#d5c2aa" strokeWidth="1" opacity="0.6" />
        <line x1="640" y1="334" x2="670" y2="480" stroke="#d5c2aa" strokeWidth="1" opacity="0.6" />

        {/* 2. 窗外天色层（锚点：window） */}
        <g clipPath="url(#window-pane-clip)">
          <rect x="86" y="74" width="148" height="156" fill="url(#room-sky)" />
          {sky.night ? (
            <>
              <circle cx="195" cy="106" r="11" fill="#f6ebd2" opacity="0.9" />
              <circle cx="122" cy="100" r="1.6" fill="#fbf6ee" opacity="0.85" />
              <circle cx="148" cy="122" r="1.2" fill="#fbf6ee" opacity="0.7" />
              <circle cx="176" cy="94" r="1.4" fill="#fbf6ee" opacity="0.75" />
            </>
          ) : (
            <circle cx="192" cy="108" r="14" fill="#fbf6ee" opacity="0.65" />
          )}

          {env.weather === "sea" ? (
            <g opacity="0.75">
              <rect x="86" y="182" width="148" height="48" fill="#5f827b" opacity="0.55" />
              <path d="M92,194 Q112,190 132,194 T172,194 T212,194" fill="none" stroke="#fbf6ee" strokeWidth="1.3" opacity="0.65" />
              <path d="M98,208 Q118,204 138,208 T178,208 T218,208" fill="none" stroke="#fbf6ee" strokeWidth="1.2" opacity="0.5" />
            </g>
          ) : (
            <path d="M86,210 Q135,190 175,204 T234,196 L234,230 L86,230 Z" fill="#5f827b" opacity="0.35" />
          )}

          {env.weather === "rain" ? (
            <g stroke="#fbf6ee" strokeWidth="1.3" strokeLinecap="round" opacity="0.7" className="animate-pulse">
              <line x1="108" y1="88" x2="100" y2="112" />
              <line x1="136" y1="108" x2="128" y2="134" />
              <line x1="168" y1="92" x2="160" y2="118" />
              <line x1="202" y1="116" x2="194" y2="142" />
              <line x1="122" y1="152" x2="114" y2="178" />
              <line x1="184" y1="156" x2="176" y2="182" />
            </g>
          ) : null}
        </g>

        {/* 窗框与窗帘 */}
        <g
          className="cursor-pointer group"
          onClick={() => onInteract("toggle_window")}
        >
          <title>{env.windowOpen ? "窗开着一条缝（点击合上）" : "窗关着（点击开一条缝）"}</title>
          <rect
            x="82"
            y="70"
            width="156"
            height="164"
            rx="10"
            fill="none"
            stroke="#6e5a47"
            strokeWidth="5"
            className="transition-colors group-hover:stroke-coral"
          />
          <line x1="160" y1="72" x2="160" y2="232" stroke="#6e5a47" strokeWidth="3" />
          <line x1="84" y1="152" x2="236" y2="152" stroke="#6e5a47" strokeWidth="3" />
          {/* 窗缝提示 */}
          {env.windowOpen ? (
            <rect x="163" y="76" width="16" height="152" fill="#fbf6ee" opacity="0.18" />
          ) : null}
          {/* 两侧布帘 */}
          <path
            d={env.windowOpen || env.weather === "breeze" ? "M78,68 Q98,140 84,236 L74,236 L74,68 Z" : "M78,68 L96,68 L92,236 L74,236 Z"}
            fill="#e6d6c3"
            stroke="#9b8772"
            strokeWidth="1.5"
          />
          <path
            d={env.windowOpen || env.weather === "breeze" ? "M242,68 Q222,140 236,236 L246,236 L246,68 Z" : "M242,68 L224,68 L228,236 L246,236 Z"}
            fill="#e6d6c3"
            stroke="#9b8772"
            strokeWidth="1.5"
          />
        </g>

        {/* 3. 墙面置物架占位（锚点：shelf，P3 扩展） */}
        <g
          className="cursor-pointer group"
          onClick={() => onInteract("shelf")}
        >
          <title>墙面置物架（以后会放她捡来的纪念品）</title>
          <rect x="360" y="132" width="170" height="10" rx="4" fill="#b49573" stroke="#6e5a47" strokeWidth="1.6" />
          {/* 素雅小盆栽 */}
          <path d="M384,132 L388,112 L404,112 L408,132 Z" fill="#cf7257" fillOpacity="0.78" stroke="#6e5a47" strokeWidth="1.4" />
          <path d="M396,112 Q390,98 382,102 Q392,106 396,112 Z" fill="#5f827b" stroke="#3f5f59" strokeWidth="1.1" />
          <path d="M396,112 Q404,96 412,102 Q402,107 396,112 Z" fill="#5f827b" stroke="#3f5f59" strokeWidth="1.1" />
          {/* 悬停描边 */}
          <rect
            x="352"
            y="90"
            width="186"
            height="56"
            rx="10"
            fill="transparent"
            stroke="#cf7257"
            strokeWidth="1.2"
            strokeDasharray="4 4"
            opacity="0"
            className="transition-opacity group-hover:opacity-60"
          />
        </g>

        {/* 4. 书桌与台灯（锚点：desk） */}
        <g>
          {/* 桌体 */}
          <rect x="110" y="302" width="210" height="16" rx="5" fill="#b99672" stroke="#6e5a47" strokeWidth="1.8" />
          <rect x="128" y="318" width="12" height="72" rx="3" fill="#9c7a58" stroke="#6e5a47" strokeWidth="1.6" />
          <rect x="290" y="318" width="12" height="72" rx="3" fill="#9c7a58" stroke="#6e5a47" strokeWidth="1.6" />
          {/* 摊开的书 */}
          <path d="M210,302 L226,294 L250,296 L250,302 Z" fill="#fbf6ee" stroke="#6e5a47" strokeWidth="1.3" />
          <path d="M250,302 L250,296 L274,294 L290,302 Z" fill="#f3e8d7" stroke="#6e5a47" strokeWidth="1.3" />
          {/* 台灯热区 */}
          <g className="cursor-pointer group" onClick={() => onInteract("toggle_lamp")}>
            <title>{env.lampOn ? "台灯开着（点击关灯）" : "台灯关着（点击开灯）"}</title>
            <rect x="142" y="294" width="32" height="8" rx="4" fill="#6e5a47" />
            <path d="M158,294 L152,256 L172,246" fill="none" stroke="#6e5a47" strokeWidth="3" strokeLinecap="round" />
            <path
              d="M160,244 L192,244 L184,262 L152,262 Z"
              fill={env.lampOn ? "#e6bd6b" : "#c7b8a3"}
              stroke="#6e5a47"
              strokeWidth="1.6"
              strokeLinejoin="round"
              className="transition-colors group-hover:stroke-coral"
            />
          </g>
        </g>

        {/* 5. 矮柜、旧唱片机与鱼缸 */}
        <g>
          {/* 矮柜 */}
          <rect x="372" y="302" width="214" height="74" rx="8" fill="#c7a987" stroke="#6e5a47" strokeWidth="1.8" />
          <line x1="478" y1="302" x2="478" y2="376" stroke="#6e5a47" strokeWidth="1.5" />
          <circle cx="468" cy="338" r="2.5" fill="#6e5a47" />
          <circle cx="488" cy="338" r="2.5" fill="#6e5a47" />

          {/* 旧唱片机（锚点：record） */}
          <g className="cursor-pointer group" onClick={() => onInteract("toggle_record")}>
            <title>{env.recordPlaying ? "旧唱片机正在转（点击暂停）" : "旧唱片机停着（点击放一张唱片）"}</title>
            <rect
              x="388"
              y="282"
              width="74"
              height="20"
              rx="4"
              fill="#8f6d4f"
              stroke="#4d3a29"
              strokeWidth="1.6"
              className="transition-colors group-hover:stroke-coral"
            />
            <ellipse cx="420" cy="282" rx="22" ry="6" fill="#2f2a24" />
            <ellipse
              cx="420"
              cy="282"
              rx="7"
              ry="2.2"
              fill="#cf7257"
              className={env.recordPlaying ? "animate-pulse" : ""}
            />
            {/* 唱针 */}
            <path
              d={env.recordPlaying ? "M452,276 L434,282" : "M452,276 L456,284"}
              stroke="#d9c9b5"
              strokeWidth="2"
              strokeLinecap="round"
            />
            {env.recordPlaying ? (
              <text x="412" y="266" fontSize="12" fill="#b8924b" className="animate-bounce">
                ♫
              </text>
            ) : null}
          </g>

          {/* 鱼缸（锚点：tank） */}
          <g className="cursor-pointer group" onClick={() => onInteract("feed_fish")}>
            <title>点击给小鱼喂食</title>
            <rect
              x="488"
              y="236"
              width="86"
              height="66"
              rx="10"
              fill="#dceae7"
              fillOpacity="0.88"
              stroke="#5f827b"
              strokeWidth="2.2"
              className="transition-colors group-hover:stroke-coral"
            />
            {/* 水面 */}
            <path d="M490,252 Q512,248 532,252 T572,252 L572,300 L490,300 Z" fill="#5f827b" fillOpacity="0.34" />
            {/* 小鱼 */}
            <g transform="translate(528, 276)">
              <ellipse cx="0" cy="0" rx="9" ry="5" fill="#cf7257" />
              <polygon points="8,0 15,-4 15,4" fill="#cf7257" />
              <circle cx="-4" cy="-1" r="1.2" fill="#2f2a24" />
            </g>
            {/* 泡泡 */}
            <circle cx="514" cy="264" r="2.2" fill="#fbf6ee" opacity="0.85" className="animate-bounce" />
            <circle cx="520" cy="256" r="1.6" fill="#fbf6ee" opacity="0.75" className="animate-pulse" />
            {live.fishFedRecently || feedback?.animation === "bubbles" ? (
              <>
                <circle cx="536" cy="259" r="2.5" fill="#fbf6ee" opacity="0.9" className="animate-ping" />
                <circle cx="545" cy="266" r="1.8" fill="#fbf6ee" opacity="0.85" className="animate-bounce" />
              </>
            ) : null}
          </g>
        </g>

        {/* 6. 床（锚点：bed） */}
        <g>
          {/* 床头板 */}
          <rect x="708" y="242" width="16" height="122" rx="5" fill="#9c7a58" stroke="#6e5a47" strokeWidth="1.8" />
          {/* 床尾板 */}
          <rect x="596" y="286" width="12" height="78" rx="4" fill="#9c7a58" stroke="#6e5a47" strokeWidth="1.8" />
          {/* 床垫与被子 */}
          <rect x="606" y="294" width="104" height="44" rx="8" fill="#fbf6ee" stroke="#6e5a47" strokeWidth="1.8" />
          {/* 枕头 */}
          <rect x="684" y="280" width="24" height="18" rx="7" fill="#f2e9dc" stroke="#8a7763" strokeWidth="1.4" />
          {/* 珊瑚色盖被 */}
          <path
            d="M608,298 Q645,292 678,298 L678,336 L608,336 Z"
            fill="#cf7257"
            fillOpacity="0.65"
            stroke="#8a4b38"
            strokeWidth="1.4"
          />
          {live.tuckedRecently ? (
            <circle cx="642" cy="316" r="3" fill="#fbf6ee" opacity="0.75" />
          ) : null}
        </g>

        {/* 7. 角色姿态层 */}
        <CharacterFigure
          posture={live.posture}
          anchor={live.anchor}
          onPoke={() => onInteract("poke")}
        />

        {/* 8. 灯光氛围层 */}
        {env.lampOn ? (
          <circle cx="172" cy="256" r="165" fill="url(#lamp-glow)" className="pointer-events-none" />
        ) : null}
        {sky.night && !env.lampOn ? (
          <>
            <rect x="0" y="0" width="800" height="480" fill="#182229" opacity="0.34" className="pointer-events-none" />
            <circle cx="531" cy="272" r="95" fill="url(#tank-glow)" className="pointer-events-none" />
          </>
        ) : null}

        {/* 9. 互动气泡与表情包 */}
        {feedback ? (
          <g transform={`translate(${bubbleX}, ${bubbleY})`} className="pointer-events-none">
            <rect
              x="-128"
              y="-44"
              width="256"
              height="42"
              rx="14"
              fill="#fbf6ee"
              fillOpacity="0.96"
              stroke="#d9c9b5"
              strokeWidth="1.5"
            />
            <text
              x="0"
              y="-19"
              textAnchor="middle"
              fontSize="12.5"
              fill="#2f2a24"
            >
              {feedback.text}
            </text>
          </g>
        ) : null}
      </svg>

      {/* 若反馈带有表情包，叠放在气泡旁（利用 HTML img 配合 StickerImage 去白边） */}
      {feedback?.sticker ? (
        <div className="pointer-events-none absolute right-5 top-4 flex items-center gap-2 rounded-2xl border border-line/70 bg-paper-light/95 px-3 py-2 shadow-sm">
          <StickerImage
            src={assetUrl(feedback.sticker.url)}
            alt={feedback.sticker.name}
            className="h-14 w-14 object-contain"
          />
        </div>
      ) : null}
    </div>
  );
}
