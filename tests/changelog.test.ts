import { describe, expect, it } from "vitest";
import { latestChangelog, parseChangelog } from "../web/src/changelog.js";

const RAW = [
  "# Changelog",
  "",
  "## [Unreleased]",
  "",
  "- 还没发布的东西",
  "",
  "## [0.6.2] - 2026-11-25",
  "",
  "### 新增",
  "",
  "- 阅读标题可以打开原文",
  "",
  "## [0.6.1] - 2026-11-24",
  "",
  "- 版本号单一来源",
  "",
].join("\n");

describe("changelog parsing", () => {
  it("parses sections and dates", () => {
    const entries = parseChangelog(RAW);
    expect(entries.map((entry) => entry.version)).toEqual(["Unreleased", "0.6.2", "0.6.1"]);
    expect(entries[1]).toMatchObject({ version: "0.6.2", date: "2026-11-25" });
    expect(entries[1].body).toContain("阅读标题可以打开原文");
    expect(entries[1].body).not.toContain("0.6.1");
  });

  it("picks the section matching the running version", () => {
    expect(latestChangelog(RAW, "0.6.1")?.body).toContain("版本号单一来源");
  });

  it("falls back to the newest released section when the version is missing", () => {
    expect(latestChangelog(RAW, "9.9.9")?.version).toBe("0.6.2");
  });

  it("does not fall back to Unreleased", () => {
    const raw = "## [Unreleased]\n\n- wip\n";
    expect(latestChangelog(raw, "1.0.0")).toBeNull();
  });

  it("handles CRLF and sections without dates", () => {
    const entries = parseChangelog("## [1.0.0]\r\n\r\n- 第一版\r\n");
    expect(entries).toEqual([{ version: "1.0.0", date: undefined, body: "- 第一版" }]);
  });

  it("returns null for an empty changelog", () => {
    expect(latestChangelog("# Changelog\n", "1.0.0")).toBeNull();
  });
});
