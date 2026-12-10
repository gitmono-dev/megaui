// ADM-19 + Mega2 Cedar bootstrap (contract, real PostgreSQL): a Feishu login proof of a
// system admin (including one promoted by a pending bootstrap email in that proof)
// bootstraps Mega2's Cedar root admin as `fs_<user ID>` with the internal Bearer, after the
// proof committed. 409 is a silent no-op; a refusal or an unreachable Mega2 is audited and
// never blocks the sign-in; regular users and impersonated sessions trigger nothing.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { recordFeishuLoginProof } from "@/lib/system-admin/login-proof";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-feishu-cedar-bootstrap.spec.ts: a docker daemon is required.");
}

const BEARER = "adm19-cedar-internal-admin-bearer-0123";
const MANAGED = ["DATABASE_URL", "MEGA2_PUBLIC_BASE_URL", "MEGA2_INTERNAL_ADMIN_BEARER"] as const;
const saved = new Map(MANAGED.map(key => [key, process.env[key]]));
let isolated: IsolatedPostgres | undefined;
let mega2: Server | undefined;

interface Mega2Request {
  readonly method: string;
  readonly url: string;
  readonly authorization: string | null;
  readonly cookie: string | null;
  readonly contentType: string | null;
  readonly body: unknown;
}
const received: Mega2Request[] = [];
let mode: "bootstrap" | "conflict" | "unavailable" = "bootstrap";

function handleMega2(req: IncomingMessage, res: ServerResponse): void {
  let raw = "";
  req.on("data", chunk => { raw += String(chunk); });
  req.on("end", () => {
    let body: unknown = raw;
    try { body = JSON.parse(raw); } catch { /* keep the raw text */ }
    received.push({
      method: req.method ?? "",
      url: req.url ?? "",
      authorization: req.headers.authorization ?? null,
      cookie: req.headers.cookie ?? null,
      contentType: req.headers["content-type"] ?? null,
      body,
    });
    if (req.method !== "POST" || req.url !== "/api/v1/admin/cedar/bootstrap-root-admin") {
      res.writeHead(404);
      res.end("missing");
      return;
    }
    if (req.headers.authorization !== `Bearer ${BEARER}`) {
      res.writeHead(403, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "forbidden" }));
      return;
    }
    if (mode === "unavailable") {
      res.writeHead(503, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "cedar store unavailable" }));
      return;
    }
    if (mode === "conflict") {
      res.writeHead(409, { "content-type": "application/json" });
      res.end(JSON.stringify({ req_result: false, data: null, err_message: "root admin already bootstrapped" }));
      return;
    }
    const username = (body as { username?: string }).username ?? "";
    res.writeHead(200, { "content-type": "application/json" });
    res.end(JSON.stringify({
      req_result: true,
      data: { bootstrapped: true, username, removed_placeholders: ["placeholder-admin"] },
      err_message: "",
    }));
    // Mega2 bootstraps once: later calls are the idempotent 409.
    mode = "conflict";
  });
}

async function user(id: string, email: string, role = "user"): Promise<void> {
  await getPool().query(
    `insert into "user" (id, name, email, email_verified, role) values ($1, $1, $2, true, $3)`,
    [id, email, role],
  );
}

async function session(id: string, userId: string): Promise<void> {
  await getPool().query(
    `insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
     values ($1, now() + interval '1 hour', $2, now(), now(), $3)`,
    [id, `token-${id}`, userId],
  );
}

async function cedarAudit(): Promise<unknown[]> {
  return (await getPool().query(
    `select actor_user_id, actor_kind, target_user_id, target_ref, result, reason_code
       from system_admin_audit where action = 'mega2.cedar.bootstrap_root_admin'
      order by created_at asc, id asc`,
  )).rows;
}

async function hasCredential(sessionId: string): Promise<boolean> {
  return ((await getPool().query(`select 1 from system_admin_session where session_id = $1`, [sessionId])).rowCount ?? 0) === 1;
}

async function roleOf(id: string): Promise<string | null> {
  return (await getPool().query<{ role: string | null }>(`select role from "user" where id = $1`, [id])).rows[0]?.role ?? null;
}

describe("ADM-19 Feishu system-admin sign-in bootstraps the Mega2 Cedar root admin", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [
      () => closeDatabaseClient(),
      () => isolated?.destroy(),
      () => new Promise<void>(resolve => (mega2 ? mega2.close(() => resolve()) : resolve())),
    ]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    for (const [key, value] of saved) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
    if (errors.length) throw new AggregateError(errors, "ADM-19 Cedar bootstrap cleanup failed");
  }, 120_000);

  it("bootstraps once after commit, no-ops on 409, and never blocks the sign-in", async () => {
    mega2 = createServer(handleMega2);
    await new Promise<void>(resolve => mega2!.listen(0, "127.0.0.1", resolve));
    const mega2Url = `http://127.0.0.1:${(mega2.address() as AddressInfo).port}`;
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
    process.env.MEGA2_PUBLIC_BASE_URL = mega2Url;
    process.env.MEGA2_INTERNAL_ADMIN_BEARER = BEARER;

    await user("ada", "ada@example.com");
    await user("bob", "bob@example.com");
    await user("cy", "cy@example.com", "system_admin");
    for (const [id, owner] of [["sess-ada", "ada"], ["sess-ada-2", "ada"], ["sess-bob", "bob"], ["sess-cy-imp", "cy"], ["sess-cy", "cy"], ["sess-cy-2", "cy"]] as const) {
      await session(id, owner);
    }
    await getPool().query(`update "session" set impersonated_by = 'ada' where id = 'sess-cy-imp'`);
    await getPool().query(`insert into system_admin_bootstrap (email_normalized) values ('ada@example.com')`);
    await getPool().query(`insert into system_admin_bootstrap_seal (id) values (1)`);

    // A regular user's proof calls nothing.
    await recordFeishuLoginProof({ userId: "bob", sessionId: "sess-bob", email: "bob@example.com" });
    expect(await roleOf("bob")).toBe("user");
    expect(received).toEqual([]);

    // A pending bootstrap email promotes ada in the proof; she is then bootstrapped as fs_ada.
    await recordFeishuLoginProof({ userId: "ada", sessionId: "sess-ada", email: "ada@example.com" });
    expect(await roleOf("ada")).toBe("system_admin");
    expect(await hasCredential("sess-ada")).toBe(true);
    expect(received).toEqual([{
      method: "POST",
      url: "/api/v1/admin/cedar/bootstrap-root-admin",
      authorization: `Bearer ${BEARER}`,
      cookie: null,
      contentType: "application/json",
      body: { username: "fs_ada" },
    }]);
    expect(await cedarAudit()).toEqual([{
      actor_user_id: "ada",
      actor_kind: "user",
      target_user_id: "ada",
      target_ref: "fs_ada",
      result: "success",
      reason_code: "BOOTSTRAPPED:removed_placeholders=1",
    }]);

    // Her next sign-in gets Mega2's idempotent 409: no new audit row.
    await recordFeishuLoginProof({ userId: "ada", sessionId: "sess-ada-2", email: "ada@example.com" });
    expect(received).toHaveLength(2);
    expect(await hasCredential("sess-ada-2")).toBe(true);
    expect(await cedarAudit()).toHaveLength(1);

    // An impersonated session of a system admin records nothing and calls nothing.
    await recordFeishuLoginProof({ userId: "cy", sessionId: "sess-cy-imp", email: "cy@example.com" });
    expect(received).toHaveLength(2);
    expect(await hasCredential("sess-cy-imp")).toBe(false);

    // Mega2 refusing (503) is audited as upstream_failed; the sign-in proof still commits.
    mode = "unavailable";
    await expect(recordFeishuLoginProof({ userId: "cy", sessionId: "sess-cy", email: "cy@example.com" })).resolves.toBeUndefined();
    expect(received).toHaveLength(3);
    expect(received[2]!.body).toEqual({ username: "fs_cy" });
    expect(await hasCredential("sess-cy")).toBe(true);

    // An unreachable Mega2 (closed port) is audited as unknown; the sign-in proof still commits.
    const closed = createServer();
    await new Promise<void>(resolve => closed.listen(0, "127.0.0.1", resolve));
    const closedPort = (closed.address() as AddressInfo).port;
    await new Promise<void>(resolve => closed.close(() => resolve()));
    process.env.MEGA2_PUBLIC_BASE_URL = `http://127.0.0.1:${closedPort}`;
    await expect(recordFeishuLoginProof({ userId: "cy", sessionId: "sess-cy-2", email: "cy@example.com" })).resolves.toBeUndefined();
    expect(await hasCredential("sess-cy-2")).toBe(true);
    expect(received).toHaveLength(3);

    expect((await cedarAudit()).slice(1)).toEqual([
      { actor_user_id: "cy", actor_kind: "user", target_user_id: "cy", target_ref: "fs_cy", result: "upstream_failed", reason_code: "MEGA2_REJECTED:503" },
      { actor_user_id: "cy", actor_kind: "user", target_user_id: "cy", target_ref: "fs_cy", result: "unknown", reason_code: "MEGA2_UNREACHABLE" },
    ]);
  }, 180_000);
});
