import { describe, expect, it } from "vitest";
import { DEFAULT_CONFIG } from "../src/config.js";
import { buildNow, buildSystem } from "../src/persona.js";
import { defaultRelationship } from "../src/relationship.js";

const config = structuredClone(DEFAULT_CONFIG);
const now = new Date("2026-11-18T12:00:00+08:00").getTime();
function input(activity?: string, kind: "chat" | "own" = "chat") {
  return {
    config,
    kind,
    now,
    rhythm: "醒着",
    mood: { base: 60, dims: {}, updatedAt: now, history: [] },
    todaySummary: "",
    reminders: [],
    relationship: defaultRelationship(config),
    lastOwnerAt: 0,
    todayMessages: 0,
    proactiveToday: 0,
    recalls: [],
    justRemembered: [],
    stickers: [],
    activity,
  };
}

describe("chat prompt", () => {
  it("carries her latest own-time activity into the moment block", () => {
    expect(buildNow(input("刚才看了一篇关于海的文章"))).toContain("【手头】刚才看了一篇关于海的文章");
    expect(buildNow(input())).not.toContain("【手头】");
  });

  it("no longer tells her the room follows what she does", () => {
    const system = buildSystem({ config, kind: "own", memory: "", relationship: defaultRelationship(config), yesterdaySummary: "", persona: "" });
    expect(system).not.toContain("room_do");
    expect(system).not.toContain("## 你所在的地方");
    expect(buildNow(input(undefined, "own"))).not.toContain("【房间】");
  });

  it("includes reminder ids in the 【惦记着】 line of buildNow", () => {
    const base = input();
    const out = buildNow({
      ...base,
      reminders: [
        { id: "r-owner1", text: "给主人发早安", dueAt: now + 60_000, kind: "owner", status: "pending", createdAt: now },
        { id: "r-care2", text: "继续看那本书", dueAt: now + 120_000, kind: "care", status: "pending", createdAt: now },
      ],
    });
    expect(out).toContain("【惦记着】[r-owner1] 给主人发早安（答应过）；[r-care2] 继续看那本书（自己想着）");
  });
});
