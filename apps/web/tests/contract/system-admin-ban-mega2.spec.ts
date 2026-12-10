// ADM-21 (contract, real PostgreSQL): a ban revokes the target's Mega2 credentials
// through `POST /api/v1/admin/users/{principal}/credentials/revoke-all` with the
// internal admin Bearer, records the outcome in `system_admin_audit` and the
// operation's `result_json`, and closes `/api/internal/collab/access` for the
// banned user (an expired ban or an unban reopens it).
import { randomUUID } from "node:crypto";
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { POST as collabAccessPost } from "@/app/api/internal/collab/access/route";
import { POST as megaPost } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-ban-mega2.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const PASSWORD = "adm21-password-long-enough";
const ADMIN_BEARER = "adm21-internal-admin-bearer-0123456789";
const COLLAB_TOKEN = "adm21-collab-internal-token";
let isolated: IsolatedPostgres | undefined;
let mega2: Server | undefined;

interface Mega2Request {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | null;
  readonly cookie: string | null;
  readonly body: string;
}
const received: Mega2Request[] = [];

function handleMega2(req: IncomingMessage, res: ServerResponse): void {
  let body = "";
  req.on("data", chunk => { body += String(chunk); });
  req.on("end", () => {
    received.push({
      method: req.method ?? "",
      url: req.url ?? "",
      authorization: req.headers.authorization ?? null,
      cookie: req.headers.cookie ?? null,
      body,
    });
    if (req.method === "POST" && /^\/api\/v1\/admin\/users\/[^/]+\/credentials\/revoke-all$/.test(req.url ?? "")) {
      if (req.headers.authorization !== `Bearer ${ADMIN_BEARER}`) {
        res.writeHead(403, { "content-type": "application/json" });
        res.end(JSON.stringify({ req_result: false, data: null, err_message: "forbidden" }));
        return;
      }
      res.writeHead(200, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: true, data: { revoked_tokens: 2, revoked_ssh_keys: 1 }, err_message: "" }));
      return;
    }
    res.writeHead(404);
    res.end("missing");
  });
}

async function signUp(email: string, name: string): Promise<{ cookie: string; userId: string; sessionId: string }> {
  const response = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN },
    body: JSON.stringify({ email, password: PASSWORD, name }),
  }));
  expect(response.status).toBe(200);
  const cookie = response.headers.getSetCookie().find(entry => entry.startsWith("better-auth.session_token="))?.split(";", 1)[0];
  if (!cookie) throw new Error("sign-up issued no cookie");
  const userId = (await getPool().query<{ id: string }>(`select id from "user" where email = $1`, [email])).rows[0]!.id;
  const sessionId = (await getPool().query<{ id: string }>(`select id from "session" where user_id = $1`, [userId])).rows[0]!.id;
  return { cookie, userId, sessionId };
}

async function postBan(cookie: string, userId: string, banned: boolean): Promise<{ status: number; body: unknown; operationId: string }> {
  const operationId = randomUUID();
  const response = await megaPost(new Request(`${ORIGIN}/api/mega/system-admin/users/${userId}/ban`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: ORIGIN, cookie },
    body: JSON.stringify({ banned, operationId }),
  }), { params: Promise.resolve({ segments: ["system-admin", "users", userId, "ban"] }) });
  // The BFF wraps a handler result in its `{ data }` envelope.
  const envelope = await response.json() as { data?: unknown };
  return { status: response.status, body: envelope.data, operationId };
}

async function collabAccess(docId: string, userId: string): Promise<unknown> {
  const response = await collabAccessPost(new Request(`${ORIGIN}/api/internal/collab/access`, {
    method: "POST",
    headers: { authorization: `Bearer ${COLLAB_TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ docId, userId }),
  }));
  expect(response.status).toBe(200);
  return response.json();
}

describe("ADM-21 ban revokes Mega2 credentials and collab access", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [
      () => closeDatabaseClient(),
      () => isolated?.destroy(),
      () => new Promise<void>(resolve => (mega2 ? mega2.close(() => resolve()) : resolve())),
    ]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-21 Mega2 cleanup failed");
  }, 120_000);

  it("revokes by principal with the internal Bearer, audits it, and denies collab access", async () => {
    mega2 = createServer(handleMega2);
    await new Promise<void>(resolve => mega2!.listen(0, "127.0.0.1", resolve));
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm21-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
      MEGA2_PUBLIC_BASE_URL: `http://127.0.0.1:${(mega2.address() as AddressInfo).port}`,
      MEGA2_INTERNAL_ADMIN_BEARER: ADMIN_BEARER,
      MEGA_COLLAB_INTERNAL_TOKEN: COLLAB_TOKEN,
    });
    delete process.env.AUTH_PROVIDER;

    const ada = await signUp("ada@example.com", "ada");
    const bea = await signUp("bea@example.com", "bea");
    const cy = await signUp("cy@example.com", "Cy Feishu");
    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [ada.userId]);
    await getPool().query(`insert into system_admin_session (session_id, user_id) values ($1, $2)`, [ada.sessionId, ada.userId]);
    await getPool().query(
      `insert into feishu_identities (app_id, open_id_hmac, user_id) values ('cli_adm21', $1, $2)`,
      ["a".repeat(64), cy.userId],
    );
    await getPool().query(
      `insert into mega_docs (id, title, author_id) values ('doc-adm21', 'ADM-21 doc', $1)`,
      [bea.userId],
    );

    // Before the ban the author may edit the document over collab.
    expect(await collabAccess("doc-adm21", bea.userId)).toEqual({ allow: true, readOnly: false, role: "owner", reason: "editor" });

    // Legacy user: the principal is the deriveMega2Actor user name.
    const banned = await postBan(ada.cookie, bea.userId, true);
    expect(banned.status).toBe(200);
    expect(banned.body).toEqual({
      banned: true,
      mega2CredentialRevocation: { status: "revoked", revokedTokens: 2, revokedSshKeys: 1 },
    });
    expect(received).toEqual([{
      method: "POST",
      url: "/api/v1/admin/users/bea/credentials/revoke-all",
      authorization: `Bearer ${ADMIN_BEARER}`,
      cookie: null,
      body: "{}",
    }]);
    expect((await getPool().query(`select count(*)::int as n from "session" where user_id = $1`, [bea.userId])).rows[0]!.n).toBe(0);
    const audit = await getPool().query(
      `select actor_user_id, target_user_id, target_ref, result, reason_code
         from system_admin_audit where action = 'mega2.user.credentials.revoke_all'`,
    );
    expect(audit.rows).toEqual([{
      actor_user_id: ada.userId,
      target_user_id: bea.userId,
      target_ref: "bea",
      result: "success",
      reason_code: "REVOKED:tokens=2,ssh_keys=1",
    }]);
    const operation = await getPool().query<{ result_json: unknown }>(
      `select result_json from system_admin_operation where id = $1`,
      [banned.operationId],
    );
    expect(operation.rows[0]!.result_json).toEqual({
      http_status: 200,
      banned: true,
      mega2CredentialRevocation: { status: "revoked", revokedTokens: 2, revokedSshKeys: 1 },
    });

    // The previously valid collab user ID is now denied with the existing deny shape.
    expect(await collabAccess("doc-adm21", bea.userId)).toEqual({ allow: false, readOnly: true, role: "none", reason: "no_access" });

    // An expired ban no longer denies; a future expiry still does.
    await getPool().query(`update "user" set ban_expires = now() - interval '1 minute' where id = $1`, [bea.userId]);
    expect(await collabAccess("doc-adm21", bea.userId)).toMatchObject({ allow: true, role: "owner" });
    await getPool().query(`update "user" set ban_expires = now() + interval '1 hour' where id = $1`, [bea.userId]);
    expect(await collabAccess("doc-adm21", bea.userId)).toMatchObject({ allow: false, reason: "no_access" });

    // Unban reopens collab access and revokes nothing.
    expect((await postBan(ada.cookie, bea.userId, false)).body).toEqual({ banned: false });
    expect(received).toHaveLength(1);
    expect(await collabAccess("doc-adm21", bea.userId)).toMatchObject({ allow: true, role: "owner" });

    // A user with a Feishu identity is revoked as fs_<user ID>.
    expect((await postBan(ada.cookie, cy.userId, true)).status).toBe(200);
    expect(received).toHaveLength(2);
    expect(received[1]).toMatchObject({
      url: `/api/v1/admin/users/${encodeURIComponent(`fs_${cy.userId}`)}/credentials/revoke-all`,
      authorization: `Bearer ${ADMIN_BEARER}`,
      cookie: null,
    });
    const feishuAudit = await getPool().query(
      `select target_ref from system_admin_audit where action = 'mega2.user.credentials.revoke_all' and target_user_id = $1`,
      [cy.userId],
    );
    expect(feishuAudit.rows).toEqual([{ target_ref: `fs_${cy.userId}` }]);
  }, 180_000);
});
