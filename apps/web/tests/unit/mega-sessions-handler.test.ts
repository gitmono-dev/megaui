import { MegaNotFoundError } from "@megaui/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dispatchMegaRequest } from "@/lib/adapter/dispatch";
import "@/lib/adapter/handlers/sessions";

vi.mock("@/lib/enterprise-session", () => ({
  resolveWebActor: vi.fn(async () => ({ kind: "legacy", userId: "user", sessionId: "auth" })),
}));

const fetchMock = vi.fn<typeof fetch>();

function getSession(id: string, query = "", headers = new Headers()) {
  return dispatchMegaRequest({
    method: "GET",
    segments: ["sessions", id],
    searchParams: new URLSearchParams(query),
    body: undefined,
    headers,
  });
}

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "content-type": "application/json" },
  });
}

beforeEach(() => {
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://mega2.test");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

const caps = {
  protocol: "libra-traces/v1",
  snapshot_read_version: 2,
  server_id: "test-server",
  search_ready: false,
  limits: {},
};
const cookie = "better-auth.session_token=test-session";

describe("GET /api/mega/sessions/:id", () => {
  it("rejects demo, missing and ambiguous streams without fetching an implicit default", async () => {
    for (const [id, query] of [
      ["sess_demo", ""],
      ["sess_demo", "streamId=blue"],
      ["session-2", ""],
      ["session-2", "streamId=blue&streamId=red"],
    ] as const) {
      await expect(getSession(id, query, new Headers({ cookie }))).rejects.toBeInstanceOf(
        MegaNotFoundError,
      );
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("uses the explicit stream and verified cookie without inventing usage or status", async () => {
    const session = {
      session_id: "session-2",
      session_key: "provider/key",
      checkpoint_count: 3,
      capture_time: null,
      code_link: null,
      accepted_watermark: null,
      indexed_watermark: null,
      completeness: { complete: true, redacted: true, missing_raw: false, status: "complete" },
    };
    fetchMock
      .mockResolvedValueOnce(jsonResponse(caps))
      .mockResolvedValueOnce(jsonResponse(session));
    const result = await getSession(
      "session-2",
      "streamId=blue",
      new Headers({ cookie: cookie + "; auxiliary=omit" }),
    );
    expect(result).toEqual({
      ...session,
      id: "session-2",
      title: "provider/key",
      threadRef: "provider/key",
      decisions: [],
      evidence: [],
      citations: [],
    });
    expect(result).not.toHaveProperty("usage");
    expect(result).not.toHaveProperty("status");
    const [url, init] = fetchMock.mock.calls[1]!;
    expect(String(url)).toBe("http://mega2.test/api/v1/traces/streams/blue/sessions/session-2");
    expect(init?.method ?? "GET").toBe("GET");
    const outgoingHeaders = new Headers(init?.headers);
    expect(outgoingHeaders.get("cookie")).toBe(cookie);
    expect(outgoingHeaders.get("authorization")).toBeNull();
  });

  it("rejects mixed credentials and path separators before calling Mega2", async () => {
    await expect(
      getSession(
        "session-2",
        "streamId=blue",
        new Headers({
          cookie,
          authorization: "Bearer must-not-be-forwarded",
        }),
      ),
    ).rejects.toMatchObject({ name: "MegaUnauthorizedError" });
    await expect(
      getSession("session/2", "streamId=stream/blue", new Headers({ cookie })),
    ).rejects.toBeInstanceOf(MegaNotFoundError);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("maps an upstream 404 to MegaNotFoundError", async () => {
    fetchMock
      .mockResolvedValueOnce(jsonResponse(caps))
      .mockResolvedValueOnce(new Response("not found", { status: 404 }));
    const request = getSession("missing", "streamId=blue", new Headers({ cookie }));
    await expect(request).rejects.toMatchObject({
      name: "MegaNotFoundError",
      message: "Session not found: missing",
    });
    await expect(request).rejects.toBeInstanceOf(MegaNotFoundError);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});
