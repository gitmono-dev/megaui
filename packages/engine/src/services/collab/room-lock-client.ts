// megaui-only (BOT-38): Room write-lock client reusing internal-bridge.ts (GC-02 single source of truth).
import {
  createCollabInternalBridge,
  resolveCollabInternalToken,
  resolveCollabInternalUrl,
  type CollabInternalBridgeConfig,
} from "./internal-bridge";

export const DEFAULT_ROOM_LOCK_TIMEOUT_MS = 1_500;
export const DEFAULT_ROOM_LOCK_TTL_MS = 5_000;
const UNCONFIGURED_LEASE_ID = "unconfigured";

export type AcquireRoomLockClientResult =
  | {
      readonly acquired: true;
      readonly skipped?: boolean;
      readonly leaseId: string;
      readonly expiresAt: string;
    }
  | {
      readonly acquired: false;
      readonly status: 400 | 409 | 503;
      readonly code:
        | "DOC_ACTIVE_COLLAB_SESSION"
        | "DOC_WRITE_LOCKED"
        | "BAD_REQUEST"
        | "COLLAB_LOCK_UNAVAILABLE";
      readonly message: string;
    };

export interface ReleaseRoomLockClientResult {
  readonly released: boolean;
  readonly skipped: boolean;
  readonly minBotWriteEpoch?: number;
  readonly evictedRooms?: string[];
}

interface AcquirePayload {
  leaseId?: unknown;
  expiresAt?: unknown;
}

interface VerifyPayload {
  valid?: unknown;
  remainingMs?: unknown;
  expiresAt?: unknown;
}

interface ReleasePayload {
  released?: unknown;
  minBotWriteEpoch?: unknown;
  evictedRooms?: unknown;
}

function getConfigState(config?: CollabInternalBridgeConfig): "configured" | "partial" | "unconfigured" {
  const url = resolveCollabInternalUrl(config);
  const token = resolveCollabInternalToken(config);
  if (url && token) return "configured";
  if (url || token) return "partial";
  return "unconfigured";
}

function sanitizeMessage(message: string | undefined, fallback: string, config?: CollabInternalBridgeConfig): string {
  if (!message) return fallback;
  const token = resolveCollabInternalToken(config);
  if (token && message.includes(token)) return fallback;
  return message;
}

/**
 * Acquire an exclusive per-docId write lock from collab-server.
 * - Bounded 1500ms timeout, single attempt (never retries 409 or transient errors).
 * - Preserves `409 DOC_ACTIVE_COLLAB_SESSION` and `409 DOC_WRITE_LOCKED`.
 * - Strictly fail-closed whenever collab-server is configured (or partially configured)
 *   and unreachable, timed out, or returning 5xx/401/malformed payloads.
 */
export async function acquireRoomLock(
  docId: string,
  ttlMs: number = DEFAULT_ROOM_LOCK_TTL_MS,
  config?: CollabInternalBridgeConfig,
): Promise<AcquireRoomLockClientResult> {
  const configState = getConfigState(config);
  if (configState === "unconfigured") {
    return {
      acquired: true,
      skipped: true,
      leaseId: UNCONFIGURED_LEASE_ID,
      expiresAt: new Date(Date.now() + ttlMs).toISOString(),
    };
  }
  if (configState === "partial") {
    return {
      acquired: false,
      status: 503,
      code: "COLLAB_LOCK_UNAVAILABLE",
      message: "Collab server write-lock bridge is misconfigured",
    };
  }

  const bridge = createCollabInternalBridge(config);
  const res = await bridge.postInternalJson<AcquirePayload>(
    "/internal/room-lock/acquire",
    { docId, ttlMs, leaseId: crypto.randomUUID() },
    { timeoutMs: config?.timeoutMs ?? DEFAULT_ROOM_LOCK_TIMEOUT_MS, maxAttempts: 1 },
  );

  if (
    res.ok &&
    res.data &&
    typeof res.data.leaseId === "string" &&
    res.data.leaseId.length > 0 &&
    typeof res.data.expiresAt === "string" &&
    res.data.expiresAt.length > 0
  ) {
    return {
      acquired: true,
      skipped: false,
      leaseId: res.data.leaseId,
      expiresAt: res.data.expiresAt,
    };
  }

  if (
    res.status === 409 &&
    (res.errorCode === "DOC_ACTIVE_COLLAB_SESSION" || res.errorCode === "DOC_WRITE_LOCKED")
  ) {
    return {
      acquired: false,
      status: 409,
      code: res.errorCode,
      message: sanitizeMessage(
        res.errorMessage,
        res.errorCode === "DOC_ACTIVE_COLLAB_SESSION"
          ? "Document has an active human collaboration session"
          : "Document write lock is currently held",
        config,
      ),
    };
  }

  if (res.status === 400) {
    return {
      acquired: false,
      status: 400,
      code: "BAD_REQUEST",
      message: sanitizeMessage(res.errorMessage, "Invalid room lock request", config),
    };
  }

  return {
    acquired: false,
    status: 503,
    code: "COLLAB_LOCK_UNAVAILABLE",
    message: sanitizeMessage(
      res.errorMessage,
      "Collab server write lock unavailable",
      config,
    ),
  };
}

/**
 * Verify that the caller still owns the lock for `docId` with at least `minRemainingMs` left.
 * - Single bounded attempt (1500ms timeout, no retry).
 * - Returns `true` ONLY when `valid === true && remainingMs >= minRemainingMs`.
 * - Strictly fail-closed on network/timeout/5xx/invalid responses.
 */
export async function verifyRoomLock(
  docId: string,
  leaseId: string,
  minRemainingMs: number,
  config?: CollabInternalBridgeConfig,
): Promise<boolean> {
  const configState = getConfigState(config);
  if (configState === "unconfigured") {
    return leaseId === UNCONFIGURED_LEASE_ID;
  }
  if (configState === "partial") {
    return false;
  }

  const bridge = createCollabInternalBridge(config);
  const res = await bridge.postInternalJson<VerifyPayload>(
    "/internal/room-lock/verify",
    { docId, leaseId, minRemainingMs },
    { timeoutMs: config?.timeoutMs ?? DEFAULT_ROOM_LOCK_TIMEOUT_MS, maxAttempts: 1 },
  );

  if (!res.ok || !res.data) return false;
  return (
    res.data.valid === true &&
    typeof res.data.remainingMs === "number" &&
    Number.isFinite(res.data.remainingMs) &&
    res.data.remainingMs >= minRemainingMs
  );
}

/**
 * Release the write lock for `docId` and optionally advance `minBotWriteEpoch`
 * so collab-server evicts stale-epoch connections.
 * Never throws and never leaks `MEGA_COLLAB_INTERNAL_TOKEN`.
 */
export async function releaseRoomLock(
  docId: string,
  leaseId: string,
  committedBotWriteEpoch?: number,
  config?: CollabInternalBridgeConfig,
): Promise<ReleaseRoomLockClientResult> {
  const configState = getConfigState(config);
  if (configState !== "configured") {
    return { released: false, skipped: true };
  }

  const body: Record<string, unknown> = { docId, leaseId };
  if (committedBotWriteEpoch !== undefined) {
    body.committedBotWriteEpoch = committedBotWriteEpoch;
  }

  const bridge = createCollabInternalBridge(config);
  const res = await bridge.postInternalJson<ReleasePayload>(
    "/internal/room-lock/release",
    body,
    { timeoutMs: config?.timeoutMs ?? DEFAULT_ROOM_LOCK_TIMEOUT_MS, maxAttempts: 1 },
  );

  if (!res.ok || !res.data) {
    return { released: false, skipped: false };
  }

  return {
    released: res.data.released === true,
    skipped: false,
    minBotWriteEpoch:
      typeof res.data.minBotWriteEpoch === "number"
        ? res.data.minBotWriteEpoch
        : undefined,
    evictedRooms: Array.isArray(res.data.evictedRooms)
      ? res.data.evictedRooms.filter((item): item is string => typeof item === "string")
      : undefined,
  };
}
