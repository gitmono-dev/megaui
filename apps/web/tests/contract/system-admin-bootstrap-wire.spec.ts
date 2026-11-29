import { createHash, randomBytes } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { scanNonFeishuBootstrap } from "@/lib/system-admin/bootstrap";
import { consumeLegacyEmailVerification, recordOAuthSessionProof } from "@/lib/system-admin/login-proof";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-bootstrap-wire.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;

async function addUser(id: string, email: string): Promise<void> {
  await getPool().query(
    `insert into "user" (id, name, email, email_verified, role) values ($1, $1, $2, true, 'user')`,
    [id, email],
  );
}

describe("ADM-36 legacy and Google bootstrap wiring", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-36 cleanup failed");
  }, 120_000);

  it("consumes legacy and Google proofs and leaves Feishu and GitHub alone", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
    await addUser("ada", "ada@example.com");
    await addUser("fay", "fay@example.com");
    await addUser("git", "git@example.com");
    await getPool().query(
      `insert into system_admin_bootstrap (email_normalized) values ('ada@example.com'), ('fay@example.com'), ('git@example.com')`,
    );
    await getPool().query(
      `insert into system_admin_login_proof (id, user_id, email_normalized, method) values ('proof-fay', 'fay', 'fay@example.com', 'feishu')`,
    );
    const token = "legacy-token";
    await getPool().query(
      `insert into system_admin_email_token (token_hash, user_id, email_normalized, expires_at)
       values ($1, 'ada', 'ada@example.com', now() + interval '10 minutes')`,
      [createHash("sha256").update(token).digest("hex")],
    );

    const issued = await consumeLegacyEmailVerification(token);
    expect((await getPool().query(`select role from "user" where id = 'ada'`)).rows[0]?.role).toBe("system_admin");
    expect((await getPool().query(`select session_id from system_admin_session`)).rows).toEqual([{ session_id: issued.sessionId }]);

    const gitSession = randomBytes(16).toString("hex");
    await getPool().query(
      `insert into account (id, account_id, provider_id, user_id, created_at, updated_at)
       values ('acct-git', 'git-subject', 'github', 'git', now(), now())`,
    );
    await getPool().query(
      `insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
       values ($1, now() + interval '1 hour', 'git-token', now(), now(), 'git')`,
      [gitSession],
    );
    await recordOAuthSessionProof({ id: gitSession, userId: "git" });
    expect((await getPool().query(`select consumed_at from system_admin_bootstrap where email_normalized = 'git@example.com'`)).rows[0]?.consumed_at).toBeNull();

    await addUser("goa", "goa@example.com");
    await getPool().query(`insert into system_admin_bootstrap (email_normalized) values ('goa@example.com')`);
    const googleSession = randomBytes(16).toString("hex");
    await getPool().query(
      `insert into account (id, account_id, provider_id, user_id, created_at, updated_at)
       values ('acct-goa', 'goa-subject', 'google', 'goa', now(), now())`,
    );
    await getPool().query(
      `insert into "session" (id, expires_at, token, created_at, updated_at, user_id)
       values ($1, now() + interval '1 hour', 'goa-token', now(), now(), 'goa')`,
      [googleSession],
    );
    await recordOAuthSessionProof({ id: googleSession, userId: "goa" });
    expect((await getPool().query(`select role from "user" where id = 'goa'`)).rows[0]?.role).toBe("system_admin");
    expect((await getPool().query(`select session_id from system_admin_session where session_id = $1`, [googleSession])).rowCount).toBe(1);

    await scanNonFeishuBootstrap(getPool());
    expect((await getPool().query(`select consumed_at from system_admin_bootstrap where email_normalized = 'fay@example.com'`)).rows[0]?.consumed_at).toBeNull();
    expect((await getPool().query(`select count(*)::int as n from system_admin_session`)).rows[0]?.n).toBe(2);

    await getPool().query(`
      create function adm36_block_credential() returns trigger language plpgsql as $$
      begin raise exception 'credential blocked'; end $$;
      create trigger adm36_block_credential before insert on system_admin_session
      for each row execute function adm36_block_credential();
    `);
    await addUser("bea", "bea@example.com");
    await getPool().query(`insert into system_admin_bootstrap (email_normalized) values ('bea@example.com')`);
    const blocked = `blocked-${randomBytes(4).toString("hex")}`;
    await getPool().query(
      `insert into system_admin_email_token (token_hash, user_id, email_normalized, expires_at)
       values ($1, 'bea', 'bea@example.com', now() + interval '10 minutes')`,
      [createHash("sha256").update(blocked).digest("hex")],
    );
    await expect(consumeLegacyEmailVerification(blocked)).rejects.toThrow("SYSTEM_ADMIN_CREDENTIAL_FAILED");
    expect((await getPool().query(`select role from "user" where id = 'bea'`)).rows[0]?.role).toBe("user");
    expect((await getPool().query(`select consumed_at from system_admin_bootstrap where email_normalized = 'bea@example.com'`)).rows[0]?.consumed_at).toBeNull();
    expect((await getPool().query(`select id from "session" where user_id = 'bea'`)).rowCount).toBe(0);
  }, 180_000);
});
