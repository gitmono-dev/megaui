// Per-user Mega2 credential administration: the user is addressed by local ID and resolved
// to their Mega2 principal server-side; ids are validated after the gate; every
// revocation (single or all) writes an audit row; a failed revoke-all becomes an error.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MegaBadRequestError, MegaForbiddenError, MegaNotFoundError, MegaUpstreamUnknownError } from "@megaui/engine";

const gate = vi.hoisted(() => ({ refuse: null as Error | null }));
vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ kind: "feishu", userId: "admin-1", sessionId: "s-1" }),
}));
vi.mock("@/lib/adapter/mega2/code-gate", () => ({
  requireCodeAdminAccess: async () => {
    if (gate.refuse) throw gate.refuse;
  },
}));
vi.mock("@/lib/auth", () => ({ getAuth: () => { throw new Error("not used"); } }));

const db = vi.hoisted(() => ({
  users: [] as { id: string; name: string; email: string | null; feishu_bound: boolean }[],
  audits: [] as unknown[][],
}));
vi.mock("@megaui/database", async importOriginal => ({
  ...(await importOriginal<typeof import("@megaui/database")>()),
  getPool: () => ({
    query: async (sql: string, params: unknown[] = []) => {
      const text = sql.replace(/\s+/g, " ").trim();
      if (text.startsWith("insert into system_admin_audit")) {
        db.audits.push(params);
        return { rowCount: 1, rows: [] };
      }
      if (text.includes("where account.id = $1")) return { rowCount: 1, rows: db.users.filter(user => user.id === params[0]) };
      throw new Error(`unexpected query: ${text}`);
    },
  }),
}));

import {
  listUserMega2CredentialsForAdmin,
  MEGA2_USER_SSH_REVOKE_ACTION,
  MEGA2_USER_TOKEN_REVOKE_ACTION,
  revokeAllUserMega2CredentialsForAdmin,
  revokeUserMega2SshKeyForAdmin,
  revokeUserMega2TokenForAdmin,
} from "@/lib/system-admin/mega2-user-credentials";

const BASE = "http://mega2.test";
const BEARER = "internal-admin-bearer-0123456789abcdef";
const headers = new Headers({ cookie: "better-auth.session_token=op" });
const fetchMock = vi.fn<typeof fetch>();

function ok(data: unknown, status = 200): Response {
  return new Response(JSON.stringify({ req_result: true, data, err_message: "" }), { status });
}

function audit(index = 0) {
  const [, actorUserId, action, targetUserId, targetRef, result, reasonCode] = db.audits[index]!;
  return { actorUserId, action, targetUserId, targetRef, result, reasonCode };
}

beforeEach(() => {
  gate.refuse = null;
  db.audits = [];
  db.users = [
    { id: "u-1", name: "Ada", email: "ada@example.test", feishu_bound: true },
    { id: "u-2", name: "bob", email: "bob@example.test", feishu_bound: false },
    { id: "u-3", name: "", email: "no-at-sign", feishu_bound: false },
  ];
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", BASE);
  vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
  vi.stubEnv("AUTH_MODE", "legacy");
  vi.stubEnv("AUTH_PROVIDER", "");
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("per-user Mega2 credentials for admins", () => {
  it("lists a Feishu user's credentials under fs_<id>", async () => {
    fetchMock.mockResolvedValue(ok({
      tokens: [{ id: 7, token: "mega_ab-******-yz", created_at: 1_700_000_000, expires_at: null }],
      ssh_keys: [{ id: 3, title: "laptop", ssh_key: "ssh-ed25519 AAAA", finger: "SHA256:x", created_at: 1_700_000_000 }],
    }));
    const result = await listUserMega2CredentialsForAdmin(headers, "u-1");
    expect(result).toMatchObject({ userId: "u-1", principal: "fs_u-1" });
    expect(result.tokens).toEqual([{ id: 7, maskedToken: "mega_ab-******-yz", createdAt: "2023-11-14T22:13:20.000Z", expiresAt: null }]);
    expect(result.sshKeys).toHaveLength(1);
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/users/fs_u-1/credentials`);
    expect(db.audits).toEqual([]);
  });

  it("uses a legacy user's derived name and refuses unknown users or users without one", async () => {
    fetchMock.mockResolvedValue(ok({ tokens: [], ssh_keys: [] }));
    await listUserMega2CredentialsForAdmin(headers, "u-2");
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/users/bob/credentials`);
    await expect(listUserMega2CredentialsForAdmin(headers, "missing")).rejects.toBeInstanceOf(MegaNotFoundError);
    await expect(listUserMega2CredentialsForAdmin(headers, "u-3")).rejects.toBeInstanceOf(MegaBadRequestError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("revokes one token / SSH key and audits each", async () => {
    fetchMock.mockResolvedValueOnce(ok({ deleted: true })).mockResolvedValueOnce(ok({ deleted: false }));
    await expect(revokeUserMega2TokenForAdmin(headers, "u-1", "7")).resolves.toEqual({ deleted: true });
    await expect(revokeUserMega2SshKeyForAdmin(headers, "u-1", "3")).resolves.toEqual({ deleted: false });
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/users/fs_u-1/tokens/7`);
    expect(fetchMock.mock.calls[0]![1]?.method).toBe("DELETE");
    expect(String(fetchMock.mock.calls[1]![0])).toBe(`${BASE}/api/v1/admin/users/fs_u-1/ssh/3`);
    expect(audit(0)).toEqual({
      actorUserId: "admin-1",
      action: MEGA2_USER_TOKEN_REVOKE_ACTION,
      targetUserId: "u-1",
      targetRef: "fs_u-1/tokens/7",
      result: "success",
      reasonCode: "REVOKED",
    });
    expect(audit(1)).toMatchObject({ action: MEGA2_USER_SSH_REVOKE_ACTION, targetRef: "fs_u-1/ssh/3", result: "rejected", reasonCode: "NOT_DELETED" });
  });

  it("audits a Mega2 refusal and rethrows it", async () => {
    fetchMock.mockResolvedValue(new Response("forbidden", { status: 403 }));
    await expect(revokeUserMega2TokenForAdmin(headers, "u-1", "7")).rejects.toBeInstanceOf(MegaForbiddenError);
    expect(audit()).toMatchObject({ result: "rejected", reasonCode: "MEGA2_FORBIDDEN" });
  });

  it("validates credential ids after the gate and before Mega2", async () => {
    for (const id of ["", "abc", "7;drop", "-1", "1".repeat(20)]) {
      await expect(revokeUserMega2TokenForAdmin(headers, "u-1", id)).rejects.toBeInstanceOf(MegaBadRequestError);
    }
    gate.refuse = new MegaForbiddenError("MEGA2_CODE_ADMIN_REQUIRED");
    await expect(revokeUserMega2SshKeyForAdmin(headers, "u-1", "abc")).rejects.toBe(gate.refuse);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.audits).toEqual([]);
  });

  it("revokes all credentials with the internal Bearer and audits the result", async () => {
    fetchMock.mockResolvedValue(ok({ revoked_tokens: 2, revoked_ssh_keys: 1 }));
    await expect(revokeAllUserMega2CredentialsForAdmin(headers, "u-1")).resolves.toEqual({
      userId: "u-1",
      principal: "fs_u-1",
      revokedTokens: 2,
      revokedSshKeys: 1,
    });
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}/api/v1/admin/users/fs_u-1/credentials/revoke-all`);
    expect(new Headers(init?.headers).get("authorization")).toBe(`Bearer ${BEARER}`);
    expect(audit()).toMatchObject({
      action: "mega2.user.credentials.revoke_all",
      targetUserId: "u-1",
      targetRef: "fs_u-1",
      result: "success",
      reasonCode: "REVOKED:tokens=2,ssh_keys=1",
    });
  });

  it("answers a failed revoke-all as an error after auditing it", async () => {
    fetchMock.mockResolvedValueOnce(new Response(JSON.stringify({ req_result: false, data: null, err_message: "nope" }), { status: 403 }));
    await expect(revokeAllUserMega2CredentialsForAdmin(headers, "u-1")).rejects.toBeInstanceOf(MegaForbiddenError);
    expect(audit(0)).toMatchObject({ result: "upstream_failed", reasonCode: "MEGA2_REJECTED:403" });
    fetchMock.mockRejectedValueOnce(new TypeError("fetch failed"));
    await expect(revokeAllUserMega2CredentialsForAdmin(headers, "u-1")).rejects.toBeInstanceOf(MegaUpstreamUnknownError);
    expect(audit(1)).toMatchObject({ result: "unknown", reasonCode: "MEGA2_UNREACHABLE" });
  });
});
