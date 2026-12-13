import { describe, expect, it, vi } from "vitest";
import { createCollabInternalBridge } from "./internal-bridge";
import {
  acquireRoomLock,
  releaseRoomLock,
  verifyRoomLock,
} from "./room-lock-client";

const SECRET_TOKEN = "super-secret-collab-token-do-not-leak";
const BASE_URL = "http://collab.internal:4321";

function jsonResponse(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("room-lock-client (BOT-38)", () => {
  it("acquires a lock via /internal/room-lock/acquire with Bearer token and returns lease metadata", async () => {
    const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, {
        data: {
          leaseId: "lease-123",
          expiresAt: "2026-12-06T12:00:05.000Z",
        },
      }),
    );

    const res = await acquireRoomLock("doc-1", 5_000, {
      internalUrl: BASE_URL,
      token: SECRET_TOKEN,
      fetchImpl: fetchMock,
    });

    expect(res).toEqual({
      acquired: true,
      skipped: false,
      leaseId: "lease-123",
      expiresAt: "2026-12-06T12:00:05.000Z",
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(`${BASE_URL}/internal/room-lock/acquire`);
    expect(init?.method).toBe("POST");
    expect((init?.headers as Record<string, string>).Authorization).toBe(
      `Bearer ${SECRET_TOKEN}`,
    );
    expect(JSON.parse(String(init?.body))).toEqual({
      docId: "doc-1",
      ttlMs: 5_000,
      leaseId: expect.stringMatching(/^[a-f\d-]{36}$/),
    });
  });

  it("passes through 409 DOC_ACTIVE_COLLAB_SESSION and 409 DOC_WRITE_LOCKED without retrying", async () => {
    for (const code of ["DOC_ACTIVE_COLLAB_SESSION", "DOC_WRITE_LOCKED"] as const) {
      const fetchMock = vi.fn<typeof fetch>().mockResolvedValue(
        jsonResponse(409, {
          error: { code, message: `conflict: ${code}` },
        }),
      );

      const res = await acquireRoomLock("doc-2", 5_000, {
        internalUrl: BASE_URL,
        token: SECRET_TOKEN,
        fetchImpl: fetchMock,
      });

      expect(res).toEqual({
        acquired: false,
        status: 409,
        code,
        message: `conflict: ${code}`,
      });
      expect(fetchMock).toHaveBeenCalledTimes(1);
    }
  });

  it("fails closed on 5xx, network errors, timeouts, and partial config without leaking token", async () => {
    // 5xx with token accidentally echoed in upstream error message
    const fetch500 = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(503, {
        error: {
          code: "INTERNAL",
          message: `bad upstream with ${SECRET_TOKEN}`,
        },
      }),
    );
    const r500 = await acquireRoomLock("doc-3", 5_000, {
      internalUrl: BASE_URL,
      token: SECRET_TOKEN,
      fetchImpl: fetch500,
    });
    expect(r500.acquired).toBe(false);
    if (!r500.acquired) {
      expect(r500.status).toBe(503);
      expect(r500.code).toBe("COLLAB_LOCK_UNAVAILABLE");
      expect(r500.message).not.toContain(SECRET_TOKEN);
    }
    expect(fetch500).toHaveBeenCalledTimes(1);

    // Network error
    const fetchNet = vi
      .fn<typeof fetch>()
      .mockRejectedValue(new TypeError(`ECONNREFUSED ${SECRET_TOKEN}`));
    const rNet = await acquireRoomLock("doc-3", 5_000, {
      internalUrl: BASE_URL,
      token: SECRET_TOKEN,
      fetchImpl: fetchNet,
    });
    expect(rNet.acquired).toBe(false);
    if (!rNet.acquired) {
      expect(rNet.status).toBe(503);
      expect(rNet.code).toBe("COLLAB_LOCK_UNAVAILABLE");
      expect(rNet.message).not.toContain(SECRET_TOKEN);
    }
    expect(fetchNet).toHaveBeenCalledTimes(1);

    // Timeout abort
    const fetchTimeout = vi.fn<typeof fetch>().mockImplementation(
      (_input, init) =>
        new Promise((_resolve, reject) => {
          init?.signal?.addEventListener("abort", () => {
            const err = new Error("aborted");
            err.name = "AbortError";
            reject(err);
          });
        }),
    );
    const rTimeout = await acquireRoomLock("doc-3", 5_000, {
      internalUrl: BASE_URL,
      token: SECRET_TOKEN,
      timeoutMs: 30,
      fetchImpl: fetchTimeout,
    });
    expect(rTimeout.acquired).toBe(false);
    if (!rTimeout.acquired) {
      expect(rTimeout.status).toBe(503);
      expect(rTimeout.message).not.toContain(SECRET_TOKEN);
    }
    expect(fetchTimeout).toHaveBeenCalledTimes(1);

    // Partial configuration (URL present, token missing) fails closed
    const rPartial = await acquireRoomLock("doc-3", 5_000, {
      env: { MEGA_COLLAB_INTERNAL_URL: BASE_URL },
    });
    expect(rPartial.acquired).toBe(false);
    if (!rPartial.acquired) {
      expect(rPartial.status).toBe(503);
      expect(rPartial.code).toBe("COLLAB_LOCK_UNAVAILABLE");
    }
  });

  it("verifies lock validity strictly requiring valid === true and remainingMs >= minRemainingMs without retrying", async () => {
    const fetchValid = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, {
        data: { valid: true, remainingMs: 1_500, expiresAt: "2026-12-06T12:00:05.000Z" },
      }),
    );
    expect(
      await verifyRoomLock("doc-4", "lease-1", 1_500, {
        internalUrl: BASE_URL,
        token: SECRET_TOKEN,
        fetchImpl: fetchValid,
      }),
    ).toBe(true);
    expect(fetchValid).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchValid.mock.calls[0]?.[1]?.body))).toEqual({
      docId: "doc-4",
      leaseId: "lease-1",
      minRemainingMs: 1_500,
    });

    // Insufficient remainingMs
    const fetchLow = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, {
        data: { valid: true, remainingMs: 1_499, expiresAt: "2026-12-06T12:00:05.000Z" },
      }),
    );
    expect(
      await verifyRoomLock("doc-4", "lease-1", 1_500, {
        internalUrl: BASE_URL,
        token: SECRET_TOKEN,
        fetchImpl: fetchLow,
      }),
    ).toBe(false);

    // valid === false
    const fetchInvalid = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, {
        data: { valid: false, remainingMs: 0, expiresAt: null },
      }),
    );
    expect(
      await verifyRoomLock("doc-4", "lease-1", 1_500, {
        internalUrl: BASE_URL,
        token: SECRET_TOKEN,
        fetchImpl: fetchInvalid,
      }),
    ).toBe(false);

    // 5xx -> fail closed, single attempt
    const fetch500 = vi.fn<typeof fetch>().mockResolvedValue(jsonResponse(500, {}));
    expect(
      await verifyRoomLock("doc-4", "lease-1", 1_500, {
        internalUrl: BASE_URL,
        token: SECRET_TOKEN,
        fetchImpl: fetch500,
      }),
    ).toBe(false);
    expect(fetch500).toHaveBeenCalledTimes(1);
  });

  it("releases lock and forwards committedBotWriteEpoch when provided", async () => {
    const fetchRelease = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, {
        data: {
          released: true,
          minBotWriteEpoch: 3,
          evictedRooms: ["container:doc:doc-5"],
        },
      }),
    );

    const res = await releaseRoomLock("doc-5", "lease-9", 3, {
      internalUrl: BASE_URL,
      token: SECRET_TOKEN,
      fetchImpl: fetchRelease,
    });
    expect(res).toEqual({
      released: true,
      skipped: false,
      minBotWriteEpoch: 3,
      evictedRooms: ["container:doc:doc-5"],
    });
    expect(JSON.parse(String(fetchRelease.mock.calls[0]?.[1]?.body))).toEqual({
      docId: "doc-5",
      leaseId: "lease-9",
      committedBotWriteEpoch: 3,
    });

    // Without committedBotWriteEpoch
    const fetchReleaseNoEpoch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse(200, {
        data: { released: true, minBotWriteEpoch: 1, evictedRooms: [] },
      }),
    );
    await releaseRoomLock("doc-5", "lease-9", undefined, {
      internalUrl: BASE_URL,
      token: SECRET_TOKEN,
      fetchImpl: fetchReleaseNoEpoch,
    });
    expect(JSON.parse(String(fetchReleaseNoEpoch.mock.calls[0]?.[1]?.body))).toEqual({
      docId: "doc-5",
      leaseId: "lease-9",
    });
  });

  it("skips cleanly when collab-server is completely unconfigured and keeps postInternal regression-free", async () => {
    const emptyEnv = { env: {} };
    const acq = await acquireRoomLock("doc-6", 5_000, emptyEnv);
    expect(acq.acquired).toBe(true);
    if (acq.acquired) {
      expect(acq.skipped).toBe(true);
      expect(await verifyRoomLock("doc-6", acq.leaseId, 1_500, emptyEnv)).toBe(true);
      expect(await releaseRoomLock("doc-6", acq.leaseId, 2, emptyEnv)).toEqual({
        released: false,
        skipped: true,
      });
    }

    // Regression check for postInternal retry on 5xx
    let calls = 0;
    const fetchRetry = vi.fn<typeof fetch>().mockImplementation(async () => {
      calls += 1;
      if (calls === 1) return new Response("busy", { status: 503 });
      return new Response(JSON.stringify({ data: { appended: true } }), { status: 200 });
    });
    const bridge = createCollabInternalBridge({
      internalUrl: BASE_URL,
      token: SECRET_TOKEN,
      fetchImpl: fetchRetry,
      retry: { maxAttempts: 2, baseDelayMs: 1, maxDelayMs: 5, maxTotalDelayMs: 100 },
    });
    const postRes = await bridge.postInternal("/internal/collection/append", {
      roomName: "collection:channel:ch-1",
      childId: "msg-1",
    });
    expect(postRes).toEqual({ ok: true, skipped: false, status: 200 });
    expect(calls).toBe(2);
  });
});
