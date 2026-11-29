import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { GET as megaGet } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-audit.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
let isolated: IsolatedPostgres | undefined;

describe("ADM-06 system admin audit", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-06 cleanup failed");
  }, 120_000);

  it("returns only public audit columns and paginates equal timestamps without duplicates", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm06-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const response = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: "ada@example.com", password: "adm06-password-long-enough", name: "Ada" }),
    }));
    const cookie = response.headers.getSetCookie().find(entry => entry.startsWith("better-auth.session_token="))?.split(";", 1)[0];
    if (!cookie) throw new Error("no cookie");
    const userId = (await getPool().query<{ id: string }>(`select id from "user"`)).rows[0]!.id;
    const sessionId = (await getPool().query<{ id: string }>(`select id from "session" where user_id = $1`, [userId])).rows[0]!.id;
    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [userId]);
    await getPool().query(`insert into system_admin_session (session_id, user_id) values ($1, $2)`, [sessionId, userId]);

    const anonymous = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/audit`), {
      params: Promise.resolve({ segments: ["system-admin", "audit"] }),
    });
    expect(anonymous.status).toBe(401);

    for (const [id, result] of [["audit-a", "success"], ["audit-b", "rejected"], ["audit-c", "upstream_failed"], ["audit-d", "unknown"]]) {
      await getPool().query(
        `insert into system_admin_audit
           (id, actor_user_id, actor_kind, action, target_ref, result, reason_code, request_id, created_at)
         values ($1, $2, 'user', 'system_admin.role', $2, $3, $3, 'request-1', '2026-11-29T00:00:00Z')`,
        [id, userId, result],
      );
    }

    const first = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/audit?limit=2`, { headers: { cookie } }), {
      params: Promise.resolve({ segments: ["system-admin", "audit"] }),
    });
    expect(first.status).toBe(200);
    const page = (await first.json()).data as {
      rows: Array<{ id: string; result: string }>;
      nextCursor: { createdAt: string; id: string };
    };
    expect(page.rows.map(row => row.id)).toEqual(["audit-d", "audit-c"]);
    expect(page.rows[0]).toMatchObject({ result: "unknown" });
    expect(page.rows[0]).not.toHaveProperty("recovery_json");
    expect(page.rows[0]).not.toHaveProperty("result_json");

    const second = await megaGet(new Request(
      `${ORIGIN}/api/mega/system-admin/audit?limit=2&beforeCreatedAt=${encodeURIComponent(page.nextCursor.createdAt)}&beforeId=${page.nextCursor.id}`,
      { headers: { cookie } },
    ), { params: Promise.resolve({ segments: ["system-admin", "audit"] }) });
    const secondPage = (await second.json()).data as { rows: Array<{ id: string }> };
    expect(secondPage.rows.map(row => row.id)).toEqual(["audit-b", "audit-a"]);
  }, 180_000);
});
