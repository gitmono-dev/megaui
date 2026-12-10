// ADM-21: banning a user revokes their Mega2 credentials after the ban commits.
// The pool is a scripted fake (no database): it answers the ban transaction's
// queries and records every statement, so the test can assert that the Mega2 call
// runs after `commit` with the pooled connection released, that the principal is
// `fs_<user ID>` for Feishu users (else the `deriveMega2Actor` rule), that the
// internal Bearer is used, and that the outcome is written to `system_admin_audit`.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  events: [] as string[],
  statements: [] as { sql: string; params: readonly unknown[] }[],
  pooled: [] as { sql: string; params: readonly unknown[] }[],
  existingFingerprint: null as string | null,
  operatorOk: true,
  effectiveAdmins: 2,
  target: null as null | {
    role: string | null;
    banned: boolean | null;
    ban_expires: Date | null;
    name: string;
    email: string | null;
    has_feishu_identity: boolean;
  },
  failRecord: false,
}));

const client = vi.hoisted(() => ({
  release: () => { db.events.push("release"); },
  query: async (sql: string, params: readonly unknown[] = []) => {
    const text = sql.replace(/\s+/g, " ").trim();
    db.statements.push({ sql: text, params });
    db.events.push(text.split(" ").slice(0, 3).join(" "));
    if (text.startsWith("select request_fingerprint from system_admin_operation")) {
      return db.existingFingerprint === null
        ? { rowCount: 0, rows: [] }
        : { rowCount: 1, rows: [{ request_fingerprint: db.existingFingerprint }] };
    }
    if (text.startsWith("select role = 'system_admin'")) return { rowCount: 1, rows: [{ ok: db.operatorOk }] };
    if (text.startsWith("select role, banned, ban_expires, name, email")) {
      return db.target ? { rowCount: 1, rows: [db.target] } : { rowCount: 0, rows: [] };
    }
    if (text.startsWith("select count(*)::int as n")) return { rowCount: 1, rows: [{ n: db.effectiveAdmins }] };
    return { rowCount: 0, rows: [] };
  },
}));

const pool = vi.hoisted(() => ({
  connect: async () => client,
  query: async (sql: string, params: readonly unknown[] = []) => {
    const text = sql.replace(/\s+/g, " ").trim();
    db.pooled.push({ sql: text, params });
    db.events.push("pool.query");
    if (db.failRecord) throw new Error("database unavailable");
    return { rowCount: 1, rows: [] };
  },
}));

vi.mock("@megaui/database", async importOriginal => ({
  ...(await importOriginal<typeof import("@megaui/database")>()),
  getPool: () => pool,
}));
vi.mock("@/lib/auth", () => ({
  getAuth: () => {
    throw new Error("the ban flow must not read sessions here");
  },
}));
vi.mock("@/lib/system-admin/gate", () => ({
  requireSystemAdmin: async () => ({ kind: "legacy", userId: "admin-1", sessionId: "admin-session" }),
}));

import { MegaStableConflictError } from "@megaui/engine";

import {
  MEGA2_CREDENTIAL_REVOCATION_ACTION,
  MEGA2_CREDENTIAL_REVOCATION_RECORD_FAILED,
  mega2CredentialRevocationAudit,
  setSystemAdminBanned,
} from "@/lib/system-admin/ban";

const BASE = "http://mega2.test";
const BEARER = "internal-admin-bearer-0123456789abcdef";
const TARGET = "user-42";
const OPERATION = "11111111-1111-4111-8111-111111111111";
const OPERATOR_HEADERS = new Headers({ cookie: "better-auth.session_token=operator-cookie" });

const fetchMock = vi.fn<typeof fetch>();

function revokedResponse(tokens: number, keys: number): Response {
  return new Response(
    JSON.stringify({ req_result: true, data: { revoked_tokens: tokens, revoked_ssh_keys: keys }, err_message: "" }),
    { status: 200 },
  );
}

function ban(banned = true) {
  return setSystemAdminBanned({ headers: OPERATOR_HEADERS, targetUserId: TARGET, banned, operationId: OPERATION });
}

function recordStatement() {
  const record = db.pooled.find(entry => entry.sql.includes("insert into system_admin_audit"));
  expect(record, "revocation outcome recorded").toBeDefined();
  const [, actorUserId, operationId, targetUserId, targetRef, result, resultJson, action, reasonCode] = record!.params;
  return { sql: record!.sql, actorUserId, operationId, targetUserId, targetRef, result, resultJson: JSON.parse(String(resultJson)), action, reasonCode };
}

beforeEach(() => {
  db.events = [];
  db.statements = [];
  db.pooled = [];
  db.existingFingerprint = null;
  db.operatorOk = true;
  db.effectiveAdmins = 2;
  db.failRecord = false;
  db.target = {
    role: null,
    banned: false,
    ban_expires: null,
    name: "Bea Example",
    email: "bea@example.test",
    has_feishu_identity: true,
  };
  vi.stubEnv("AUTH_MODE", "legacy");
  vi.stubEnv("AUTH_PROVIDER", "");
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", BASE);
  vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
  fetchMock.mockImplementation(async () => {
    db.events.push("fetch");
    return revokedResponse(2, 1);
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

describe("ban -> Mega2 credential revocation", () => {
  it("revokes fs_<userId> with the internal Bearer after commit and records the outcome", async () => {
    await expect(ban()).resolves.toEqual({
      banned: true,
      mega2CredentialRevocation: { status: "revoked", revokedTokens: 2, revokedSshKeys: 1 },
    });

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}/api/v1/admin/users/fs_${TARGET}/credentials/revoke-all`);
    expect(init?.method).toBe("POST");
    expect(init?.body).toBe("{}");
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${BEARER}`);
    expect(headers.get("cookie")).toBeNull();

    // The ban transaction (session revocation included) committed and released its
    // connection before Mega2 was called; the outcome is written afterwards.
    const commit = db.events.indexOf("commit");
    expect(db.statements.some(entry => entry.sql === `delete from "session" where user_id = $1`)).toBe(true);
    expect(db.statements.some(entry => entry.sql === "delete from system_admin_session where user_id = $1")).toBe(true);
    expect(commit).toBeGreaterThan(-1);
    expect(db.events.indexOf("release")).toBeGreaterThan(commit);
    expect(db.events.indexOf("fetch")).toBeGreaterThan(db.events.indexOf("release"));
    expect(db.events.indexOf("pool.query")).toBeGreaterThan(db.events.indexOf("fetch"));

    const record = recordStatement();
    expect(record.sql).toContain("update system_admin_operation");
    expect(record).toMatchObject({
      actorUserId: "admin-1",
      operationId: OPERATION,
      targetUserId: TARGET,
      targetRef: `fs_${TARGET}`,
      result: "success",
      action: MEGA2_CREDENTIAL_REVOCATION_ACTION,
      reasonCode: "REVOKED:tokens=2,ssh_keys=1",
      resultJson: { status: "revoked", revokedTokens: 2, revokedSshKeys: 1 },
    });
    expect(JSON.stringify(db.pooled)).not.toContain(BEARER);
  });

  it("uses fs_<userId> in Feishu mode even without a Feishu identity row", async () => {
    vi.stubEnv("AUTH_MODE", "enterprise");
    vi.stubEnv("AUTH_PROVIDER", "feishu");
    db.target = { ...db.target!, has_feishu_identity: false };
    await ban();
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/users/fs_${TARGET}/credentials/revoke-all`);
  });

  it("derives a legacy user's principal with deriveMega2Actor", async () => {
    db.target = { ...db.target!, has_feishu_identity: false, name: "bea", email: "bea@example.test" };
    await ban();
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/users/bea/credentials/revoke-all`);
    expect(recordStatement().targetRef).toBe("bea");

    fetchMock.mockClear();
    db.pooled = [];
    db.target = { ...db.target!, name: "  ", email: "  carol  @example.test" };
    await ban();
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/users/carol/credentials/revoke-all`);
  });

  it("records SKIPPED:NO_PRINCIPAL when a legacy user derives no Mega2 user name", async () => {
    db.target = { ...db.target!, has_feishu_identity: false, name: "", email: "no-at-sign" };
    await expect(ban()).resolves.toEqual({
      banned: true,
      mega2CredentialRevocation: { status: "skipped", reason: "no_principal" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(recordStatement()).toMatchObject({ targetRef: null, result: "rejected", reasonCode: "SKIPPED:NO_PRINCIPAL" });
  });

  it("forwards only the operator cookie when no Bearer is configured", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", "");
    await ban();
    const headers = new Headers(fetchMock.mock.calls[0]![1]?.headers);
    expect(headers.get("cookie")).toBe("better-auth.session_token=operator-cookie");
    expect(headers.get("authorization")).toBeNull();
  });

  it("still bans and records SKIPPED:UNCONFIGURED when Mega2 is not configured", async () => {
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "");
    await expect(ban()).resolves.toEqual({
      banned: true,
      mega2CredentialRevocation: { status: "skipped", reason: "unconfigured" },
    });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(recordStatement()).toMatchObject({
      targetRef: `fs_${TARGET}`,
      result: "rejected",
      reasonCode: "SKIPPED:UNCONFIGURED",
      resultJson: { status: "skipped", reason: "unconfigured" },
    });
  });

  it("still bans and records upstream_failed when Mega2 refuses", async () => {
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ req_result: false, data: null, err_message: "invalid internal admin token" }),
      { status: 403 },
    ));
    const result = await ban();
    expect(result).toMatchObject({ banned: true, mega2CredentialRevocation: { status: "failed", code: "MEGA2_REJECTED", statusCode: 403 } });
    expect(recordStatement()).toMatchObject({
      result: "upstream_failed",
      reasonCode: "MEGA2_REJECTED:403",
      resultJson: { status: "failed", code: "MEGA2_REJECTED", statusCode: 403 },
    });
    expect(db.statements.some(entry => entry.sql.startsWith(`update "user" set banned = true`))).toBe(true);
  });

  it("still bans when the outcome cannot be recorded, logging only a stable key", async () => {
    db.failRecord = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(ban()).resolves.toMatchObject({ banned: true, mega2CredentialRevocation: { status: "revoked" } });
    expect(log).toHaveBeenCalledWith(MEGA2_CREDENTIAL_REVOCATION_RECORD_FAILED);
  });

  it("does not revoke on unban", async () => {
    await expect(ban(false)).resolves.toEqual({ banned: false });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.pooled).toEqual([]);
  });

  it("does not revoke when the last system admin is refused", async () => {
    db.target = { ...db.target!, role: "system_admin" };
    db.effectiveAdmins = 1;
    const error = await ban().catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(MegaStableConflictError);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.pooled).toEqual([]);
  });

  it("does not revoke again when the operation is replayed", async () => {
    const { createHash } = await import("node:crypto");
    db.existingFingerprint = createHash("sha256").update(`${TARGET}\ntrue`).digest("hex");
    await expect(ban()).resolves.toEqual({ banned: true });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.pooled).toEqual([]);
  });
});

describe("mega2CredentialRevocationAudit", () => {
  it("maps every outcome to an audit result and reason code", () => {
    expect(mega2CredentialRevocationAudit({ status: "revoked", revokedTokens: 0, revokedSshKeys: 4 }))
      .toEqual({ result: "success", reasonCode: "REVOKED:tokens=0,ssh_keys=4" });
    expect(mega2CredentialRevocationAudit({ status: "skipped", reason: "unconfigured" }))
      .toEqual({ result: "rejected", reasonCode: "SKIPPED:UNCONFIGURED" });
    expect(mega2CredentialRevocationAudit({ status: "failed", code: "MEGA2_ADMIN_BEARER_INVALID", message: "m", statusCode: null }))
      .toEqual({ result: "rejected", reasonCode: "MEGA2_ADMIN_BEARER_INVALID" });
    expect(mega2CredentialRevocationAudit({ status: "failed", code: "MEGA2_REJECTED", message: "m", statusCode: 503 }))
      .toEqual({ result: "upstream_failed", reasonCode: "MEGA2_REJECTED:503" });
    expect(mega2CredentialRevocationAudit({ status: "failed", code: "MEGA2_UNREACHABLE", message: "m", statusCode: null }))
      .toEqual({ result: "unknown", reasonCode: "MEGA2_UNREACHABLE" });
    expect(mega2CredentialRevocationAudit({ status: "failed", code: "MEGA2_INVALID_RESPONSE", message: "m", statusCode: 200 }))
      .toEqual({ result: "unknown", reasonCode: "MEGA2_INVALID_RESPONSE" });
  });
});
