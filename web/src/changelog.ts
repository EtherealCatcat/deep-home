export interface ChangelogEntry {
  version: string;
  date?: string;
  body: string;
}

const SECTION = /^##\s+\[([^\]]+)\](?:\s*-\s*(.+?))?\s*$/;

export function parseChangelog(raw: string): ChangelogEntry[] {
  const lines = raw.replace(/\r\n?/g, "\n").split("\n");
  const entries: ChangelogEntry[] = [];
  let current: { version: string; date?: string; lines: string[] } | null = null;

  const flush = () => {
    if (!current) return;
    const body = current.lines.join("\n").replace(/^\s*---\s*$/gm, "").trim();
    if (body) {
      entries.push({ version: current.version, date: current.date, body });
    }
    current = null;
  };

  for (const line of lines) {
    const match = SECTION.exec(line);
    if (match) {
      flush();
      current = {
        version: match[1].trim(),
        date: match[2]?.trim() || undefined,
        lines: [],
      };
      continue;
    }
    if (current) current.lines.push(line);
  }
  flush();
  return entries;
}

/** 优先取当前版本的段落；没有时退回最新一个已发布版本，避免开发版本号空档。 */
export function latestChangelog(raw: string, version: string): ChangelogEntry | null {
  const entries = parseChangelog(raw);
  return (
    entries.find((entry) => entry.version === version) ??
    entries.find((entry) => entry.version.toLowerCase() !== "unreleased") ??
    null
  );
}
