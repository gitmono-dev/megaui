import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, createDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { recordFeishuLoginProof } from "@/lib/system-admin/login-proof";

const run = promisify(execFile);
const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-bootstrap.spec.ts: a docker daemon is required.");
}

let isolated: IsolatedPostgres | undefined;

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

async function roleOf(id: string): Promise<string | null> {
  const direct = createDatabaseClient({ connectionString: isolated!.databaseUrl, connectionTimeoutMillis: 3000, statementTimeoutMillis: 3000 });
  try {
    const result = await direct.pool.query<{ role: string | null }>(`select role from "user" where id = $1`, [id]);
    return result.rows[0]?.role ?? null;
  } finally {
    await direct.close();
  }
}

function replace(body: unknown, token = "replace-token"): Promise<{ status: number; code: string }> {
  return run(process.execPath, ["scripts/system-admin-replace-bootstrap.mjs", JSON.stringify(body)], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      DATABASE_URL: isolated!.databaseUrl,
      MEGAUI_BOOTSTRAP_REPLACE_TOKEN: "replace-token",
      MEGAUI_BOOTSTRAP_REPLACE_TOKEN_INPUT: token,
    },
    timeout: 8_000,
    killSignal: "SIGKILL",
  }).then(
    output => JSON.parse(output.stdout),
    (error: { stdout?: string; stderr?: string }) => {
      if (error.stdout) return JSON.parse(error.stdout);
      throw new Error(error.stderr || "replace script failed");
    },
  );
}

describe("ADM-02 bootstrap consumption", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-02 cleanup failed");
  }, 120_000);

  it("grants once from a Feishu proof and compensates with the replace script", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
    await user("ada", "ada@example.com");
    await session("sess-ada", "ada");
    await session("sess-ada-2", "ada");
    await getPool().query(`insert into system_admin_bootstrap (email_normalized) values ('ada@example.com')`);
    await getPool().query(`insert into system_admin_bootstrap_seal (id) values (1)`);

    await recordFeishuLoginProof({ userId: "ada", sessionId: "sess-ada", email: "ada@example.com" });
    await recordFeishuLoginProof({ userId: "ada", sessionId: "sess-ada-2", email: "ada@example.com" });
    expect(await roleOf("ada")).toBe("system_admin");
    const grants = await getPool().query(
      `select result from system_admin_audit where action = 'bootstrap.grant'`,
    );
    expect(grants.rows).toEqual([{ result: "success" }]);
    expect((await getPool().query(`select session_id from system_admin_session where session_id = 'sess-ada'`)).rowCount).toBe(1);

    await user("bob", "Shared@example.com");
    await user("cam", "cam@example.com");
    await getPool().query(`update "user" set email = 'shared@example.com' where id = 'cam'`);
    await session("sess-bob", "bob");
    await getPool().query(`insert into system_admin_bootstrap (email_normalized) values ('shared@example.com')`);
    await recordFeishuLoginProof({ userId: "bob", sessionId: "sess-bob", email: "shared@example.com" });
    expect(await roleOf("bob")).toBe("user");
    expect((await getPool().query(
      `select reason_code from system_admin_audit where result = 'rejected'`,
    )).rows).toEqual([{ reason_code: "MULTIPLE_USERS" }]);

    expect(await replace({ operationId: "op-1", fromUserId: "ada", toUserId: "nobody" }, "wrong")).toMatchObject({ status: 403, code: "TOKEN" });
    expect(await roleOf("ada")).toBe("system_admin");
    expect(await replace({ operationId: "op-2", fromUserId: "bob", toUserId: "cam" })).toMatchObject({ status: 409 });
    expect(await roleOf("bob")).toBe("user");

    await session("sess-cam", "cam");
    await getPool().query(`update "user" set email = 'cam@example.com' where id = 'cam'`);
    await recordFeishuLoginProof({ userId: "cam", sessionId: "sess-cam", email: "cam@example.com" });
    const first = await replace({ operationId: "op-3", fromUserId: "ada", toUserId: "cam" });
    expect(first).toMatchObject({ status: 200, code: "REPLACED" });
    expect(await roleOf("ada")).toBe("user");
    expect(await roleOf("cam")).toBe("system_admin");
    const replay = await replace({ operationId: "op-3", fromUserId: "ada", toUserId: "cam" });
    expect(replay).toMatchObject({ status: 200, code: "REPLAY" });
    expect(await roleOf("ada")).toBe("user");
    expect(await roleOf("cam")).toBe("system_admin");
  }, 180_000);
});
