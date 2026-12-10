// ADM-19 + Mega2 Cedar bootstrap: after a Feishu login proof commits and its connection is
// released, a user who is `system_admin` (already, or promoted by a pending bootstrap email
// in that transaction) is bootstrapped as Mega2's Cedar root admin `fs_<user ID>`. Regular
// users and impersonated sessions trigger nothing, and no Mega2 or audit failure blocks the
// sign-in. The pool is a scripted fake (no database) that runs the real
// `consumeSystemAdminBootstrap` and records every statement in order.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const db = vi.hoisted(() => ({
  events: [] as string[],
  statements: [] as { sql: string; params: readonly unknown[] }[],
  pooled: [] as { sql: string; params: readonly unknown[] }[],
  impersonatedBy: null as string | null,
  emailMatches: true,
  role: "system_admin" as string | null,
  pendingBootstrap: false,
  emailHolders: 1,
  failCredential: false,
  failAudit: false,
  released: [] as unknown[],
}));

const client = vi.hoisted(() => ({
  release: (reason?: unknown) => {
    db.released.push(reason);
    db.events.push("release");
  },
  query: async (sql: string, params: readonly unknown[] = []) => {
    const text = sql.replace(/\s+/g, " ").trim();
    db.statements.push({ sql: text, params });
    db.events.push(text === "begin" || text === "commit" || text === "rollback" ? text : "tx.query");
    if (text.startsWith(`select impersonated_by from "session"`)) {
      return { rowCount: 1, rows: [{ impersonated_by: db.impersonatedBy }] };
    }
    if (text.startsWith(`select lower($1 COLLATE "C") = lower(email COLLATE "C") as match, role`)) {
      return { rowCount: 1, rows: [{ match: db.emailMatches, role: db.role }] };
    }
    if (text.startsWith(`select count(*)::int as n from "user"`)) {
      return { rowCount: 1, rows: [{ n: db.emailHolders }] };
    }
    if (text.startsWith("select 1 from system_admin_login_proof proof")) return { rowCount: 1, rows: [{}] };
    if (text.startsWith("update system_admin_bootstrap set consumed_at")) {
      const consumed = db.pendingBootstrap ? 1 : 0;
      db.pendingBootstrap = false;
      return { rowCount: consumed, rows: [] };
    }
    if (text.startsWith(`update "user" set role = 'system_admin'`)) {
      db.role = "system_admin";
      return { rowCount: 1, rows: [] };
    }
    if (text.startsWith(`select role from "user" where id = $1`)) return { rowCount: 1, rows: [{ role: db.role }] };
    if (text.startsWith("insert into system_admin_session") && db.failCredential) throw new Error("credential blocked");
    return { rowCount: 1, rows: [] };
  },
}));

const pool = vi.hoisted(() => ({
  connect: async () => client,
  query: async (sql: string, params: readonly unknown[] = []) => {
    db.pooled.push({ sql: sql.replace(/\s+/g, " ").trim(), params });
    db.events.push("pool.query");
    if (db.failAudit) throw new Error("audit table unavailable");
    return { rowCount: 1, rows: [] };
  },
}));

vi.mock("@megaui/database", async importOriginal => ({
  ...(await importOriginal<typeof import("@megaui/database")>()),
  getPool: () => pool,
}));

import {
  MEGA2_CEDAR_BOOTSTRAP_ACTION,
  MEGA2_CEDAR_BOOTSTRAP_RECORD_FAILED,
  mega2CedarBootstrapAudit,
  recordFeishuLoginProof,
} from "@/lib/system-admin/login-proof";

const BASE = "http://mega2.test";
const BEARER = "cedar-internal-admin-bearer-0123456789";
const USER = "user-7";
const INPUT = { userId: USER, sessionId: "session-7", email: "ada@example.com" } as const;
const fetchMock = vi.fn<typeof fetch>();

function bootstrappedResponse(removed: string[] = ["placeholder-admin"]): Response {
  return new Response(JSON.stringify({
    req_result: true,
    data: { bootstrapped: true, username: `fs_${USER}`, removed_placeholders: removed },
    err_message: "",
  }), { status: 200 });
}

function auditRows() {
  return db.pooled
    .filter(entry => entry.sql.startsWith("insert into system_admin_audit"))
    .map(entry => {
      const [, actorUserId, action, targetRef, result, reasonCode] = entry.params;
      return { sql: entry.sql, actorUserId, action, targetRef, result, reasonCode };
    });
}

function wrote(prefix: string): boolean {
  return db.statements.some(entry => entry.sql.startsWith(prefix));
}

beforeEach(() => {
  Object.assign(db, {
    events: [],
    statements: [],
    pooled: [],
    impersonatedBy: null,
    emailMatches: true,
    role: "system_admin",
    pendingBootstrap: false,
    emailHolders: 1,
    failCredential: false,
    failAudit: false,
    released: [],
  });
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", BASE);
  vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
  fetchMock.mockImplementation(async () => {
    db.events.push("fetch");
    return bootstrappedResponse();
  });
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

describe("recordFeishuLoginProof -> Mega2 Cedar root-admin bootstrap", () => {
  it("bootstraps fs_<userId> for a system admin after commit and release, then records the audit row", async () => {
    await expect(recordFeishuLoginProof(INPUT)).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}/api/v1/admin/cedar/bootstrap-root-admin`);
    expect(JSON.parse(String(init?.body))).toEqual({ username: `fs_${USER}` });
    const headers = new Headers(init?.headers);
    expect(headers.get("authorization")).toBe(`Bearer ${BEARER}`);
    expect(headers.get("cookie")).toBeNull();

    // The proof transaction (login proof + admin credential) committed and the connection was
    // released before Mega2 was called; the audit row is written afterwards, outside it.
    expect(wrote("insert into system_admin_login_proof")).toBe(true);
    expect(wrote("insert into system_admin_session")).toBe(true);
    const commit = db.events.indexOf("commit");
    expect(commit).toBeGreaterThan(-1);
    expect(db.events.indexOf("release")).toBeGreaterThan(commit);
    expect(db.events.indexOf("fetch")).toBeGreaterThan(db.events.indexOf("release"));
    expect(db.events.indexOf("pool.query")).toBeGreaterThan(db.events.indexOf("fetch"));
    expect(db.released).toHaveLength(1);
    expect(db.released[0]).toBeInstanceOf(Error);

    expect(auditRows()).toEqual([{
      sql: expect.stringContaining("(id, actor_user_id, actor_kind, action, target_user_id, target_ref, result, reason_code)"),
      actorUserId: USER,
      action: MEGA2_CEDAR_BOOTSTRAP_ACTION,
      targetRef: `fs_${USER}`,
      result: "success",
      reasonCode: "BOOTSTRAPPED:removed_placeholders=1",
    }]);
    expect(JSON.stringify(db.pooled)).not.toContain(BEARER);
  });

  it("bootstraps a user just promoted by a pending bootstrap email in the same transaction", async () => {
    db.role = "user";
    db.pendingBootstrap = true;
    await recordFeishuLoginProof(INPUT);
    expect(wrote(`update "user" set role = 'system_admin'`)).toBe(true);
    expect(wrote("insert into system_admin_session")).toBe(true);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ username: `fs_${USER}` });
    expect(db.events.indexOf("fetch")).toBeGreaterThan(db.events.indexOf("release"));
  });

  it("does not bootstrap a regular user", async () => {
    db.role = "user";
    await recordFeishuLoginProof(INPUT);
    expect(wrote("insert into system_admin_login_proof")).toBe(true);
    expect(wrote("insert into system_admin_session")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.pooled).toEqual([]);
  });

  it("does not bootstrap when the bootstrap email is held by several users", async () => {
    db.role = "user";
    db.pendingBootstrap = true;
    db.emailHolders = 2;
    await recordFeishuLoginProof(INPUT);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not bootstrap an impersonated session, even of a system admin", async () => {
    db.impersonatedBy = "other-admin";
    await recordFeishuLoginProof(INPUT);
    expect(wrote("insert into system_admin_login_proof")).toBe(false);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.pooled).toEqual([]);
  });

  it("does not bootstrap when the verified email does not match the account", async () => {
    db.emailMatches = false;
    await recordFeishuLoginProof(INPUT);
    expect(wrote("delete from system_admin_login_proof")).toBe(true);
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it("does not bootstrap (and still fails the sign-in) when the proof transaction fails", async () => {
    db.failCredential = true;
    await expect(recordFeishuLoginProof(INPUT)).rejects.toThrow("credential blocked");
    expect(db.events).toContain("rollback");
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.pooled).toEqual([]);
  });

  it("treats 409 already-bootstrapped as a silent no-op", async () => {
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ req_result: false, data: null, err_message: "already bootstrapped" }),
      { status: 409 },
    ));
    await expect(recordFeishuLoginProof(INPUT)).resolves.toBeUndefined();
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(auditRows()).toEqual([]);
  });

  it("skips silently without a request when Mega2 is unconfigured", async () => {
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", "");
    await expect(recordFeishuLoginProof(INPUT)).resolves.toBeUndefined();
    vi.stubEnv("MEGA2_INTERNAL_ADMIN_BEARER", BEARER);
    vi.stubEnv("MEGA2_PUBLIC_BASE_URL", "");
    await expect(recordFeishuLoginProof(INPUT)).resolves.toBeUndefined();
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.pooled).toEqual([]);
  });

  it("keeps the sign-in when Mega2 is unreachable and records an unknown outcome", async () => {
    fetchMock.mockRejectedValue(new TypeError("fetch failed"));
    await expect(recordFeishuLoginProof(INPUT)).resolves.toBeUndefined();
    expect(auditRows()).toMatchObject([{ result: "unknown", reasonCode: "MEGA2_UNREACHABLE", targetRef: `fs_${USER}` }]);
  });

  it("keeps the sign-in when Mega2 refuses and records upstream_failed", async () => {
    for (const status of [401, 403, 503]) {
      db.pooled = [];
      fetchMock.mockResolvedValue(new Response("refused", { status }));
      await expect(recordFeishuLoginProof(INPUT)).resolves.toBeUndefined();
      expect(auditRows()).toMatchObject([{ result: "upstream_failed", reasonCode: `MEGA2_REJECTED:${status}` }]);
    }
  });

  it("keeps the sign-in when the audit row cannot be written, logging only a stable key", async () => {
    db.failAudit = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(recordFeishuLoginProof(INPUT)).resolves.toBeUndefined();
    expect(log).toHaveBeenCalledTimes(1);
    expect(log).toHaveBeenCalledWith(MEGA2_CEDAR_BOOTSTRAP_RECORD_FAILED);
  });
});

describe("mega2CedarBootstrapAudit", () => {
  it("writes a row only for bootstrapped and failed outcomes", () => {
    expect(mega2CedarBootstrapAudit({ status: "skipped", reason: "unconfigured" })).toBeNull();
    expect(mega2CedarBootstrapAudit({ status: "skipped", reason: "invalid_principal" })).toBeNull();
    expect(mega2CedarBootstrapAudit({ status: "already_bootstrapped" })).toBeNull();
    expect(mega2CedarBootstrapAudit({ status: "bootstrapped", username: "fs_u", removedPlaceholders: [] }))
      .toEqual({ result: "success", reasonCode: "BOOTSTRAPPED:removed_placeholders=0" });
    expect(mega2CedarBootstrapAudit({ status: "failed", code: "MEGA2_ADMIN_BEARER_INVALID", message: "m" }))
      .toEqual({ result: "rejected", reasonCode: "MEGA2_ADMIN_BEARER_INVALID" });
    expect(mega2CedarBootstrapAudit({ status: "failed", code: "MEGA2_REJECTED", message: "m", statusCode: 403 }))
      .toEqual({ result: "upstream_failed", reasonCode: "MEGA2_REJECTED:403" });
    expect(mega2CedarBootstrapAudit({ status: "failed", code: "MEGA2_REDIRECT", message: "m", statusCode: 302 }))
      .toEqual({ result: "upstream_failed", reasonCode: "MEGA2_REDIRECT:302" });
    expect(mega2CedarBootstrapAudit({ status: "failed", code: "MEGA2_REDIRECT", message: "m" }))
      .toEqual({ result: "upstream_failed", reasonCode: "MEGA2_REDIRECT" });
    expect(mega2CedarBootstrapAudit({ status: "failed", code: "MEGA2_UNREACHABLE", message: "m" }))
      .toEqual({ result: "unknown", reasonCode: "MEGA2_UNREACHABLE" });
    expect(mega2CedarBootstrapAudit({ status: "failed", code: "MEGA2_INVALID_RESPONSE", message: "m", statusCode: 200 }))
      .toEqual({ result: "unknown", reasonCode: "MEGA2_INVALID_RESPONSE" });
  });
});
