import type { Phase } from "./types.js";
import type { ProviderState } from "./types.js";

export type TrayMode =
  | "normal"
  | "badge"
  | "asleep"
  | "offline"
  | "badge-asleep"
  | "badge-offline";

/** 只取决定菜单栏图标的那几项，方便单测与 App 复用。 */
export interface TrayStatus {
  unread: number;
  own?: { unread?: number };
  rhythm: { phase: Phase };
  provider: { state: ProviderState };
  network?: { available: boolean };
  setupRequired: boolean;
}

/**
 * 菜单栏图标优先级：离线（不能对话）最高，其次睡着，最后才是未读角标。
 * network 缺失时按“可用”处理，避免旧服务端把图标误判为离线。
 */
export function resolveTrayMode(status: TrayStatus | null | undefined, connected = true): TrayMode {
  if (!connected) {
    const unread = Boolean(status && (status.unread > 0 || (status.own?.unread ?? 0) > 0));
    return unread ? "badge-offline" : "offline";
  }
  if (!status) return "normal";
  const unread = status.unread > 0 || (status.own?.unread ?? 0) > 0;
  const offline =
    status.network?.available === false ||
    status.provider.state !== "ok" ||
    status.setupRequired;
  if (offline) return unread ? "badge-offline" : "offline";
  if (status.rhythm.phase === "asleep") return unread ? "badge-asleep" : "asleep";
  return unread ? "badge" : "normal";
}
