export type LeakKind =
  | "xml_tool_call"
  | "dsml_tool_call"
  | "think_tag"
  | "unclosed_tag"
  | "stray_tag"
  | "json_tool_call"
  | "internal_tag";

export interface LeakSanitizeResult {
  /** 净化后的纯文本（保留正常对话正文与换行） */
  text: string;
  /** 是否检测到至少一种泄漏 */
  leaked: boolean;
  /** 命中的去重泄漏类型列表，供调试与测试断言 */
  kinds: LeakKind[];
}

const KNOWN_TOOL_NAMES = new Set([
  "remember",
  "recall",
  "forget",
  "think",
  "remind_add",
  "remind_done",
  "diary_write",
  "web_search",
  "web_read",
  "rss_read",
  "note_read",
  "note_write",
  "tell_owner",
  "sticker_send",
]);

const STEP_PATTERNS: { kind: LeakKind; patterns: RegExp[] }[] = [
  {
    kind: "internal_tag",
    patterns: [
      /<system-reminder\b[^>]*>[\s\S]*?<\/system-reminder>/gi,
      /<此刻>[\s\S]*?<\/此刻>/gi,
      /<内心>[\s\S]*?<\/内心>/gi,
      /<untrusted_web\b[^>]*>[\s\S]*?<\/untrusted_web>/gi,
    ],
  },
  {
    kind: "dsml_tool_call",
    patterns: [
      /<[｜|]DSML[｜|]([a-zA-Z0-9_:-]+)[^>]*>[\s\S]*?(?:<\/[｜|]DSML[｜|]\1\s*>|$)/gi,
      /<\/?[｜|]DSML[｜|][^>]*>/gi,
      /<[｜|]tool▁calls▁begin[｜|]>[\s\S]*?(?:<[｜|]tool▁calls▁end[｜|]>|$)/gi,
      /<[｜|]tool▁call▁begin[｜|]>[\s\S]*?(?:<[｜|]tool▁call▁end[｜|]>|$)/gi,
    ],
  },
  {
    kind: "xml_tool_call",
    patterns: [
      /<(?:[\w.-]+:)?function_calls\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?function_calls>/gi,
      /<(?:[\w.-]+:)?invoke\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?invoke>/gi,
      /<(?:[\w.-]+:)?tool_call\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?tool_call>/gi,
      /<(?:[\w.-]+:)?tool_use\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?tool_use>/gi,
      /<(?:[\w.-]+:)?tool_response\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?tool_response>/gi,
      /<(?:[\w.-]+:)?parameter\b[^>]*>[\s\S]*?<\/(?:[\w.-]+:)?parameter>/gi,
    ],
  },
  {
    kind: "think_tag",
    patterns: [
      /<(?:think|thinking|thought|reasoning|reflection)\b[^>]*>[\s\S]*?<\/(?:think|thinking|thought|reasoning|reflection)>/gi,
    ],
  },
  {
    kind: "unclosed_tag",
    patterns: [
      /<(?:[\w.-]+:)?(?:function_calls|invoke|parameter|tool_call|tool_use|tool_response|think|thinking|thought|reasoning|reflection|system-reminder|untrusted_web)\b[^>]*>[\s\S]*$/gi,
    ],
  },
  {
    kind: "stray_tag",
    patterns: [
      /<\/(?:[\w.-]+:)?(?:function_calls|invoke|parameter|tool_call|tool_use|tool_response|think|thinking|thought|reasoning|reflection|system-reminder|untrusted_web)>/gi,
      /<\/?(?:assistant|system|user|tool)>/gi,
    ],
  },
];

function isJsonToolCallLine(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.startsWith("{") || !trimmed.endsWith("}")) return false;
  try {
    const parsed = JSON.parse(trimmed) as unknown;
    if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) return false;
    const obj = parsed as Record<string, unknown>;
    const toolName =
      typeof obj.name === "string"
        ? obj.name
        : typeof obj.tool === "string"
          ? obj.tool
          : "";
    if (!toolName) return false;
    return (
      "arguments" in obj ||
      "parameters" in obj ||
      "args" in obj ||
      KNOWN_TOOL_NAMES.has(toolName)
    );
  } catch {
    return false;
  }
}

export function sanitizeModelLeaks(raw: string): LeakSanitizeResult {
  let text = raw ?? "";
  const kinds = new Set<LeakKind>();

  for (const step of STEP_PATTERNS) {
    for (const pattern of step.patterns) {
      pattern.lastIndex = 0;
      if (pattern.test(text)) {
        kinds.add(step.kind);
        pattern.lastIndex = 0;
        text = text.replace(pattern, "");
      }
    }
  }

  // Step 7: 裸 JSON 伪工具调用行
  const lines = text.split("\n");
  const keptLines: string[] = [];
  for (const line of lines) {
    if (isJsonToolCallLine(line)) {
      kinds.add("json_tool_call");
      continue;
    }
    keptLines.push(line);
  }
  text = keptLines.join("\n");

  // 收尾空白整理
  text = text.replace(/\n{3,}/g, "\n\n").trim();

  return {
    text,
    leaked: kinds.size > 0,
    kinds: [...kinds],
  };
}

export function stripModelLeaks(raw: string): string {
  return sanitizeModelLeaks(raw).text;
}
