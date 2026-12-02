import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.js";
import { parseDue, remindersText } from "../src/care.js";
import { formatDateTime } from "../src/time.js";

const config = structuredClone(DEFAULT_CONFIG);
const now = new Date("2026-11-18T02:00:00+08:00").getTime();

describe("reminder parsing", () => {
  it("parses tomorrow morning", () => {
    const due = parseDue("明天 09:00", config, now);
    expect(due).toBe(new Date("2026-11-19T09:00:00+08:00").getTime());
  });

  it("parses relative minutes", () => {
    expect(parseDue("30 分钟后", config, now)).toBe(now + 30 * 60_000);
  });

  it("parses tonight", () => {
    expect(parseDue("今晚 22:30", config, now)).toBe(new Date("2026-11-18T22:30:00+08:00").getTime());
  });

  it("returns null for nonsense", () => {
    expect(parseDue("等我想想", config, now)).toBeNull();
  });
});

describe("remindersText", () => {
  it("includes reminder id, formatted dueAt, text, and care tag", () => {
    const dueAt = new Date("2026-11-18T09:30:00+08:00").getTime();
    const text = remindersText(
      [
        { id: "r-care1", text: "给阳台的绿萝浇水", dueAt, kind: "care", status: "pending", createdAt: now },
        { id: "r-owner2", text: "提醒主人吃药", dueAt, kind: "owner", status: "pending", createdAt: now },
      ],
      config,
    );
    const formatted = formatDateTime(dueAt, config.behavior.timezone);
    expect(text).toBe(`[r-care1] ${formatted} 给阳台的绿萝浇水（自己惦记的）；[r-owner2] ${formatted} 提醒主人吃药`);
  });
});
