// Mega2 Cedar root-admin bootstrap adapter: internal Bearer only, bounded, never
// following a redirect and never throwing; 409 is the benign "already bootstrapped".
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import {
  bootstrapMega2CedarRootAdmin,
  MEGA2_CEDAR_BOOTSTRAP_PATH,
} from "@/lib/adapter/mega2/cedar-bootstrap";

const BASE = "http://mega2.test";
const BEARER = "cedar-internal-admin-bearer-0123456789";
const PRINCIPAL = "fs_user-7";
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", BASE);
  vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function json(status: number, body: unknown): Response {
  return new Response(JSON.stringify(body), { status, headers: { "content-type": "application/json" } });
}

function bootstrapped(username = PRINCIPAL, removed: string[] = ["placeholder-admin"]): Response {
  return json(200, { req_result: true, data: { bootstrapped: true, username, removed_placeholders: removed }, err_message: "" });
}

describe("bootstrapMega2CedarRootAdmin", () => {
  it("POSTs { username } with the internal Bearer, no cookie, a manual redirect and a timeout signal", async () => {
    fetchMock.mockResolvedValue(bootstrapped(PRINCIPAL, ["admin-placeholder", "root-placeholder"]));
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toEqual({
      status: "bootstrapped",
      username: PRINCIPAL,
      removedPlaceholders: ["admin-placeholder", "root-placeholder"],
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}${MEGA2_CEDAR_BOOTSTRAP_PATH}`);
    expect(String(url)).toBe(`${BASE}/api/v1/admin/cedar/bootstrap-root-admin`);
    expect(init?.method).toBe("POST");
    expect(JSON.parse(String(init?.body))).toEqual({ username: PRINCIPAL });
    expect(init?.redirect).toBe("manual");
    expect(init?.signal).toBeInstanceOf(AbortSignal);
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${BEARER}`);
    expect(headers.get("content-type")).toBe("application/json");
    expect(headers.get("cookie")).toBeNull();
  });

  it("trims a trailing slash of MEGA2_PUBLIC_BASE_URL", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", `${BASE}/`);
    fetchMock.mockResolvedValue(bootstrapped());
    await bootstrapMega2CedarRootAdmin(PRINCIPAL);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/cedar/bootstrap-root-admin`);
  });

  it.each([
    ["a CommonResult body", json(409, { req_result: false, data: null, err_message: "root admin already bootstrapped" })],
    ["an empty body", new Response(null, { status: 409 })],
    ["a non-JSON body", new Response("conflict", { status: 409 })],
  ])("maps 409 with %s to already_bootstrapped", async (_case, response) => {
    fetchMock.mockResolvedValue(response);
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toEqual({ status: "already_bootstrapped" });
  });

  it("skips without a request when MEGA2_PUBLIC_BASE_URL is unset or blank", async () => {
    for (const value of ["", "   "]) {
      vi.stubEnv("MEGA2_PUBLIC_BASE_URL", value);
      await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toEqual({ status: "skipped", reason: "unconfigured" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips without a request when MEGA2_INTERNAL_ADMIN_BEARER is unset or blank", async () => {
    for (const value of ["", "   "]) {
      vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", value);
      await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toEqual({ status: "skipped", reason: "unconfigured" });
    }
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each(["", "fs_", "ada", "FS_user", " fs_user", "fs_user ", "fs_a b"])(
    "skips the non-Feishu principal %j without a request",
    async (username) => {
      await expect(bootstrapMega2CedarRootAdmin(username)).resolves.toEqual({ status: "skipped", reason: "invalid_principal" });
      expect(fetchMock).not.toHaveBeenCalled();
    },
  );

  it("fails without a request (or echoing it) when the Bearer is too short", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", "short-bearer");
    const outcome = await bootstrapMega2CedarRootAdmin(PRINCIPAL);
    expect(outcome).toMatchObject({ status: "failed", code: "MEGA2_ADMIN_BEARER_INVALID" });
    expect(outcome).not.toHaveProperty("statusCode");
    expect(JSON.stringify(outcome)).not.toContain("short-bearer");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([401, 403, 500, 503])("fails with statusCode for HTTP %i", async (status) => {
    fetchMock.mockResolvedValue(json(status, { req_result: false, data: null, err_message: `upstream said ${status}` }));
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toEqual({
      status: "failed",
      code: "MEGA2_REJECTED",
      message: `upstream said ${status}`,
      statusCode: status,
    });
  });

  it("fails with a status-bearing message when an error body is not a CommonResult", async () => {
    fetchMock.mockResolvedValue(new Response("<html>unavailable</html>", { status: 503 }));
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toEqual({
      status: "failed",
      code: "MEGA2_REJECTED",
      message: "mega2 cedar bootstrap answered HTTP 503",
      statusCode: 503,
    });
  });

  it.each([301, 302, 307, 308])("fails on a %i redirect without following it", async (status) => {
    fetchMock.mockResolvedValue(new Response(null, { status, headers: { location: "https://elsewhere.test/steal" } }));
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toMatchObject({
      status: "failed",
      code: "MEGA2_REDIRECT",
      statusCode: status,
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("fails on an opaque redirect (status 0) without a statusCode", async () => {
    fetchMock.mockResolvedValue({ type: "opaqueredirect", status: 0, ok: false, text: async () => "" } as unknown as Response);
    const outcome = await bootstrapMega2CedarRootAdmin(PRINCIPAL);
    expect(outcome).toMatchObject({ status: "failed", code: "MEGA2_REDIRECT" });
    expect(outcome).not.toHaveProperty("statusCode");
  });

  it("fails (never throws) on a network error", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    const outcome = await bootstrapMega2CedarRootAdmin(PRINCIPAL);
    expect(outcome).toEqual({
      status: "failed",
      code: "MEGA2_UNREACHABLE",
      message: "mega2 cedar bootstrap request failed before a response",
    });
  });

  it("fails (never throws) when the bounded timeout fires", async () => {
    fetchMock.mockImplementation((_url, init) => new Promise((_resolve, reject) => {
      const signal = init?.signal;
      signal?.addEventListener("abort", () => reject(signal.reason));
    }));
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL, { timeoutMs: 10 })).resolves.toEqual({
      status: "failed",
      code: "MEGA2_UNREACHABLE",
      message: "mega2 cedar bootstrap timed out after 10ms",
    });
  });

  it.each([
    ["invalid JSON", new Response("not-json", { status: 200 })],
    ["a non-CommonResult object", json(200, { ok: true })],
    ["missing removed_placeholders", json(200, { req_result: true, data: { bootstrapped: true, username: PRINCIPAL }, err_message: "" })],
    ["bootstrapped: false", json(200, { req_result: true, data: { bootstrapped: false, username: PRINCIPAL, removed_placeholders: [] }, err_message: "" })],
    ["null data", json(200, { req_result: true, data: null, err_message: "" })],
  ])("fails on a 200 with %s", async (_case, response) => {
    fetchMock.mockResolvedValue(response);
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toMatchObject({
      status: "failed",
      code: "MEGA2_INVALID_RESPONSE",
      statusCode: 200,
    });
  });

  it("fails on a 200 with req_result: false", async () => {
    fetchMock.mockResolvedValue(json(200, { req_result: false, data: null, err_message: "cedar store is dirty" }));
    await expect(bootstrapMega2CedarRootAdmin(PRINCIPAL)).resolves.toEqual({
      status: "failed",
      code: "MEGA2_REJECTED",
      message: "cedar store is dirty",
      statusCode: 200,
    });
  });
});
