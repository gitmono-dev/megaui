// Mega2 admin credential adapter: revoke-all (internal Bearer, else operator cookie,
// never throwing), list, and per-credential delete; plus the lazy Bearer getter.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MegaConflictError, MegaForbiddenError } from "@megaui/engine";

import {
  deleteAdminMega2UserSshKey,
  deleteAdminMega2UserToken,
  listAdminMega2UserCredentials,
  revokeAllMega2UserCredentials,
} from "@/lib/adapter/mega2/user-credentials-admin";
import { getMega2InternalAdminBearer } from "@/lib/env";

const BASE = "http://mega2.test";
const BEARER = "b".repeat(32);
const fetchMock = vi.fn<typeof fetch>();

beforeEach(() => {
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", BASE);
  vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", "");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

function ok(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ req_result: true, data, err_message: "" }), { status });
}

function call(index = 0): { url: string; init: RequestInit; headers: Headers } {
  const [url, init] = fetchMock.mock.calls[index]!;
  return { url: String(url), init: init!, headers: new Headers(init!.headers) };
}

describe("getMega2InternalAdminBearer", () => {
  it("returns null when unset or blank", () => {
    expect(getMega2InternalAdminBearer({})).toBeNull();
    expect(getMega2InternalAdminBearer({ MEGA2_INTERNAL_ADMIN_BEARER: "   " })).toBeNull();
  });

  it("returns the trimmed value when it has at least 32 characters", () => {
    expect(getMega2InternalAdminBearer({ MEGA2_INTERNAL_ADMIN_BEARER: `  ${BEARER}  ` })).toBe(BEARER);
  });

  it("throws a clear error without echoing a value shorter than 32 characters", () => {
    const short = "short-admin-bearer-value";
    let message = "";
    try {
      getMega2InternalAdminBearer({ MEGA2_INTERNAL_ADMIN_BEARER: short });
    } catch (error) {
      message = (error as Error).message;
    }
    expect(message).toContain("MEGA2_INTERNAL_ADMIN_BEARER");
    expect(message).toContain("32");
    expect(message).not.toContain(short);
  });

  it("reads process.env lazily at call time", () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    expect(getMega2InternalAdminBearer()).toBe(BEARER);
  });
});

describe("revokeAllMega2UserCredentials", () => {
  it("skips without a request when MEGA2_PUBLIC_BASE_URL is unset", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "");
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    await expect(revokeAllMega2UserCredentials("fs_u-1", { actorCookieHeaders: new Headers({ cookie: "a=b" }) }))
      .resolves.toEqual({ status: "skipped", reason: "unconfigured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips without a request when there is neither a Bearer nor an operator cookie", async () => {
    await expect(revokeAllMega2UserCredentials("fs_u-1")).resolves.toEqual({ status: "skipped", reason: "unconfigured" });
    await expect(revokeAllMega2UserCredentials("fs_u-1", { actorCookieHeaders: new Headers() }))
      .resolves.toEqual({ status: "skipped", reason: "unconfigured" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("skips a blank principal", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    await expect(revokeAllMega2UserCredentials("  ")).resolves.toEqual({ status: "skipped", reason: "no_principal" });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("POSTs {} with the internal Bearer and no cookie, and returns the revoked counts", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    fetchMock.mockResolvedValue(ok({ revoked_tokens: 3, revoked_ssh_keys: 2 }));
    const result = await revokeAllMega2UserCredentials("fs_u-1", {
      actorCookieHeaders: new Headers({ cookie: "better-auth.session_token=operator", authorization: "Bearer client" }),
    });
    expect(result).toEqual({ status: "revoked", revokedTokens: 3, revokedSshKeys: 2 });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const { url, init, headers } = call();
    expect(url).toBe(`${BASE}/api/v1/admin/users/fs_u-1/credentials/revoke-all`);
    expect(init.method).toBe("POST");
    expect(init.body).toBe("{}");
    expect(init.redirect).toBe("error");
    expect(headers.get("authorization")).toBe(`Bearer ${BEARER}`);
    expect(headers.get("cookie")).toBeNull();
    expect(headers.get("content-type")).toBe("application/json");
  });

  it("forwards only the operator cookie when no Bearer is configured", async () => {
    fetchMock.mockResolvedValue(ok({ revoked_tokens: 0, revoked_ssh_keys: 0 }));
    const result = await revokeAllMega2UserCredentials("ada", {
      actorCookieHeaders: new Headers({
        cookie: "better-auth.session_token=operator",
        authorization: "Bearer client-supplied",
        "x-mega-bot-grant": "grant",
      }),
    });
    expect(result).toEqual({ status: "revoked", revokedTokens: 0, revokedSshKeys: 0 });
    const { headers } = call();
    expect(headers.get("cookie")).toBe("better-auth.session_token=operator");
    expect(headers.get("authorization")).toBeNull();
    expect(headers.get("x-mega-bot-grant")).toBeNull();
  });

  it("encodes the user name as one path segment", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    fetchMock.mockResolvedValue(ok({ revoked_tokens: 1, revoked_ssh_keys: 0 }));
    await revokeAllMega2UserCredentials("ada lovelace/../x@example.test");
    expect(call().url).toBe(`${BASE}/api/v1/admin/users/ada%20lovelace%2F..%2Fx%40example.test/credentials/revoke-all`);
  });

  it("fails without a request when the Bearer is set but too short", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", "too-short");
    const result = await revokeAllMega2UserCredentials("fs_u-1", { actorCookieHeaders: new Headers({ cookie: "a=b" }) });
    expect(result).toMatchObject({ status: "failed", code: "MEGA2_ADMIN_BEARER_INVALID", statusCode: null });
    expect(JSON.stringify(result)).not.toContain("too-short");
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it.each([403, 409, 500, 503])("returns failed with the status for a non-2xx %i", async (status) => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ req_result: false, data: null, err_message: `denied ${status}` }),
      { status },
    ));
    await expect(revokeAllMega2UserCredentials("fs_u-1")).resolves.toEqual({
      status: "failed",
      code: "MEGA2_REJECTED",
      message: `denied ${status}`,
      statusCode: status,
    });
  });

  it("returns failed for a non-2xx without a CommonResult body", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    fetchMock.mockResolvedValue(new Response("<html>bad gateway</html>", { status: 502 }));
    await expect(revokeAllMega2UserCredentials("fs_u-1")).resolves.toEqual({
      status: "failed",
      code: "MEGA2_REJECTED",
      message: "mega2 revoke-all answered HTTP 502",
      statusCode: 502,
    });
  });

  it("returns failed for a 2xx req_result:false", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ req_result: false, data: null, err_message: "user not found" }),
      { status: 200 },
    ));
    await expect(revokeAllMega2UserCredentials("fs_u-1")).resolves.toMatchObject({
      status: "failed",
      code: "MEGA2_REJECTED",
      message: "user not found",
      statusCode: 200,
    });
  });

  it.each([
    ["not JSON", "not-json"],
    ["missing counts", JSON.stringify({ req_result: true, data: { revoked_tokens: 1 }, err_message: "" })],
    ["negative counts", JSON.stringify({ req_result: true, data: { revoked_tokens: -1, revoked_ssh_keys: 0 }, err_message: "" })],
  ])("returns failed for a malformed 2xx (%s)", async (_case, body) => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    fetchMock.mockResolvedValue(new Response(body, { status: 200 }));
    await expect(revokeAllMega2UserCredentials("fs_u-1")).resolves.toMatchObject({
      status: "failed",
      code: "MEGA2_INVALID_RESPONSE",
      statusCode: 200,
    });
  });

  it("returns failed (never throws) on a network error or timeout", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(revokeAllMega2UserCredentials("fs_u-1")).resolves.toMatchObject({
      status: "failed",
      code: "MEGA2_UNREACHABLE",
      statusCode: null,
    });

    fetchMock.mockImplementationOnce((_url, init) => new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => {
        const abort = new Error("aborted");
        abort.name = "AbortError";
        reject(abort);
      });
    }));
    await expect(revokeAllMega2UserCredentials("fs_u-1", { timeoutMs: 5 })).resolves.toEqual({
      status: "failed",
      code: "MEGA2_UNREACHABLE",
      message: "mega2 revoke-all timed out after 5ms",
      statusCode: null,
    });
  });
});

describe("admin credential list / delete", () => {
  const operator = new Headers({ cookie: "better-auth.session_token=operator", authorization: "Bearer nope" });

  it("lists tokens (with expiresAt) and SSH keys with the operator cookie only", async () => {
    fetchMock.mockResolvedValue(ok({
      tokens: [
        { id: 7, token: "mega_ab-******-yz", created_at: 1_700_000_000, expires_at: "2027-03-10T00:00:00Z" },
        { id: 8, token: "mega_cd-******-wx", created_at: 1_700_000_100, expires_at: null },
        { id: 9, token: "mega_ef-******-uv", created_at: 1_700_000_200 },
      ],
      ssh_keys: [
        { id: 3, title: "laptop", ssh_key: "ssh-ed25519 AAAA laptop", finger: "SHA256:abc", created_at: 1_700_000_300 },
      ],
    }));
    const result = await listAdminMega2UserCredentials(operator, "fs_u-1");
    expect(result).toEqual({
      tokens: [
        { id: 7, maskedToken: "mega_ab-******-yz", createdAt: "2023-11-14T22:13:20.000Z", expiresAt: "2027-03-10T00:00:00Z" },
        { id: 8, maskedToken: "mega_cd-******-wx", createdAt: "2023-11-14T22:15:00.000Z", expiresAt: null },
        { id: 9, maskedToken: "mega_ef-******-uv", createdAt: "2023-11-14T22:16:40.000Z", expiresAt: null },
      ],
      sshKeys: [
        { id: 3, title: "laptop", publicKey: "ssh-ed25519 AAAA laptop", fingerprint: "SHA256:abc", createdAt: "2023-11-14T22:18:20.000Z" },
      ],
    });
    const { url, init, headers } = call();
    expect(url).toBe(`${BASE}/api/v1/admin/users/fs_u-1/credentials`);
    expect(init.method).toBe("GET");
    expect(headers.get("cookie")).toBe("better-auth.session_token=operator");
    expect(headers.get("authorization")).toBeNull();
  });

  it("deletes one token and one SSH key by encoded user name and id", async () => {
    fetchMock.mockResolvedValueOnce(ok({ deleted: true }));
    await expect(deleteAdminMega2UserToken(operator, "a/b", "7")).resolves.toEqual({ deleted: true });
    expect(call(0).url).toBe(`${BASE}/api/v1/admin/users/a%2Fb/tokens/7`);
    expect(call(0).init.method).toBe("DELETE");
    expect(call(0).headers.get("authorization")).toBeNull();

    fetchMock.mockResolvedValueOnce(ok({ deleted: false }));
    await expect(deleteAdminMega2UserSshKey(operator, "fs_u-1", "../3")).resolves.toEqual({ deleted: false });
    expect(call(1).url).toBe(`${BASE}/api/v1/admin/users/fs_u-1/ssh/..%2F3`);
    expect(call(1).init.method).toBe("DELETE");
  });

  it("propagates Mega2 errors from the cookie-forwarded calls", async () => {
    fetchMock.mockResolvedValueOnce(new Response("forbidden", { status: 403 }));
    await expect(listAdminMega2UserCredentials(operator, "fs_u-1")).rejects.toBeInstanceOf(MegaForbiddenError);
    fetchMock.mockResolvedValueOnce(new Response(
      JSON.stringify({ req_result: false, data: null, err_message: "busy" }),
      { status: 409 },
    ));
    await expect(deleteAdminMega2UserToken(operator, "fs_u-1", "7")).rejects.toBeInstanceOf(MegaConflictError);
  });
});
