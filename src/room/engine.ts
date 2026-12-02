import { zonedParts } from "../time.js";
import type { MoodState, Sticker } from "../types.js";
import type { Phase } from "../rhythm.js";
import { ROUTINE_ACTION_POSTURE, type RoutineSlot } from "../routine.js";
import type {
  CoexistMode,
  RoomAnchor,
  RoomCoexistGesture,
  RoomEnvState,
  RoomInteractAction,
  RoomInteractionResult,
  RoomLiveView,
  RoomPosture,
  RoomTimeOfDay,
  RoomWeather,
} from "./types.js";

const LOW_MOOD_POOL: RoomPosture[] = ["bed_curled", "window_gazing", "tank_watching"];
const AWAKE_POOL: RoomPosture[] = [
  "desk_reading",
  "desk_doodling",
  "desk_tea",
  "tank_watching",
  "window_gazing",
];

const POSTURE_ANCHOR: Record<RoomPosture, RoomAnchor> = {
  sleeping: "bed",
  waking_bed: "bed",
  sleepy_bed: "bed",
  desk_reading: "desk",
  desk_doodling: "desk",
  desk_tea: "desk",
  tank_watching: "tank",
  record_vibe: "record",
  window_gazing: "window",
  bed_curled: "bed",
  coexisting: "desk",
};

const POSTURE_CAPTION: Record<RoomPosture, string> = {
  sleeping: "钻在被窝里睡着了，呼吸很轻",
  waking_bed: "刚醒过来，坐在床边发了会儿呆",
  sleepy_bed: "有点犯困，靠在床头眯着眼睛",
  desk_reading: "在书桌前翻书，书页翻得很慢",
  desk_doodling: "趴在桌边涂涂画画，笔尖沙沙响",
  desk_tea: "在书桌边捧着热茶，发着呆看热气",
  tank_watching: "蹲在鱼缸前面，看小鱼慢吞吞游过去",
  record_vibe: "听着旧唱片，跟着节拍轻轻晃脑袋",
  window_gazing: "靠在窗边看外面的天色",
  bed_curled: "抱着枕头蜷在床上，不太想说话",
  coexisting: "安静坐在书桌另一角，和你一起待着",
};

const WEATHER_LABEL: Record<RoomWeather, string> = {
  clear: "窗外晴朗",
  breeze: "微风轻轻吹过",
  rain: "窗外下着细雨",
  sea: "远处有海浪声",
};

export function resolveTimeOfDay(now: number, timezone: string): RoomTimeOfDay {
  const { hour } = zonedParts(now, timezone);
  if (hour >= 5 && hour < 7) return "dawn";
  if (hour >= 7 && hour < 12) return "morning";
  if (hour >= 12 && hour < 17) return "afternoon";
  if (hour >= 17 && hour < 20) return "dusk";
  return "night";
}

export function resolveMoodTone(mood: MoodState): "bright" | "calm" | "low" {
  if (mood.base >= 62) return "bright";
  if (mood.base >= 44) return "calm";
  return "low";
}

function buildAmbientHint(
  env: RoomEnvState,
  timeOfDay: RoomTimeOfDay,
  tuckedRecently: boolean,
  fishFedRecently: boolean,
): string {
  const parts: string[] = [];
  if (env.lampOn) {
    parts.push("台灯亮着");
  } else if (timeOfDay === "night") {
    parts.push("只剩鱼缸的一点微光");
  } else {
    parts.push("窗边落着自然光");
  }

  if (env.recordPlaying) {
    parts.push("唱片机在慢慢转");
  } else if (fishFedRecently) {
    parts.push("小鱼刚吃饱在吐泡泡");
  } else if (env.windowOpen) {
    parts.push(`${WEATHER_LABEL[env.weather]}，窗开了一道缝`);
  } else {
    parts.push("鱼缸在慢慢冒泡");
  }

  if (tuckedRecently) {
    parts.push("被角刚盖好");
  }
  return parts.join("，");
}

export function deriveLiveView(input: {
  env: RoomEnvState;
  rhythmPhase: Phase;
  mood: MoodState;
  now: number;
  timezone: string;
  routineSlot?: Pick<RoutineSlot, "action" | "status" | "detail"> | null;
}): RoomLiveView {
  const { env, rhythmPhase, mood, now, timezone, routineSlot } = input;
  const timeOfDay = resolveTimeOfDay(now, timezone);
  const moodTone = resolveMoodTone(mood);
  const tuckedRecently = env.lastTuckedAt > 0 && now - env.lastTuckedAt < 30 * 60_000;
  const fishFedRecently = env.lastFishFedAt > 0 && now - env.lastFishFedAt < 20 * 60_000;

  const halfHourBucket = Math.floor(now / (30 * 60_000));
  const dayBucket = Math.floor(now / (24 * 3600_000));
  const seed = Math.abs(dayBucket * 31 + halfHourBucket);

  let posture: RoomPosture;
  let alignedFromRoutine = false;
  if (env.activeSession !== null && rhythmPhase !== "asleep") {
    posture = "coexisting";
  } else if (rhythmPhase === "asleep") {
    posture = "sleeping";
  } else if (rhythmPhase === "waking") {
    posture = "waking_bed";
  } else if (rhythmPhase === "sleepy") {
    posture = "sleepy_bed";
  } else if (moodTone === "low") {
    posture = LOW_MOOD_POOL[halfHourBucket % LOW_MOOD_POOL.length];
  } else if (routineSlot && ROUTINE_ACTION_POSTURE[routineSlot.action]) {
    posture = ROUTINE_ACTION_POSTURE[routineSlot.action];
    alignedFromRoutine = true;
  } else if (env.recordPlaying && seed % 4 !== 0) {
    posture = "record_vibe";
  } else if (env.weather === "rain" && env.windowOpen && seed % 3 !== 0) {
    posture = "window_gazing";
  } else {
    posture = AWAKE_POOL[seed % AWAKE_POOL.length];
  }

  const anchor = POSTURE_ANCHOR[posture];
  const canPoke = rhythmPhase !== "asleep";
  const caption =
    alignedFromRoutine && routineSlot?.status ? routineSlot.status : POSTURE_CAPTION[posture];

  return {
    timeOfDay,
    posture,
    anchor,
    caption,
    ambientHint: buildAmbientHint(env, timeOfDay, tuckedRecently, fishFedRecently),
    rhythmPhase,
    moodTone,
    canPoke,
    tuckedRecently,
    fishFedRecently,
  };
}

function pickStickerForPoke(
  stickers: Sticker[],
  moodTone: "bright" | "calm" | "low",
  posture: RoomPosture,
  now: number,
): { name: string; url: string } | undefined {
  const withFiles = stickers.filter((s) => Boolean(s.file));
  if (!withFiles.length) return undefined;

  const keywords =
    posture === "sleepy_bed" || posture === "waking_bed"
      ? ["困", "迷糊", "抱", "打哈欠"]
      : moodTone === "low"
        ? ["委屈", "抱", "叹气", "发呆"]
        : moodTone === "bright"
          ? ["开心", "喜欢", "点赞", "加油", "比心"]
          : ["发呆", "开心", "害羞", "谢谢", "收到"];

  const matched = withFiles.filter((s) =>
    keywords.some((kw) => s.name.includes(kw) || (s.scene ?? "").includes(kw) || (s.desc ?? "").includes(kw)),
  );
  const pool = matched.length ? matched : withFiles;
  const picked = pool[Math.floor(now / 1000) % pool.length];
  if (!picked.file) return undefined;
  return {
    name: picked.name,
    url: `/stickers/${encodeURIComponent(picked.file.replace(/^\/+/, ""))}`,
  };
}

const VALID_WEATHERS = new Set<RoomWeather>(["clear", "breeze", "rain", "sea"]);

export function applyRoomInteraction(input: {
  env: RoomEnvState;
  action: RoomInteractAction;
  weather?: RoomWeather;
  gesture?: RoomCoexistGesture;
  rhythmPhase: Phase;
  mood: MoodState;
  stickers: Sticker[];
  now: number;
  timezone: string;
}): {
  nextEnv: RoomEnvState;
  feedback: RoomInteractionResult["feedback"];
} {
  const { env, action, weather, gesture, rhythmPhase, mood, stickers, now, timezone } = input;
  const timeOfDay = resolveTimeOfDay(now, timezone);
  const moodTone = resolveMoodTone(mood);
  const nextEnv: RoomEnvState = {
    ...env,
    activeSession: env.activeSession ? { ...env.activeSession } : null,
    updatedAt: now,
  };

  switch (action) {
    case "toggle_lamp": {
      nextEnv.lampOn = !env.lampOn;
      const text = nextEnv.lampOn
        ? "台灯亮起来了，桌面暖了一点"
        : timeOfDay === "night"
          ? "只剩鱼缸的一点蓝光"
          : "把台灯关掉了，房间清爽一些";
      return { nextEnv, feedback: { text, animation: "lamp" } };
    }

    case "toggle_window": {
      nextEnv.windowOpen = !env.windowOpen;
      const text = nextEnv.windowOpen
        ? env.weather === "rain"
          ? "窗开了一道缝，细雨的气息飘进来"
          : "窗推开了一点，空气流动起来了"
        : "把窗轻轻合上了";
      return { nextEnv, feedback: { text, animation: "breeze" } };
    }

    case "set_weather": {
      const nextWeather = weather && VALID_WEATHERS.has(weather) ? weather : env.weather;
      nextEnv.weather = nextWeather;
      const textMap: Record<RoomWeather, string> = {
        clear: "窗外放晴了，光线很干净",
        breeze: "起了一阵微风，窗帘轻轻晃",
        rain: "窗外开始落雨，沙沙地响",
        sea: "仿佛能听见很远的海潮声",
      };
      return { nextEnv, feedback: { text: textMap[nextWeather], animation: "breeze" } };
    }

    case "toggle_record": {
      nextEnv.recordPlaying = !env.recordPlaying;
      const text = nextEnv.recordPlaying
        ? "唱针落下去，旧唱片开始转了"
        : "把唱片机停下来，房间安静了";
      return { nextEnv, feedback: { text, animation: "ripple" } };
    }

    case "feed_fish": {
      const fedRecently = env.lastFishFedAt > 0 && now - env.lastFishFedAt < 20 * 60_000;
      if (fedRecently) {
        return {
          nextEnv: { ...env, updatedAt: now },
          feedback: { text: "小鱼刚才已经吃过啦，正在吐泡泡", animation: "bubbles" },
        };
      }
      nextEnv.lastFishFedAt = now;
      return {
        nextEnv,
        feedback: { text: "撒了一小撮鱼食，小鱼游过来吐泡泡", animation: "bubbles" },
      };
    }

    case "poke": {
      if (rhythmPhase === "asleep") {
        nextEnv.lastTuckedAt = now;
        return {
          nextEnv,
          feedback: { text: "轻轻把被角往上拉了一点，没有吵醒她", animation: "tuck" },
        };
      }
      const inCooldown = env.lastPokeAt > 0 && now - env.lastPokeAt < 5_000;
      nextEnv.lastPokeAt = now;
      const live = deriveLiveView({ env, rhythmPhase, mood, now, timezone });
      if (inCooldown) {
        return {
          nextEnv,
          feedback: { text: "别戳啦，会痒的", animation: "ripple" },
        };
      }
      const sticker = pickStickerForPoke(stickers, moodTone, live.posture, now);
      const text =
        live.posture === "coexisting"
          ? "她偏过头看了你一眼，又继续安安静静待着"
          : moodTone === "low"
            ? "她抬头看了看你，轻轻蹭了一下袖口"
            : moodTone === "bright"
              ? "被戳中啦，她冲你眨了眨眼"
              : "她停下手里的事，朝你这边看了一眼";
      return { nextEnv, feedback: { text, sticker, animation: "ripple" } };
    }

    case "coexist_gesture": {
      if (!nextEnv.activeSession) {
        return {
          nextEnv: env,
          feedback: { text: "先一起坐下来再做这个小动作吧" },
        };
      }
      nextEnv.activeSession.gestures += 1;
      const kind: RoomCoexistGesture = gesture ?? "water";
      const textMap: Record<RoomCoexistGesture, string> = {
        water: "把温水轻轻放在桌角",
        stretch: "一起伸了个懒腰，肩膀松下来了",
        glimpse: "抬头看了她一眼，她刚好也在认真待着",
      };
      return { nextEnv, feedback: { text: textMap[kind], animation: "ripple" } };
    }
  }
}

export function buildCoexistNote(input: {
  mode: CoexistMode;
  durationSec: number;
  completed: boolean;
  weather: RoomWeather;
  gestures: number;
}): string {
  const mins = Math.max(1, Math.round(input.durationSec / 60));
  const weatherWord: Record<RoomWeather, string> = {
    clear: "晴天里",
    breeze: "微风中",
    rain: "雨声里",
    sea: "海潮声里",
  };
  const tail = input.gestures > 0 ? `，期间轻轻互动了 ${input.gestures} 次` : "";
  const status = input.completed && input.mode !== "endless" ? "安稳走完这段时间" : "各自安静待了一会儿";
  return `${weatherWord[input.weather]}一起待了 ${mins} 分钟，${status}${tail}。`;
}
