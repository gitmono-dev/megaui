import { createHash, timingSafeEqual } from "node:crypto";
import { createRequire } from "node:module";

const require = createRequire(new URL("../packages/database/package.json", import.meta.url));
const pg = require("pg");

const TOKEN_ENV = "MEGAUI_BOOTSTRAP_REPLACE_TOKEN";

function tokenMatches(provided, expected) {
  const left = Buffer.from(provided);
  const right = Buffer.from(expected);
  if (left.length !== right.length) {
    timingSafeEqual(right, right);
    return false;
  }
  return timingSafeEqual(left, right);
}

function reply(status, code) {
  process.stdout.write(`${JSON.stringify({ status, code })}\n`);
  process.exit(status === 200 ? 0 : 1);
}

const expected = process.env[TOKEN_ENV] ?? "";
const provided = process.env.MEGAUI_BOOTSTRAP_REPLACE_TOKEN_INPUT ?? "";
if (expected === "" || !tokenMatches(provided, expected)) reply(403, "TOKEN");

const body = JSON.parse(process.argv[2] ?? "");
const { operationId, fromUserId, toUserId } = body ?? {};
if (!operationId || !fromUserId || !toUserId) reply(400, "BODY");

const fingerprint = createHash("sha256").update(`${fromUserId}\n${toUserId}`).digest("hex");
const client = new pg.Client({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 3000 });
await client.connect();
try {
  await client.query("begin");
  await client.query("set local lock_timeout = '3s'");
  await client.query("select pg_advisory_xact_lock($1)", [814021]);
  const existing = await client.query(
    "select request_fingerprint, result_json from system_admin_operation where id = $1",
    [operationId],
  );
  if ((existing.rowCount ?? 0) === 1) {
    await client.query("rollback");
    const row = existing.rows[0];
    if (row.request_fingerprint !== fingerprint) reply(409, "OPERATION_MISMATCH");
    reply(row.result_json.http_status ?? 200, "REPLAY");
  }
  const from = await client.query(
    `select role from "user" where id = $1`,
    [fromUserId],
  );
  const grant = await client.query(
    `select 1 from system_admin_audit
      where action = 'bootstrap.grant' and result = 'success' and target_user_id = $1
        and not exists (
          select 1 from system_admin_audit replaced
           where replaced.action = 'bootstrap.replace' and replaced.result = 'success'
             and replaced.target_user_id = $1
        )
      limit 1`,
    [fromUserId],
  );
  const qualified = await client.query(
    `select 1
       from system_admin_login_proof proof
       join "user" account on account.id = proof.user_id
      where proof.user_id = $1
        and lower(proof.email_normalized COLLATE "C") = lower(account.email COLLATE "C")
      limit 1`,
    [toUserId],
  );
  const admins = await client.query(
    `select count(*)::int as n from "user" where role = 'system_admin'`,
  );
  const fromIsAdmin = from.rows[0]?.role === "system_admin" && (grant.rowCount ?? 0) === 1;
  const toIsQualified = (qualified.rowCount ?? 0) === 1;
  if (!fromIsAdmin || !toIsQualified || (admins.rows[0]?.n ?? 0) <= 1 && fromUserId !== toUserId && !toIsQualified) {
    await client.query("rollback");
    reply(409, "REJECTED");
  }
  await client.query(`update "user" set role = 'user' where id = $1`, [fromUserId]);
  await client.query(`update "user" set role = 'system_admin' where id = $1`, [toUserId]);
  const remaining = await client.query(`select count(*)::int as n from "user" where role = 'system_admin'`);
  if ((remaining.rows[0]?.n ?? 0) === 0) {
    await client.query("rollback");
    reply(409, "LAST_SYSTEM_ADMIN");
  }
  await client.query(
    `insert into system_admin_audit
       (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
     values ($1, $2, 'script', 'bootstrap.replace', $3, 'success', 'BOOTSTRAP_REPLACE')`,
    [operationId, fromUserId, fromUserId],
  );
  await client.query(
    `insert into system_admin_operation
       (id, actor_user_id, action, target_ref, request_fingerprint, state, result_json)
     values ($1, $2, 'bootstrap.replace', $3, $4, 'succeeded', $5::jsonb)`,
    [operationId, fromUserId, toUserId, fingerprint, JSON.stringify({ http_status: 200 })],
  );
  await client.query("commit");
  reply(200, "REPLACED");
} catch (error) {
  try { await client.query("rollback"); } catch { /* already closed */ }
  throw error;
} finally {
  await client.end();
}
