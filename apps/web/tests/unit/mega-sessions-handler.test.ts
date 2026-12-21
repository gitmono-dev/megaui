import { MegaNotFoundError } from "@megaui/engine";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { dispatchMegaRequest } from "@/lib/adapter/dispatch";
import "@/lib/adapter/handlers/sessions";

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

describe("GET /api/mega/sessions/:id", () => {
  it("fetches sess_demo from Mega2 instead of returning the old fixture", async () => {
    fetchMock.mockResolvedValue(jsonResponse({
      session_id: "sess_demo",
      session_key: "trace/session-key",
      title: "Live Mega2 trace",
      status: "running",
      thread_ref: "refs/libra/traces/sess_demo",
      usage: { input_tokens: 12, output_tokens: 5, total_tokens: 17, latency_ms: 31 },
      decisions: [{ id: "dec_live", label: "Live decision", rationale: "Fetched from Mega2" }],
      evidence: [{ id: "ev_live", label: "Live evidence", href: "/evidence/live" }],
      citations: [{ id: "cit_live", kind: "thread", label: "Live citation", url: "/citations/live" }],
    }));

    const result = await getSession("sess_demo");

    expect(result).toEqual({
      id: "sess_demo",
      title: "Live Mega2 trace",
      status: "running",
      threadRef: "refs/libra/traces/sess_demo",
      usage: { inputTokens: 12, outputTokens: 5, totalTokens: 17, latencyMs: 31 },
      decisions: [{ id: "dec_live", label: "Live decision", rationale: "Fetched from Mega2" }],
      evidence: [{ id: "ev_live", label: "Live evidence", href: "/evidence/live" }],
      citations: [{ id: "cit_live", kind: "thread", label: "Live citation", url: "/citations/live" }],
    });
    expect(result).not.toMatchObject({ title: "Investigate flaky CI" });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(fetchMock.mock.calls[0]?.[0]).toBe(
      "http://mega2.test/api/v1/traces/streams/default/sessions/sess_demo",
    );
  });

  it("uses streamId, encodes path segments, forwards the cookie, and applies safe defaults", async () => {
    fetchMock.mockResolvedValue(jsonResponse({ session_id: "session-2" }));
    const headers = new Headers({
      cookie: "better-auth.session_token=test-session",
      authorization: "Bearer must-not-be-forwarded",
    });

    const result = await getSession("session/2", "streamId=stream/blue", headers);

    expect(result).toEqual({
      id: "session-2",
      title: "session-2",
      status: "completed",
      threadRef: "",
      usage: { inputTokens: 0, outputTokens: 0, totalTokens: 0, latencyMs: 0 },
      decisions: [],
      evidence: [],
      citations: [],
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(url).toBe(
      "http://mega2.test/api/v1/traces/streams/stream%2Fblue/sessions/session%2F2",
    );
    expect(init?.method).toBe("GET");
    const outgoingHeaders = new Headers(init?.headers);
    expect(outgoingHeaders.get("cookie")).toBe("better-auth.session_token=test-session");
    expect(outgoingHeaders.get("authorization")).toBeNull();
  });

  it("maps an upstream 404 to MegaNotFoundError", async () => {
    fetchMock.mockResolvedValue(new Response("not found", { status: 404 }));

    const request = getSession("missing");
    await expect(request).rejects.toMatchObject({
      name: "MegaNotFoundError",
      message: "Session not found: missing",
    });
    await expect(request).rejects.toBeInstanceOf(MegaNotFoundError);
  });
});
