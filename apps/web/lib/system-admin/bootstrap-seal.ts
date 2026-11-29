import { parseSystemAdminEmails } from "./emails";

export const SYSTEM_ADMIN_BOOTSTRAP_LOCK = 814021;
export const SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID = "SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID";

export class SystemAdminBootstrapListError extends Error {
  constructor() {
    super(SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID);
    this.name = "SystemAdminBootstrapListError";
  }
}

interface SqlResult<T> {
  rows: T[];
  rowCount: number | null;
}

interface SqlClient {
  query<T extends Record<string, unknown> = Record<string, unknown>>(
    text: string,
    values?: readonly unknown[],
  ): Promise<SqlResult<T>>;
  release(): void;
}

type Queryable = {
  connect(): Promise<SqlClient>;
};

/**
 * ADM-31: write or replace the unconsumed bootstrap list and the single seal.
 * Does not grant roles or consume proofs.
 */
export async function applySystemAdminBootstrapSeal(pool: Queryable, raw: string | undefined): Promise<void> {
  const parsed = parseSystemAdminEmails(raw);
  if (parsed.kind === "absent") return;

  const client = await pool.connect();
  try {
    await client.query("begin");
    await client.query("select pg_advisory_xact_lock($1)", [SYSTEM_ADMIN_BOOTSTRAP_LOCK]);
    const consumed = await client.query<{ n: number }>(
      `select count(*)::int as n from system_admin_bootstrap where consumed_at is not null`,
    );
    if ((consumed.rows[0]?.n ?? 0) > 0) {
      await client.query("commit");
      return;
    }
    if (parsed.kind === "invalid") throw new SystemAdminBootstrapListError();
    const seal = await client.query(`select id from system_admin_bootstrap_seal where id = 1`);
    if ((seal.rowCount ?? 0) === 0) {
      await client.query(`insert into system_admin_bootstrap_seal (id) values (1)`);
    } else {
      await client.query(`delete from system_admin_bootstrap where consumed_at is null`);
    }
    for (const email of parsed.emails) {
      await client.query(
        `insert into system_admin_bootstrap (email_normalized) values ($1)
         on conflict (email_normalized) do nothing`,
        [email],
      );
    }
    await client.query("commit");
  } catch (error) {
    try { await client.query("rollback"); } catch { /* the caller sees the original error */ }
    throw error;
  } finally {
    client.release();
  }
}
