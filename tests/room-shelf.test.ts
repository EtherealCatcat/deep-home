import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import Fastify from "fastify";
import { afterEach, describe, expect, it } from "vitest";
import { DEFAULT_CONFIG, ensureLayout, paths as makePaths } from "../src/config.js";
import type { ServerEvent } from "../src/events.js";
import { loadRelationship, saveRelationship } from "../src/relationship.js";
import { syncKeepsakes } from "../src/room/keepsakes.js";
import { registerRoomRoutes } from "../src/room/routes.js";
import {
  addRoomPin,
  countUnreadKeepsakes,
  decodePinImage,
  loadRoomShelf,
  markShelfSeen,
  MAX_PIN_IMAGE_BYTES,
  MAX_ROOM_PINS,
  pinsDir,
  resolvePinFile,
  ShelfValidationError,
  syncRoomKeepsakes,
} from "../src/room/shelf.js";
import { appendCoexistSession } from "../src/room/store.js";
import { DEFAULT_ROOM_SHELF } from "../src/room/types.js";
import { buildStatus } from "../src/status.js";
import { readText } from "../src/store.js";

const tempDirs: string[] = [];

function createTempPaths() {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "deephome-shelf-"));
  tempDirs.push(dir);
  const p = makePaths(dir);
  ensureLayout(p);
  return p;
}

// 1x1 合法 PNG
const VALID_PNG_BASE64 =
  "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=";
const VALID_PNG_DATA_URL = `data:image/png;base64,${VALID_PNG_BASE64}`;

afterEach(() => {
  while (tempDirs.length) {
    const dir = tempDirs.pop()!;
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe("keepsake derivation and idempotency", () => {
  it("unlocks matching keepsakes with real milestone dates and omits unmet ones", () => {
    const { shelf, added } = syncKeepsakes(
      DEFAULT_ROOM_SHELF,
      {
        relationship: {
          firstMet: "2026-11-25",
          daysKnown: 7,
          streak: 3,
          milestones: [
            { date: "2026-11-25", text: "第一次说话" },
            { date: "2026-11-27", text: "第一次写日记" },
          ],
        },
        coexistSessions: [
          { dayKey: "2026-11-28", durationSec: 1800 },
          { dayKey: "2026-11-29", durationSec: 2100 }, // 累计 65 分钟 >= 60
        ],
        noticedGiftDays: [],
        todayKey: "2026-12-01",
      },
      1_700_000_000_000,
    );

    expect(added.map((k) => k.id)).toEqual([
      "first_chat_shell",
      "first_diary_bookmark",
      "week_together_sprout",
      "coexist_1h_mug",
    ]);
    const byId = new Map(shelf.keepsakes.map((k) => [k.id, k]));
    expect(byId.get("first_chat_shell")?.date).toBe("2026-11-25");
    expect(byId.get("first_diary_bookmark")?.date).toBe("2026-11-27");
    expect(byId.get("week_together_sprout")?.date).toBe("2026-12-01");
    expect(byId.get("coexist_1h_mug")?.date).toBe("2026-11-29");
    expect(byId.has("month_together_prism")).toBe(false);
    expect(byId.has("streak_7_stone")).toBe(false);
    expect(byId.has("coexist_5h_candle")).toBe(false);
  });

  it("is idempotent and preserves seen: true across repeated syncs without modifying relationship.json", () => {
    const p = createTempPaths();
    const config = structuredClone(DEFAULT_CONFIG);
    const rel = loadRelationship(p, config);
    rel.firstMet = "2026-11-20";
    rel.milestones = [{ date: "2026-11-20", text: "第一次说话" }];
    saveRelationship(p, rel);
    const relRawBefore = readText(path.join(p.state, "relationship.json"));

    appendCoexistSession(p, {
      id: "cx-1",
      dayKey: "2026-11-22",
      mode: "endless",
      startedAt: 1000,
      endedAt: 3601_000,
      durationSec: 3600,
      completed: false,
      weather: "clear",
      gestures: 0,
      note: "安静待了一小时。",
    });

    const first = syncRoomKeepsakes(p, config);
    expect(first.added.length).toBeGreaterThanOrEqual(2);
    expect(countUnreadKeepsakes(loadRoomShelf(p))).toBe(first.added.length);

    markShelfSeen(p);
    expect(countUnreadKeepsakes(loadRoomShelf(p))).toBe(0);

    const second = syncRoomKeepsakes(p, config);
    expect(second.added).toHaveLength(0);
    expect(loadRoomShelf(p).keepsakes.every((k) => k.seen)).toBe(true);
    expect(readText(path.join(p.state, "relationship.json"))).toBe(relRawBefore);

    const status = buildStatus({ config, paths: p, busy: false, burst: false, burstCount: 0, unread: 0 });
    expect(status.roomUnread).toBe(0);
  });
});

describe("room pinboard CRUD and image security", () => {
  it("supports quote pins CRUD and enforces 140 char & 24 pin limits", async () => {
    const p = createTempPaths();
    const config = structuredClone(DEFAULT_CONFIG);
    const app = Fastify();
    const events: ServerEvent[] = [];
    registerRoomRoutes(app, {
      paths: p,
      getConfig: () => config,
      broadcast: (e) => events.push(e),
    });

    // 超长拒绝
    const tooLong = await app.inject({
      method: "POST",
      url: "/api/room/pins",
      payload: { kind: "quote", text: "字".repeat(141) },
    });
    expect(tooLong.statusCode).toBe(400);

    // 正常新增、修改、删除
    const created = await app.inject({
      method: "POST",
      url: "/api/room/pins",
      payload: { kind: "quote", text: "今天下雨了，窗开了一条缝。", source: "聊天" },
    });
    expect(created.statusCode).toBe(200);
    const pinId = created.json().pin.id as string;

    const patched = await app.inject({
      method: "PATCH",
      url: `/api/room/pins/${pinId}`,
      payload: { text: "下雨天在房间里听唱片。", source: "日记" },
    });
    expect(patched.statusCode).toBe(200);
    expect(patched.json().pin.text).toBe("下雨天在房间里听唱片。");
    expect(patched.json().pin.source).toBe("日记");

    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/room/pins/${pinId}`,
    });
    expect(deleted.statusCode).toBe(200);
    expect(deleted.json().removed).toBe(true);
    expect(loadRoomShelf(p).pins).toHaveLength(0);

    // 上限 24 条
    for (let i = 0; i < MAX_ROOM_PINS; i++) {
      addRoomPin(p, config, { kind: "quote", text: `第 ${i + 1} 条` });
    }
    const overLimit = await app.inject({
      method: "POST",
      url: "/api/room/pins",
      payload: { kind: "quote", text: "第 25 条" },
    });
    expect(overLimit.statusCode).toBe(400);
    expect(events.some((e) => e.type === "room" && e.scope === "shelf")).toBe(true);
    await app.close();
  });

  it("stores valid PNG photo pins, serves them safely, and cleans up files on delete", async () => {
    const p = createTempPaths();
    const config = structuredClone(DEFAULT_CONFIG);
    const app = Fastify();
    registerRoomRoutes(app, {
      paths: p,
      getConfig: () => config,
      broadcast: () => undefined,
    });

    const created = await app.inject({
      method: "POST",
      url: "/api/room/pins",
      payload: { kind: "photo", text: "窗台小景", dataUrl: VALID_PNG_DATA_URL },
    });
    expect(created.statusCode).toBe(200);
    const pin = created.json().pin as { id: string; imageFile: string };
    expect(pin.imageFile).toMatch(/\.png$/);
    const diskPath = path.join(pinsDir(p), pin.imageFile);
    expect(fs.existsSync(diskPath)).toBe(true);

    const fetched = await app.inject({
      method: "GET",
      url: `/api/room/pins/file/${pin.imageFile}`,
    });
    expect(fetched.statusCode).toBe(200);
    expect(fetched.headers["content-type"]).toBe("image/png");

    // 路径穿越被拒绝
    expect(resolvePinFile(p, "../config.json")).toBeNull();
    const traversal = await app.inject({
      method: "GET",
      url: "/api/room/pins/file/..%2Fconfig.json",
    });
    expect(traversal.statusCode).toBe(400);

    // 删除剪报同步清理文件
    const deleted = await app.inject({
      method: "DELETE",
      url: `/api/room/pins/${pin.id}`,
    });
    expect(deleted.statusCode).toBe(200);
    expect(fs.existsSync(diskPath)).toBe(false);
    await app.close();
  });

  it("rejects spoofed magic bytes and oversized > 4MB images", () => {
    const fakePng = `data:image/png;base64,${Buffer.from("not-really-a-png").toString("base64")}`;
    expect(() => decodePinImage(fakePng)).toThrow(ShelfValidationError);

    const oversized = Buffer.alloc(MAX_PIN_IMAGE_BYTES + 64, 0xff);
    oversized[0] = 0x89;
    oversized[1] = 0x50;
    oversized[2] = 0x4e;
    oversized[3] = 0x47;
    const oversizedUrl = `data:image/png;base64,${oversized.toString("base64")}`;
    expect(() => decodePinImage(oversizedUrl)).toThrow(ShelfValidationError);
  });
});
