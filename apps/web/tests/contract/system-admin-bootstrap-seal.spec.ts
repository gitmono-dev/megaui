import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import {
  SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID,
  applySystemAdminBootstrapSeal,
} from "@/lib/system-admin/bootstrap-seal";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-bootstrap-seal.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;

async function pending(): Promise<string[]> {
  const result = await getPool().query<{ email_normalized: string }>(
    `select email_normalized from system_admin_bootstrap order by email_normalized`,
  );
  return result.rows.map(row => row.email_normalized);
}

async function sealCount(): Promise<number> {
  const result = await getPool().query<{ n: number }>(`select count(*)::int as n from system_admin_bootstrap_seal`);
  return result.rows[0]!.n;
}

describe("ADM-31 bootstrap seal", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-31 cleanup failed");
  }, 120_000);

  it("writes, replaces, and ignores the list according to the seal state", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
    const pool = getPool();

    await applySystemAdminBootstrapSeal(pool, undefined);
    await applySystemAdminBootstrapSeal(pool, "   ");
    expect(await pending()).toEqual([]);
    expect(await sealCount()).toBe(0);

    const illegal = "not-an-email, secret-bootstrap@example.test";
    await expect(applySystemAdminBootstrapSeal(pool, illegal)).rejects.toThrow(SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID);
    try {
      await applySystemAdminBootstrapSeal(pool, illegal);
    } catch (error) {
      expect(error).toBeInstanceOf(Error);
      expect((error as Error).message).not.toContain("secret-bootstrap");
    }
    expect(await pending()).toEqual([]);

    await expect(applySystemAdminBootstrapSeal(pool, "用户@example.com")).rejects.toThrow(SYSTEM_ADMIN_BOOTSTRAP_LIST_INVALID);
    expect(await pending()).toEqual([]);

    await Promise.all([
      applySystemAdminBootstrapSeal(pool, "Ada@Example.com"),
      applySystemAdminBootstrapSeal(pool, "ada@example.com"),
    ]);
    expect(await sealCount()).toBe(1);
    expect(await pending()).toEqual(["ada@example.com"]);

    await applySystemAdminBootstrapSeal(pool, undefined);
    expect(await pending()).toEqual(["ada@example.com"]);

    await applySystemAdminBootstrapSeal(pool, "ada@example.com, Bo@Example.com");
    expect(await pending()).toEqual(["ada@example.com", "bo@example.com"]);

    await getPool().query(
      `update system_admin_bootstrap set consumed_at = now(), consumed_user_id = null where email_normalized = 'ada@example.com'`,
    );
    await applySystemAdminBootstrapSeal(pool, "illegal-value");
    await applySystemAdminBootstrapSeal(pool, "new@example.com");
    expect(await pending()).toEqual(["ada@example.com", "bo@example.com"]);
  }, 180_000);
});
