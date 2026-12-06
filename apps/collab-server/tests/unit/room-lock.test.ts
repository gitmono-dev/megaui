// BOT-37: Unit tests for DocRoomLockManager & POST /internal/room-lock/acquire.
import { Readable } from "node:stream";
import type { IncomingMessage, ServerResponse } from "node:http";
import type { Hocuspocus } from "@hocuspocus/server";
import { describe, expect, it } from "vitest";

import { handleInternalRequest } from "../../src/internal-api.js";
import { ADMISSION_TTL_MS, DocRoomLockManager } from "../../src/room-lock.js";

const INTERNAL_TOKEN = "bot37-internal-secret-token";

interface FakeDocument {
  getConnectionsCount: () => number;
}

function makeFakeHocuspocus(entries: Array<[string, number]> = []): Hocuspocus {
  const documents = new Map<string, FakeDocument>(
    entries.map(([name, count]) => [name, { getConnectionsCount: () => count }]),
  );
  return { documents } as unknown as Hocuspocus;
}

async function invokeInternalPost(input: {
  path: string;
  body?: unknown;
  authorization?: string;
  hocuspocus?: Hocuspocus;
  roomLocks: DocRoomLockManager;
}): Promise<{ status: number; json: Record<string, unknown> }> {
  const raw = input.body === undefined ? "" : JSON.stringify(input.body);
  const req = Readable.from([Buffer.from(raw, "utf8")]) as unknown as IncomingMessage;
  req.method = "POST";
  req.url = input.path;
  req.headers = input.authorization ? { authorization: input.authorization } : {};

  let status = 200;
  let bodyText = "";
  const res = {
    writeHead(code: number) {
      status = code;
      return this;
    },
    end(chunk?: string | Buffer) {
      if (chunk) bodyText += chunk.toString();
    },
  } as unknown as ServerResponse;

  const handled = await handleInternalRequest(req, res, {
    getToken: () => INTERNAL_TOKEN,
    getHocuspocus: () => input.hocuspocus ?? makeFakeHocuspocus(),
    roomLocks: input.roomLocks,
  });
  expect(handled).toBe(true);
  return { status, json: JSON.parse(bodyText) as Record<string, unknown> };
}

describe("BOT-37 POST /internal/room-lock/acquire & DocRoomLockManager", () => {
  it("rejects missing or invalid Bearer token with 401", async () => {
    const roomLocks = new DocRoomLockManager();
    const missing = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-1", leaseId: "lease-1" },
      roomLocks,
    });
    expect(missing.status).toBe(401);

    const wrong = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-1", leaseId: "lease-1" },
      authorization: "Bearer wrong-token",
      roomLocks,
    });
    expect(wrong.status).toBe(401);
  });

  it("validates docId, leaseId, and ttlMs bounds [3000, 15000]", async () => {
    const roomLocks = new DocRoomLockManager();
    const auth = `Bearer ${INTERNAL_TOKEN}`;

    for (const badBody of [
      { docId: "", leaseId: "lease-1" },
      { docId: "doc-1", leaseId: "   " },
      { docId: "doc-1", leaseId: "lease-1", ttlMs: 2999 },
      { docId: "doc-1", leaseId: "lease-1", ttlMs: 15001 },
      { docId: "doc-1", leaseId: "lease-1", ttlMs: 4500.5 },
    ]) {
      const r = await invokeInternalPost({
        path: "/internal/room-lock/acquire",
        body: badBody,
        authorization: auth,
        roomLocks,
      });
      expect(r.status).toBe(400);
    }
  });

  it("rejects active connections and unloading resident rooms across any epoch with 409 DOC_ACTIVE_COLLAB_SESSION", async () => {
    const roomLocks = new DocRoomLockManager();
    const auth = `Bearer ${INTERNAL_TOKEN}`;

    const activeRes = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-1", leaseId: "lease-1", ttlMs: 5000 },
      authorization: auth,
      hocuspocus: makeFakeHocuspocus([["container:doc:doc-1:e3", 2]]),
      roomLocks,
    });
    expect(activeRes.status).toBe(409);
    expect((activeRes.json.error as { code: string }).code).toBe("DOC_ACTIVE_COLLAB_SESSION");

    // 0 connections but still resident in hocuspocus.documents (unloading debounce)
    const residentRes = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-1", leaseId: "lease-1", ttlMs: 5000 },
      authorization: auth,
      hocuspocus: makeFakeHocuspocus([["container:doc:doc-1", 0]]),
      roomLocks,
    });
    expect(residentRes.status).toBe(409);
    expect((residentRes.json.error as { code: string }).code).toBe("DOC_ACTIVE_COLLAB_SESSION");

    // Unrelated doc room does NOT block doc-1
    const okRes = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-1", leaseId: "lease-1" },
      authorization: auth,
      hocuspocus: makeFakeHocuspocus([["container:doc:doc-other", 3]]),
      roomLocks,
    });
    expect(okRes.status).toBe(200);
    expect((okRes.json.data as { leaseId: string }).leaseId).toBe("lease-1");
  });

  it("blocks acquire during active inFlightAdmissions and lazily expires admissions after 10s TTL", async () => {
    let nowMs = 1_700_000_000_000;
    const roomLocks = new DocRoomLockManager({ now: () => nowMs });
    const auth = `Bearer ${INTERNAL_TOKEN}`;

    expect(roomLocks.beginAdmission("doc-2", "adm-1")).toEqual({ ok: true });
    expect(roomLocks.getActiveAdmissionCount("doc-2")).toBe(1);

    const blocked = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-2", leaseId: "lease-1", ttlMs: 5000 },
      authorization: auth,
      roomLocks,
    });
    expect(blocked.status).toBe(409);
    expect((blocked.json.error as { code: string }).code).toBe("DOC_ACTIVE_COLLAB_SESSION");

    // Advance past 10s admission TTL -> lazily expires
    nowMs += ADMISSION_TTL_MS + 1;
    expect(roomLocks.getActiveAdmissionCount("doc-2")).toBe(0);

    const acquired = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-2", leaseId: "lease-1", ttlMs: 5000 },
      authorization: auth,
      roomLocks,
    });
    expect(acquired.status).toBe(200);
    expect((acquired.json.data as { leaseId: string; expiresAt: string }).leaseId).toBe("lease-1");

    // Second lock while active -> 409 DOC_WRITE_LOCKED
    const conflict = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-2", leaseId: "lease-2", ttlMs: 5000 },
      authorization: auth,
      roomLocks,
    });
    expect(conflict.status).toBe(409);
    expect((conflict.json.error as { code: string }).code).toBe("DOC_WRITE_LOCKED");

    // After lease expires -> new acquire succeeds
    nowMs += 5001;
    const afterExpiry = await invokeInternalPost({
      path: "/internal/room-lock/acquire",
      body: { docId: "doc-2", leaseId: "lease-2", ttlMs: 4000 },
      authorization: auth,
      roomLocks,
    });
    expect(afterExpiry.status).toBe(200);
    expect((afterExpiry.json.data as { leaseId: string }).leaseId).toBe("lease-2");
  });
});
