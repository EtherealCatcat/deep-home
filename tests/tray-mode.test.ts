import { describe, expect, it } from "vitest";
import { resolveTrayMode, type TrayStatus } from "../web/src/tray.js";

function status(over: Partial<TrayStatus> = {}): TrayStatus {
  return {
    unread: 0,
    own: { unread: 0 },
    rhythm: { phase: "awake" },
    provider: { state: "ok" },
    network: { available: true },
    setupRequired: false,
    ...over,
  };
}

describe("resolveTrayMode", () => {
  it.each([
    ["quiet awake", {}, "normal"],
    ["chat unread", { unread: 2 }, "badge"],
    ["own unread", { own: { unread: 1 } }, "badge"],
    ["asleep", { rhythm: { phase: "asleep" } }, "asleep"],
    ["asleep with unread", { rhythm: { phase: "asleep" }, unread: 1 }, "badge-asleep"],
    ["no network", { network: { available: false } }, "offline"],
    ["provider down", { provider: { state: "down" } }, "offline"],
    ["provider auth", { provider: { state: "auth" } }, "offline"],
    ["provider rate limited", { provider: { state: "rate" } }, "offline"],
    ["setup required", { setupRequired: true }, "offline"],
    [
      "offline beats asleep and unread",
      { network: { available: false }, rhythm: { phase: "asleep" }, unread: 3 },
      "badge-offline",
    ],
    ["waking is not asleep", { rhythm: { phase: "waking" }, unread: 1 }, "badge"],
    ["sleepy is not asleep", { rhythm: { phase: "sleepy" }, unread: 1 }, "badge"],
  ] as const)("%s", (_name, over, expected) => {
    expect(resolveTrayMode(status(over as Partial<TrayStatus>))).toBe(expected);
  });

  it("falls back to normal without a status", () => {
    expect(resolveTrayMode(null)).toBe("normal");
  });

  it("treats a missing network field as available", () => {
    const { network: _network, ...legacy } = status();
    expect(resolveTrayMode(legacy as TrayStatus)).toBe("normal");
  });

  it("shows offline when SSE connection to the local server is lost", () => {
    expect(resolveTrayMode(status(), false)).toBe("offline");
    expect(resolveTrayMode(status({ unread: 2 }), false)).toBe("badge-offline");
    expect(resolveTrayMode(null, false)).toBe("offline");
  });
});
