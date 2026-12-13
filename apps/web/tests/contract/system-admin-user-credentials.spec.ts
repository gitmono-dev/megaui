// Per-user Mega2 credential administration (contract, real PostgreSQL + fake Mega2): the
// registered `system-admin/users/{userId}/credentials|tokens|ssh` routes resolve the local
// user to their Mega2 principal, forward only the operator cookie for list/delete, use the
// internal Bearer for revoke-all, and audit every revocation.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, describe, expect, it, vi } from "vitest";

const operator = vi.hoisted(() => ({ kind: "feishu", userId: "admin-1", sessionId: "s-1" }));

vi.mock("@/lib/system-admin/gate", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/system-admin/gate")>()),
  requireSystemAdmin: async () => operator,
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import "@/lib/adapter/handlers/register";
import { dispatchMegaRequest } from "@/lib/adapter/dispatch";
import { mapMegaErrorToHttpResponse } from "@/lib/adapter/errors";
import type { MegaHttpFailureBody } from "@/lib/adapter/envelope";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-user-credentials.spec.ts: a docker daemon is required.");
}

const COOKIE = "better-auth.session_token=operator";
const BEARER = "user-credentials-internal-admin-bearer-0123";
let isolated: IsolatedPostgres | undefined;
let mega2: Server | undefined;

const store = new Map<string, { tokens: number[]; keys: number[] }>([["fs_u-1", { tokens: [7, 8], keys: [3] }], ["bob", { tokens: [], keys: [] }]]);
const seen: { method: string; url: string; cookie: string | null; authorization: string | null }[] = [];

function reply(res: ServerResponse, status: number, data: unknown, message = ""): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ req_result: status < 300, data: status < 300 ? data : null, err_message: message }));
}

function handleMega2(req: IncomingMessage, res: ServerResponse): void {
  req.resume();
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://mega2");
    seen.push({ method: req.method ?? "", url: url.pathname, cookie: req.headers.cookie ?? null, authorization: req.headers.authorization ?? null });
    if (url.pathname === "/api/v1/admin/me") return reply(res, 200, { is_admin: req.headers.cookie === COOKIE && operator.kind === "feishu" });
    if (url.pathname === "/api/v1/user/token/list" || url.pathname === "/api/v1/user/ssh/list") return reply(res, 200, []);
    if (url.pathname === "/api/v1/user/token/9" && req.method === "DELETE") return reply(res, 200, null);
    const match = url.pathname.match(/^\/api\/v1\/admin\/users\/([^/]+)\/(.+)$/);
    if (!match) return reply(res, 404, null, "not found");
    const user = decodeURIComponent(match[1]!);
    const entry = store.get(user);
    if (!entry) return reply(res, 404, null, "user not found");
    const rest = match[2]!;
    if (rest === "credentials/revoke-all" && req.method === "POST") {
      if (req.headers.authorization !== `Bearer ${BEARER}`) return reply(res, 403, null, "invalid internal admin token");
      const result = { revoked_tokens: entry.tokens.length, revoked_ssh_keys: entry.keys.length };
      store.set(user, { tokens: [], keys: [] });
      return reply(res, 200, result);
    }
    if (req.headers.cookie !== COOKIE) return reply(res, 401, null, "login required");
    if (rest === "credentials" && req.method === "GET") {
      return reply(res, 200, {
        tokens: entry.tokens.map(id => ({ id, token: `mega_${id}-******-x`, created_at: 1_700_000_000, expires_at: id === 7 ? "2027-03-10T00:00:00Z" : null })),
        ssh_keys: entry.keys.map(id => ({ id, title: `key-${id}`, ssh_key: "ssh-ed25519 AAAA", finger: `SHA256:${id}`, created_at: 1_700_000_000 })),
      });
    }
    const removal = rest.match(/^(tokens|ssh)\/(\d+)$/);
    if (removal && req.method === "DELETE") {
      const list = removal[1] === "tokens" ? entry.tokens : entry.keys;
      const id = Number(removal[2]);
      const deleted = list.includes(id);
      if (removal[1] === "tokens") entry.tokens = list.filter(value => value !== id);
      else entry.keys = list.filter(value => value !== id);
      return reply(res, 200, { deleted });
    }
    return reply(res, 404, null, "not found");
  });
}

type BffResult = { status: number; data: Record<string, unknown>; error: MegaHttpFailureBody["error"] };

async function bff(method: "GET" | "POST" | "DELETE", path: string, body?: unknown): Promise<BffResult> {
  try {
    const data = await dispatchMegaRequest({
      method,
      segments: path.split("/"),
      searchParams: new URLSearchParams(),
      body,
      headers: new Headers({ cookie: COOKIE }),
    });
    return { status: 200, data: data as Record<string, unknown>, error: undefined as never };
  } catch (error) {
    const mapped = mapMegaErrorToHttpResponse(error);
    return { status: mapped.status, data: undefined as never, error: mapped.body.error };
  }
}

describe("per-user Mega2 credential administration", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [
      () => closeDatabaseClient(),
      () => isolated?.destroy(),
      () => new Promise<void>(resolve => (mega2 ? mega2.close(() => resolve()) : resolve())),
    ]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    delete process.env.MEGA2_PUBLIC_BASE_URL;
    delete process.env.MEGA2_INTERNAL_ADMIN_BEARER;
    if (errors.length) throw new AggregateError(errors, "credentials BFF cleanup failed");
  }, 120_000);

  it("lists, revokes one, revokes all, and audits", async () => {
    mega2 = createServer(handleMega2);
    await new Promise<void>(resolve => mega2!.listen(0, "127.0.0.1", resolve));
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      DATABASE_URL: isolated.databaseUrl,
      AUTH_MODE: "legacy",
      MEGA2_PUBLIC_BASE_URL: `http://127.0.0.1:${(mega2.address() as AddressInfo).port}`,
      MEGA2_INTERNAL_ADMIN_BEARER: BEARER,
    });
    delete process.env.AUTH_PROVIDER;
    await getPool().query(`insert into "user" (id, name, email, email_verified) values ('u-1', 'Ada', 'ada@example.com', true), ('u-2', 'bob', 'bob@example.com', true)`);
    await getPool().query(`insert into feishu_identities (app_id, open_id_hmac, user_id) values ('cli_creds', $1, 'u-1')`, ["d".repeat(64)]);

    const listed = await bff("GET", "system-admin/users/u-1/credentials");
    expect(listed.status).toBe(200);
    expect(listed.data).toMatchObject({ userId: "u-1", principal: "fs_u-1" });
    expect(listed.data.tokens).toEqual([
      { id: 7, maskedToken: "mega_7-******-x", createdAt: "2023-11-14T22:13:20.000Z", expiresAt: "2027-03-10T00:00:00Z" },
      { id: 8, maskedToken: "mega_8-******-x", createdAt: "2023-11-14T22:13:20.000Z", expiresAt: null },
    ]);
    expect(listed.data.sshKeys).toEqual([{ id: 3, title: "key-3", publicKey: "ssh-ed25519 AAAA", fingerprint: "SHA256:3", createdAt: "2023-11-14T22:13:20.000Z" }]);
    expect((await bff("GET", "system-admin/users/u-2/credentials")).data).toMatchObject({ principal: "bob", tokens: [], sshKeys: [] });
    expect((await bff("GET", "system-admin/users/missing/credentials")).status).toBe(404);

    expect((await bff("DELETE", "system-admin/users/u-1/tokens/7")).data).toEqual({ deleted: true });
    expect((await bff("DELETE", "system-admin/users/u-1/ssh/99")).data).toEqual({ deleted: false });
    expect((await bff("DELETE", "system-admin/users/u-1/tokens/x7")).status).toBe(400);

    const all = await bff("POST", "system-admin/users/u-1/credentials/revoke-all", {});
    expect(all.data).toEqual({ userId: "u-1", principal: "fs_u-1", revokedTokens: 1, revokedSshKeys: 1 });

    // List / delete forward the operator cookie only; revoke-all sends the Bearer only.
    const credentialCalls = seen.filter(request => request.url.startsWith("/api/v1/admin/users/"));
    for (const request of credentialCalls) {
      if (request.url.endsWith("/revoke-all")) {
        expect(request).toMatchObject({ authorization: `Bearer ${BEARER}`, cookie: null });
      } else {
        expect(request).toMatchObject({ authorization: null, cookie: COOKIE });
      }
    }

    const rows = (await getPool().query(
      `select action, actor_user_id, target_user_id, target_ref, result, reason_code from system_admin_audit order by created_at asc, id asc`,
    )).rows;
    expect(rows).toEqual([
      { action: "mega2.user.token.revoke", actor_user_id: "admin-1", target_user_id: "u-1", target_ref: "fs_u-1/tokens/7", result: "success", reason_code: "REVOKED" },
      { action: "mega2.user.ssh.revoke", actor_user_id: "admin-1", target_user_id: "u-1", target_ref: "fs_u-1/ssh/99", result: "rejected", reason_code: "NOT_DELETED" },
      { action: "mega2.user.credentials.revoke_all", actor_user_id: "admin-1", target_user_id: "u-1", target_ref: "fs_u-1", result: "success", reason_code: "REVOKED:tokens=1,ssh_keys=1" },
    ]);

    Object.assign(operator, { kind: "legacy", userId: "u-2" });
    const start = seen.length;
    expect((await bff("GET", "system-admin/users/u-2/credentials")).data).toMatchObject({ personal: true, tokens: [], sshKeys: [] });
    expect((await bff("DELETE", "system-admin/users/u-2/tokens/9")).data).toEqual({ deleted: true });
    expect((await bff("GET", "system-admin/users/u-1/credentials")).status).toBe(403);
    expect((await bff("POST", "system-admin/users/u-2/credentials/revoke-all", {})).status).toBe(403);
    expect(seen.slice(start).every(call => !call.authorization && call.cookie === COOKIE && !call.url.startsWith("/api/v1/admin/users/"))).toBe(true);
  }, 180_000);
});
