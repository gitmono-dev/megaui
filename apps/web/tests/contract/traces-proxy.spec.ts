import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET } from "@/app/api/mega/traces/[...path]/route";
import { resolveWebActor } from "@/lib/enterprise-session";
import { traceRoute } from "@/lib/traces/contract";

vi.mock("@/lib/enterprise-session", () => ({ resolveWebActor: vi.fn() }));
const upstream = vi.fn<typeof fetch>();
const actor = vi.mocked(resolveWebActor);
const caps = {
  protocol: "libra-traces/v1",
  snapshot_read_version: 2,
  server_id: "srv",
  limits: {},
  search_ready: false,
};
const bodyPath = "streams/s/sessions/a/checkpoints/c/transcript";
const thinkingPath = "streams/s/sessions/a/checkpoints/c/thinking";
const cookie = "better-auth.session_token=synthetic";

function request(
  path: string,
  method = "GET",
  headers: HeadersInit = { cookie: cookie + "; other=secret" },
) {
  return GET(new Request("http://localhost/api/mega/traces/" + path, { headers, method }), {
    params: Promise.resolve({ path: path.split("?")[0]!.split("/") }),
  });
}

beforeEach(() => {
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "http://localhost:8888");
  vi.stubGlobal("fetch", upstream);
  actor.mockResolvedValue({ kind: "legacy", userId: "user", sessionId: "test" });
  upstream.mockImplementation(async () => Response.json(caps));
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  vi.resetAllMocks();
});

describe("human traces proxy", () => {
  it("resolves old session IDs only through the explicit legacy route", async () => {
    const detail = {
      session_id: "canonical",
      session_key: "source",
      checkpoint_count: 2,
      capture_time: null,
      accepted_watermark: "tip",
      indexed_watermark: "tip",
      code_link: null,
      completeness: { complete: true, redacted: true, missing_raw: false, status: "complete" },
    };
    upstream.mockImplementation(async (url) =>
      Response.json(String(url).endsWith("/capabilities") ? caps : detail),
    );
    expect((await request("streams/s/sessions/old")).status).toBe(502);
    await import("@/lib/adapter/handlers/sessions");
    const { dispatchMegaRequest } = await import("@/lib/adapter/dispatch");
    const result = await dispatchMegaRequest({
      method: "GET",
      headers: new Headers({ cookie }),
      segments: ["sessions", "old"],
      searchParams: new URLSearchParams({ streamId: "s" }),
      body: undefined,
    });
    expect(result).toMatchObject({
      ...detail,
      id: "canonical",
      title: "source",
      threadRef: "source",
    });
    expect(result).not.toHaveProperty("usage");
    expect(result).not.toHaveProperty("status");
    expect(String(upstream.mock.calls.at(-1)?.[0])).toBe(
      "http://localhost:8888/api/v1/traces/streams/s/sessions/old",
    );
  });
  it.each(["b.b", "fallback:1234", "unsupported:abc.def", "a".repeat(256)])(
    "resolves a legacy alias %s",
    async (alias) => {
      const { resolveLegacySession } = await import("@/lib/traces/upstream");
      upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(
        Response.json({
          session_id: "canonical",
          session_key: alias,
          checkpoint_count: 1,
          capture_time: null,
          accepted_watermark: "tip",
          indexed_watermark: "tip",
          code_link: null,
          completeness: { complete: true, redacted: true, missing_raw: false, status: "complete" },
        }),
      );
      expect(await resolveLegacySession(new Headers({ cookie }), "s", alias)).toMatchObject({
        session_id: "canonical",
      });
      expect(String(upstream.mock.calls.at(-1)?.[0])).toBe(
        "http://localhost:8888/api/v1/traces/streams/s/sessions/" + encodeURIComponent(alias),
      );
      if (alias.includes(".") || alias.includes(":"))
        expect(traceRoute(["streams", "s", "sessions", alias])).toBeUndefined();
    },
  );
  it.each([
    ".",
    "..",
    "%2e",
    "a/b",
    "fallback:",
    "fallback:..",
    "unsupported:..",
    "unsupported:%2f",
    "unsupported:a/b",
    "a".repeat(257),
  ])("rejects invalid legacy alias %s before forwarding", async (alias) => {
    const { resolveLegacySession } = await import("@/lib/traces/upstream");
    await expect(resolveLegacySession(new Headers({ cookie }), "s", alias)).rejects.toMatchObject({
      status: 404,
    });
    expect(upstream).not.toHaveBeenCalled();
  });
  it("matches exactly the nine read shapes", () => {
    for (const shape of [
      "capabilities",
      "targets/resolve",
      "targets/t/streams",
      "streams/s/sessions",
      "streams/s/sessions/a",
      "streams/s/sessions/a/checkpoints",
      "streams/s/sessions/a/checkpoints/c",
      bodyPath,
      thinkingPath,
    ]) {
      expect(traceRoute(shape.split("/"))).toBeDefined();
    }
  });
  it.each([
    ["a bearer token", { authorization: "Bearer fake" }],
    ["a cookie and a bearer token", { cookie, authorization: "Bearer fake" }],
    ["two session cookies", { cookie: cookie + "; better-auth.session_token=other" }],
    ["plain and secure session cookies", { cookie: cookie + "; __Secure-" + cookie }],
  ])("rejects %s without calling upstream", async (_label, headers) => {
    expect((await request("capabilities", "GET", headers)).status).toBe(401);
    expect(actor).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each([
    ["no cookie", {}],
    ["only unrelated cookies", { cookie: "other=secret" }],
  ])("reads anonymously with %s and forwards no headers", async (_label, headers) => {
    const page = { schema_version: 1, next_cursor: null, items: [] };
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(Response.json(page));
    const result = await request("streams/s/sessions", "GET", headers);
    expect(result.status).toBe(200);
    expect(await result.json()).toEqual({ data: page });
    expect(result.headers.get("cache-control")).toBe("private, no-store");
    expect(result.headers.get("vary")).toBe("Cookie");
    expect(actor).not.toHaveBeenCalled();
    expect(upstream).toHaveBeenCalledTimes(2);
    for (const [, options] of upstream.mock.calls)
      expect([...new Headers(options?.headers)]).toEqual([]);
  });
  it.each([200, 401])(
    "drops an unverified cookie and passes on the upstream %i",
    async (status) => {
      actor.mockResolvedValue(null);
      upstream.mockImplementation(async () => Response.json(caps, { status }));
      const response = await request("capabilities");
      expect(response.status).toBe(status);
      expect(response.headers.get("cache-control")).toBe("private, no-store");
      expect(actor).toHaveBeenCalledOnce();
      expect([...actor.mock.calls[0]![0]]).toEqual([["cookie", cookie]]);
      expect(upstream).toHaveBeenCalledOnce();
      expect([...new Headers(upstream.mock.calls[0]![1]?.headers)]).toEqual([]);
    },
  );
  it("passes on the 401 of a closed Mega2 to a guest", async () => {
    upstream.mockResolvedValueOnce(Response.json({}, { status: 401 }));
    expect((await request("capabilities", "GET", {})).status).toBe(401);
  });
  describe("historical session link of a guest", () => {
    const detail = {
      session_id: "canonical",
      session_key: "source",
      checkpoint_count: 2,
      capture_time: null,
      accepted_watermark: "tip",
      indexed_watermark: "tip",
      code_link: null,
      completeness: { complete: true, redacted: true, missing_raw: false, status: "complete" },
    };
    async function open(headers: HeadersInit = {}) {
      const { GET: getMega } = await import("@/app/api/mega/[...segments]/route");
      return getMega(
        new Request("http://localhost/api/mega/sessions/old?streamId=s", { headers }),
        { params: Promise.resolve({ segments: ["sessions", "old"] }) },
      );
    }
    it("resolves without a cookie", async () => {
      upstream
        .mockResolvedValueOnce(Response.json(caps))
        .mockResolvedValueOnce(Response.json(detail));
      const response = await open();
      expect(response.status).toBe(200);
      expect(await response.json()).toMatchObject({ data: { session_id: "canonical" } });
      expect(upstream).toHaveBeenCalledTimes(2);
      for (const [, options] of upstream.mock.calls)
        expect([...new Headers(options?.headers)]).toEqual([]);
    });
    it("is 401 when Mega2 refuses guests", async () => {
      upstream.mockResolvedValueOnce(Response.json({}, { status: 401 }));
      expect((await open()).status).toBe(401);
    });
    it.each([
      ["a bearer token", { authorization: "Bearer fake" }],
      ["two session cookies", { cookie: cookie + "; better-auth.session_token=other" }],
    ])("is 401 with %s, without calling upstream", async (_label, headers) => {
      expect((await open(headers)).status).toBe(401);
      expect(upstream).not.toHaveBeenCalled();
    });
  });
  it.each(["HEAD", "POST", "PATCH", "DELETE", "PUT", "OPTIONS"])("rejects %s", async (method) => {
    expect((await request("capabilities", method)).status).toBe(405);
    expect(upstream).not.toHaveBeenCalled();
  });
  it.each([
    "streams/id/search",
    "targets/%2f/streams",
    "streams/../sessions",
    "targets/resolve/extra",
    "capabilities?a=1",
    bodyPath + "?owner=x",
    bodyPath + "?cursor=a&cursor=b",
  ])("refuses invalid route or query %s", async (path) => {
    expect([400, 404]).toContain((await request(path)).status);
    expect(upstream).not.toHaveBeenCalled();
  });
  it("forwards only the verified token, wraps once, never caches", async () => {
    const page = {
      schema_version: 1,
      checkpoint_id: "c",
      resource_id: "r",
      content_digest: "a".repeat(64),
      byte_start: 0,
      byte_end: 3,
      text: "文",
      truncated: false,
      next_cursor: null,
    };
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(Response.json(page));
    const result = await request(bodyPath + "?cursor=a%2Bb&max_bytes=3");
    expect(await result.json()).toEqual({ data: page });
    expect(result.headers.get("cache-control")).toContain("no-store");
    const [url, options] = upstream.mock.calls[1]!;
    expect(String(url)).toBe(
      "http://localhost:8888/api/v1/traces/" + bodyPath + "?cursor=a%2Bb&max_bytes=3",
    );
    expect([...new Headers(options?.headers)]).toEqual([["cookie", cookie]]);
    expect(options).toMatchObject({ cache: "no-store", redirect: "error" });
  });
  it("forwards structured thinking pages with their snapshot cursor", async () => {
    const page = {
      schema_version: 1,
      checkpoint_id: "c",
      resource_id: "r",
      content_digest: "a".repeat(64),
      block_count: 2,
      items: [
        {
          turn_key: "u1",
          thinking: "reasoning",
          thinkingSignature: "reasoning_content",
        },
      ],
      truncated: true,
      next_cursor: "next+page",
    };
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(Response.json(page));
    const result = await request(thinkingPath + "?cursor=current%2Bpage");
    expect(await result.json()).toEqual({ data: page });
    expect(String(upstream.mock.calls[1]?.[0])).toBe(
      "http://localhost:8888/api/v1/traces/" + thinkingPath + "?cursor=current%2Bpage",
    );
  });
  it("refuses inconsistent thinking pages", async () => {
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(
      Response.json({
        schema_version: 1,
        checkpoint_id: "c",
        resource_id: "r",
        content_digest: "a".repeat(64),
        block_count: 0,
        items: [],
        truncated: true,
        next_cursor: "more",
      }),
    );
    expect((await request(thinkingPath)).status).toBe(502);
  });
  it("refuses a truncated thinking page that already reaches block_count", async () => {
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(
      Response.json({
        schema_version: 1,
        checkpoint_id: "c",
        resource_id: "r",
        content_digest: "a".repeat(64),
        block_count: 1,
        items: [
          {
            turn_key: "u1",
            thinking: "reasoning",
            thinkingSignature: "reasoning_content",
          },
        ],
        truncated: true,
        next_cursor: "more",
      }),
    );
    expect((await request(thinkingPath)).status).toBe(502);
  });
  it("fails closed after a version change", async () => {
    upstream.mockResolvedValueOnce(Response.json({ ...caps, snapshot_read_version: 1 }));
    expect((await request(bodyPath)).status).toBe(503);
    expect(upstream).toHaveBeenCalledTimes(1);
  });
  it.each(["{", new Uint8Array([0xff]), new Uint8Array([0xe4, 0xb8])])(
    "reports malformed JSON or UTF-8 as an upstream contract violation",
    async (body) => {
      upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(new Response(body));
      expect((await request(bodyPath)).status).toBe(502);
    },
  );
  it("keeps response stream failures retryable", async () => {
    const body = new ReadableStream({
      start(controller) {
        controller.error(new TypeError("network"));
      },
    });
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(new Response(body));
    expect((await request(bodyPath)).status).toBe(503);
  });
  it.each([
    "{34f20789-65a8-448f-966b-82da86804327}",
    "urn:uuid:34f20789-65a8-448f-966b-82da86804327",
  ])("accepts the non-path server UUID %s only as metadata", async (server_id) => {
    upstream.mockResolvedValueOnce(Response.json({ ...caps, server_id }));
    const response = await request("capabilities");
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual({ data: { ...caps, server_id } });
    expect(traceRoute(["streams", server_id, "sessions"])).toBeUndefined();
  });
  it("refuses a malformed resource", async () => {
    expect((await request(bodyPath)).status).toBe(502);
  });
  it.each([
    { schema_version: 2 },
    { checkpoint_id: "another" },
    { byte_start: 1, byte_end: 4 },
    { byte_end: 1 },
    { next_cursor: "more" },
    { text: "", byte_end: 0, truncated: true, next_cursor: "more" },
  ])("refuses inconsistent transcript pages %j", async (change) => {
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(
      Response.json({
        schema_version: 1,
        checkpoint_id: "c",
        resource_id: "r",
        content_digest: "a".repeat(64),
        byte_start: 0,
        byte_end: 3,
        text: "文",
        truncated: false,
        next_cursor: null,
        ...change,
      }),
    );
    const response = await request(bodyPath);
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("文");
  });
  it("declines a stream from another target", async () => {
    upstream.mockResolvedValueOnce(Response.json(caps)).mockResolvedValueOnce(
      Response.json({
        schema_version: 1,
        next_cursor: null,
        items: [
          {
            stream_id: "s",
            target_id: "other",
            owner: "owner",
            source: "source",
            epoch: "1",
            hash_kind: "sha1",
            accepted_tip: null,
            indexed_tip: null,
            status: "empty",
          },
        ],
      }),
    );
    expect((await request("targets/t/streams")).status).toBe(502);
  });
  it("refuses a declared body over the budget before consuming it", async () => {
    const cancel = vi.fn();
    const stream = new ReadableStream({ cancel });
    upstream.mockResolvedValueOnce(
      new Response(stream, { headers: { "content-length": "1048577" } }),
    );
    expect((await request("capabilities")).status).toBe(413);
    expect(cancel).toHaveBeenCalledOnce();
  });
  it("bounds chunked bodies", async () => {
    upstream.mockResolvedValueOnce(new Response("x".repeat(1048577)));
    expect((await request("capabilities")).status).toBe(413);
  });
  it("never distinguishes absent from denied, and rechecks login", async () => {
    const responses = [];
    for (const reason of ["hidden", "absent"]) {
      upstream
        .mockResolvedValueOnce(Response.json(caps))
        .mockResolvedValueOnce(Response.json({ reason }, { status: 404 }));
      const result = await request(bodyPath);
      expect(result.status).toBe(404);
      responses.push(await result.text());
    }
    expect(responses[0]).toBe(responses[1]);
    expect(responses[0]).not.toContain("hidden");
    expect(actor).toHaveBeenCalledTimes(2);
  });
});
