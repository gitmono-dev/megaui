import { randomBytes } from "node:crypto";

import { SYSTEM_ADMIN_BOOTSTRAP_LOCK } from "./bootstrap-seal";

export type BootstrapConsumeResult = "granted" | "unchanged" | "rejected";

interface QueryResult<T> {
  rows: T[];
  rowCount: number | null;
}

interface Client {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<QueryResult<T>>;
  release?: () => void;
}

/**
 * ADM-02: consume one pending bootstrap email for a user who already has a
 * matching login proof. The caller owns the transaction.
 */
export async function consumeSystemAdminBootstrap(
  client: Client,
  input: { readonly userId: string; readonly email: string },
): Promise<BootstrapConsumeResult> {
  await client.query("select pg_advisory_xact_lock($1)", [SYSTEM_ADMIN_BOOTSTRAP_LOCK]);
  const holders = await client.query<{ n: number }>(
    `select count(*)::int as n from "user" where lower(email COLLATE "C") = lower($1 COLLATE "C")`,
    [input.email],
  );
  if ((holders.rows[0]?.n ?? 0) > 1) {
    await client.query(
      `insert into system_admin_audit
         (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
       values ($1, $2, 'user', 'bootstrap.grant', $2, 'rejected', 'MULTIPLE_USERS')`,
      [randomBytes(16).toString("hex"), input.userId],
    );
    return "rejected";
  }
  const proof = await client.query(
    `select 1
       from system_admin_login_proof proof
       join "user" account on account.id = proof.user_id
      where proof.user_id = $1
        and lower(proof.email_normalized COLLATE "C") = lower($2 COLLATE "C")
        and lower(account.email COLLATE "C") = lower($2 COLLATE "C")
        and proof.method in ('feishu', 'legacy_verified', 'oauth_verified')
      limit 1`,
    [input.userId, input.email],
  );
  if ((proof.rowCount ?? 0) === 0) return "unchanged";
  const consumed = await client.query(
    `update system_admin_bootstrap
        set consumed_at = now(), consumed_user_id = $2
      where email_normalized = lower($1 COLLATE "C") and consumed_at is null`,
    [input.email, input.userId],
  );
  if ((consumed.rowCount ?? 0) !== 1) return "unchanged";
  await client.query(`update "user" set role = 'system_admin' where id = $1`, [input.userId]);
  await client.query(
    `insert into system_admin_audit
       (id, actor_user_id, actor_kind, action, target_user_id, result, reason_code)
     values ($1, $2, 'user', 'bootstrap.grant', $2, 'success', 'BOOTSTRAP_GRANT')`,
    [randomBytes(16).toString("hex"), input.userId],
  );
  return "granted";
}

/** ADM-36: startup scan consumes existing legacy or Google proofs only. It issues no session credential. */
export async function scanNonFeishuBootstrap(pool: { connect: () => Promise<Client & { release(): void }> }): Promise<void> {
  const listed = await pool.connect();
  let rows: Array<{ user_id: string; email_normalized: string }> = [];
  try {
    const result = await listed.query<{ user_id: string; email_normalized: string }>(
      `select distinct proof.user_id, proof.email_normalized
         from system_admin_login_proof proof
        where proof.method in ('legacy_verified', 'oauth_verified')`,
    );
    rows = result.rows;
  } finally {
    listed.release();
  }
  for (const row of rows) {
    const client = await pool.connect();
    try {
      await client.query("begin");
      await consumeSystemAdminBootstrap(client, { userId: row.user_id, email: row.email_normalized });
      await client.query("commit");
    } catch (error) {
      try { await client.query("rollback"); } catch { /* already closed */ }
      throw error;
    } finally {
      client.release();
    }
  }
}
