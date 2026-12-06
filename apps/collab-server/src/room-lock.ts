// BOT-37: Single-instance per-docId write lock & TTL in-flight admission tracker for collab-server.
import type { Hocuspocus } from "@hocuspocus/server";

import { parseRoomName } from "./rooms.js";

export const MIN_LOCK_TTL_MS = 3_000;
export const MAX_LOCK_TTL_MS = 15_000;
export const DEFAULT_LOCK_TTL_MS = 5_000;
export const ADMISSION_TTL_MS = 10_000;

export interface DocWriteLockRecord {
  readonly docId: string;
  readonly leaseId: string;
  readonly expiresAtMs: number;
}

export type AcquireRoomLockResult =
  | {
      readonly ok: true;
      readonly leaseId: string;
      readonly expiresAt: string;
    }
  | {
      readonly ok: false;
      readonly status: 400 | 409;
      readonly code: "BAD_REQUEST" | "DOC_ACTIVE_COLLAB_SESSION" | "DOC_WRITE_LOCKED";
      readonly message: string;
    };

export interface LockInspectableHocuspocus {
  readonly documents: Pick<Hocuspocus["documents"], "entries">;
}

export class DocRoomLockManager {
  private readonly locks = new Map<string, DocWriteLockRecord>();
  private readonly inFlightAdmissions = new Map<string, Map<string, number>>();
  private readonly now: () => number;

  constructor(options: { now?: () => number } = {}) {
    this.now = options.now ?? (() => Date.now());
  }

  private pruneDoc(docId: string, nowMs: number): void {
    const existing = this.locks.get(docId);
    if (existing && existing.expiresAtMs <= nowMs) {
      this.locks.delete(docId);
    }
    const admissions = this.inFlightAdmissions.get(docId);
    if (admissions) {
      for (const [admissionId, expiresAtMs] of admissions.entries()) {
        if (expiresAtMs <= nowMs) {
          admissions.delete(admissionId);
        }
      }
      if (admissions.size === 0) {
        this.inFlightAdmissions.delete(docId);
      }
    }
  }

  beginAdmission(
    docId: string,
    admissionId: string,
  ): { ok: true } | { ok: false; code: "DOC_WRITE_LOCKED" } {
    const nowMs = this.now();
    this.pruneDoc(docId, nowMs);
    if (this.locks.has(docId)) {
      return { ok: false, code: "DOC_WRITE_LOCKED" };
    }
    let map = this.inFlightAdmissions.get(docId);
    if (!map) {
      map = new Map<string, number>();
      this.inFlightAdmissions.set(docId, map);
    }
    map.set(admissionId, nowMs + ADMISSION_TTL_MS);
    return { ok: true };
  }

  endAdmission(docId: string, admissionId: string): void {
    const map = this.inFlightAdmissions.get(docId);
    if (!map) return;
    map.delete(admissionId);
    if (map.size === 0) {
      this.inFlightAdmissions.delete(docId);
    }
  }

  getActiveAdmissionCount(docId: string): number {
    this.pruneDoc(docId, this.now());
    return this.inFlightAdmissions.get(docId)?.size ?? 0;
  }

  hasActiveLock(docId: string): boolean {
    this.pruneDoc(docId, this.now());
    return this.locks.has(docId);
  }

  hasAnyActiveLock(): boolean {
    const nowMs = this.now();
    for (const [docId, lock] of this.locks.entries()) {
      if (lock.expiresAtMs <= nowMs) {
        this.locks.delete(docId);
      } else {
        return true;
      }
    }
    return false;
  }

  acquire(
    input: {
      docId: unknown;
      leaseId: unknown;
      ttlMs?: unknown;
    },
    hocuspocus: LockInspectableHocuspocus,
  ): AcquireRoomLockResult {
    const docId = typeof input.docId === "string" ? input.docId.trim() : "";
    const leaseId = typeof input.leaseId === "string" ? input.leaseId.trim() : "";
    if (!docId || !leaseId) {
      return {
        ok: false,
        status: 400,
        code: "BAD_REQUEST",
        message: "docId and leaseId must be non-empty strings",
      };
    }

    let ttlMs = DEFAULT_LOCK_TTL_MS;
    if (input.ttlMs !== undefined) {
      if (
        typeof input.ttlMs !== "number" ||
        !Number.isInteger(input.ttlMs) ||
        input.ttlMs < MIN_LOCK_TTL_MS ||
        input.ttlMs > MAX_LOCK_TTL_MS
      ) {
        return {
          ok: false,
          status: 400,
          code: "BAD_REQUEST",
          message: `ttlMs must be an integer between ${MIN_LOCK_TTL_MS} and ${MAX_LOCK_TTL_MS}`,
        };
      }
      ttlMs = input.ttlMs;
    }

    const nowMs = this.now();
    this.pruneDoc(docId, nowMs);

    // Reject if ANY epoch room for this docId has live connections or is still resident (unloading debounce).
    for (const [roomName, document] of hocuspocus.documents.entries()) {
      const parsed = parseRoomName(roomName);
      if (!parsed || parsed.kind !== "container" || parsed.containerId !== docId) {
        continue;
      }
      if (document.getConnectionsCount() > 0) {
        return {
          ok: false,
          status: 409,
          code: "DOC_ACTIVE_COLLAB_SESSION",
          message: "Document has active collaborative connections",
        };
      }
      return {
        ok: false,
        status: 409,
        code: "DOC_ACTIVE_COLLAB_SESSION",
        message: "Document room is still resident in collab server",
      };
    }

    // Reject if any non-expired in-flight admission exists for this docId.
    const admissions = this.inFlightAdmissions.get(docId);
    if (admissions && admissions.size > 0) {
      return {
        ok: false,
        status: 409,
        code: "DOC_ACTIVE_COLLAB_SESSION",
        message: "Document has in-flight collaborative admissions",
      };
    }

    // Reject if already write-locked by another active lease.
    if (this.locks.has(docId)) {
      return {
        ok: false,
        status: 409,
        code: "DOC_WRITE_LOCKED",
        message: "Document is already write-locked",
      };
    }

    const expiresAtMs = nowMs + ttlMs;
    this.locks.set(docId, { docId, leaseId, expiresAtMs });
    return {
      ok: true,
      leaseId,
      expiresAt: new Date(expiresAtMs).toISOString(),
    };
  }
}
