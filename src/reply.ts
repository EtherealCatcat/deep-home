import type { AppConfig, ChatMessage, ChatTurnResult, QuoteRef } from "./types.js";
import { sanitizeModelLeaks } from "./leakGuard.js";

export interface GuardResult {
  violation: boolean;
  reasons: string[];
}

const ASSISTANT_PATTERNS: [RegExp, string][] = [
  [/作为(一个)?(AI|人工智能|语言模型|助手)/i, "自称 AI/助手"],
  [/语言模型/, "提到语言模型"],
  [/有什么(可以|能)帮(你|您)/, "客服腔"],
  [/希望(这|以上|我的回答).{0,8}(帮助|有用)/, "客服腔"],
  [/以下(是|为).{0,10}(总结|建议|分析)/, "总结腔"],
  [/首先[，,].{0,40}其次/, "分点说教"],
  [/总的来说|综上所述|需要注意的是/, "总结腔"],
  [/建议你(可以|不妨|试试)/, "建议腔"],
  [/根据(你|您的)(描述|情况)/, "咨询腔"],
  [/我理解你的感受/, "咨询腔"],
  [/当然可以[，,！!]/, "客服腔"],
  [/请问还有(什么|其他)/, "客服腔"],
];

export function cleanReply(raw: string): string {
  let text = sanitizeModelLeaks(raw ?? "").text;
  text = text.replace(/```[\s\S]*?```/g, (block) => block.replace(/```\w*/g, "").trim());
  text = text.replace(/^(鲸鲸|我|她|助手)\s*[:：]\s*/gm, "");
  text = text.replace(/^\s*[-*•]\s+/gm, "");
  text = text.replace(/^\s*>\s?/gm, "");
  text = text.replace(/\*\*(.+?)\*\*/g, "$1");
  text = text.replace(/`([^`]+)`/g, "$1");
  text = text.replace(/[ \t]+\n/g, "\n");
  return text.trim();
}

export function styleGuard(raw: string): GuardResult {
  const reasons: string[] = [];
  for (const [pattern, reason] of ASSISTANT_PATTERNS) {
    if (pattern.test(raw)) reasons.push(reason);
  }
  if (sanitizeModelLeaks(raw).leaked) reasons.push("泄漏工具或思考标签");
  if (/^\s*#{1,3}\s/m.test(raw)) reasons.push("Markdown 标题");
  if (/\*\*.+\*\*/.test(raw)) reasons.push("Markdown 加粗");
  return { violation: reasons.length > 0, reasons: [...new Set(reasons)] };
}

function stripOuterQuotes(text: string): string {
  const pairs: [string, string][] = [
    ["“", "”"],
    ["「", "」"],
    ['"', '"'],
  ];
  for (const [open, close] of pairs) {
    if (text.startsWith(open) && text.endsWith(close) && text.length > 2) {
      return text.slice(1, -1).trim();
    }
  }
  return text;
}

function splitLong(text: string, max: number): string[] {
  if (text.length <= max) return [text];
  const sentences = text.match(/[^。！？!?…\n]+[。！？!?…]?/g) ?? [text];
  const chunks: string[] = [];
  let current = "";
  for (const sentence of sentences) {
    if ((current + sentence).length <= max) {
      current += sentence;
      continue;
    }
    if (current) chunks.push(current.trim());
    if (sentence.length <= max) {
      current = sentence;
    } else {
      const pieces = sentence.match(/[^，、；,;]+[，、；,;]?/g) ?? [sentence];
      let piece = "";
      for (const part of pieces) {
        if ((piece + part).length > max && piece) {
          chunks.push(piece.trim());
          piece = part;
        } else {
          piece += part;
        }
      }
      current = piece;
    }
  }
  if (current.trim()) chunks.push(current.trim());
  return chunks.filter(Boolean);
}

function normalizeQuote(text: string): string {
  return text
    .replace(/\s+/g, "")
    .replace(/[“”"「」『』]/g, "")
    .replace(/^\.{0,3}|\.{0,3}$/g, "")
    .trim();
}

function resolveQuote(text: string, candidates: ChatMessage[]): QuoteRef | undefined {
  const want = normalizeQuote(text).slice(0, 160);
  if (want.length < 2) return undefined;
  for (let i = candidates.length - 1; i >= 0; i--) {
    const message = candidates[i];
    if (message.kind === "silent") continue;
    const body =
      message.kind === "sticker"
        ? `[表情]${message.text}`
        : message.kind === "image"
          ? "[图片]"
          : message.text;
    const have = normalizeQuote(body).slice(0, 160);
    if (!have) continue;
    if (have === want || have.includes(want) || want.includes(have.slice(0, 40))) {
      return {
        id: message.id,
        role: message.role,
        kind: message.kind,
        text: message.text.slice(0, 240),
        ts: message.ts,
      };
    }
  }
  return undefined;
}

export function parseReply(raw: string, config: AppConfig, quoteCandidates: ChatMessage[] = []): ChatTurnResult {
  const text = cleanReply(raw);
  const bubbles: ChatTurnResult["bubbles"] = [];
  let silent = false;
  let pendingQuote: QuoteRef | undefined;
  const lines = text.split(/\n+/);

  const push = (bubble: ChatTurnResult["bubbles"][number]) => {
    if (pendingQuote) {
      bubble.quote = pendingQuote;
      pendingQuote = undefined;
    }
    bubbles.push(bubble);
  };

  for (const rawLine of lines) {
    let line = rawLine.trim();
    if (!line) continue;
    const quoteMark = /^\[引用\]\s*(.+)$/.exec(line);
    if (quoteMark) {
      pendingQuote = resolveQuote(quoteMark[1], quoteCandidates);
      continue;
    }
    if (/^（?\(?不回\)?）?$/.test(line)) {
      silent = true;
      pendingQuote = undefined;
      continue;
    }

    const sticker = /^\[表情[:：]\s*(.+?)\]$/.exec(line);
    if (sticker) {
      push({ kind: "sticker", text: sticker[1].trim() });
      continue;
    }

    const mono = /^（?(?:独白|心里想|心里|想)[:：]\s*([\s\S]+?)\)?）?$/.exec(line);
    if (mono) {
      push({ kind: "monologue", text: stripOuterQuotes(mono[1].trim()) });
      continue;
    }

    line = line.replace(/^\[表情[:：]\s*(.+?)\]/, "[表情:$1]");
    const inlineSticker = /\[表情[:：]\s*(.+?)\]/.exec(line);
    if (inlineSticker && line.replace(inlineSticker[0], "").trim() === "") {
      push({ kind: "sticker", text: inlineSticker[1].trim() });
      continue;
    }

    line = stripOuterQuotes(line);
    if (!line) continue;
    for (const chunk of splitLong(line, 120)) {
      push({ kind: "text", text: chunk });
    }
  }

  if (!bubbles.length && !silent) {
    silent = true;
  }

  const max = Math.max(1, config.behavior.maxBubbles);
  if (bubbles.length > max) {
    const kept = bubbles.slice(0, max);
    const rest = bubbles.slice(max);
    const tail = kept[kept.length - 1];
    if (tail.kind === "text") {
      tail.text = [tail.text, ...rest.map((b) => b.text)].join(" ");
    }
    return { bubbles: kept, silent: false, raw, toolCalls: [] };
  }

  return { bubbles, silent: silent && bubbles.length === 0, raw, toolCalls: [] };
}

export function typingMs(text: string, config: AppConfig): number {
  const cps = Math.max(1, config.behavior.typingCps);
  const base = (text.length / cps) * 1000;
  const jitter = 200 + Math.random() * 500;
  return Math.round(Math.min(9000, Math.max(900, base + jitter)));
}

export function gapMs(): number {
  return Math.round(500 + Math.random() * 1100);
}
