import { createServer } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { GET as megaGet } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";
import { requireSystemAdmin } from "@/lib/system-admin/gate";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-me.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const EMAIL = "gate@example.com";
const PASSWORD = "adm03-password-long-enough";
let isolated: IsolatedPostgres | undefined;

async function listen(isAdmin: boolean): Promise<{ url: string; close: () => Promise<void> }> {
  const server = createServer((_request, response) => {
    response.writeHead(200, { "content-type": "application/json" });
    response.end(JSON.stringify({ req_result: true, data: { is_admin: isAdmin }, err_message: "" }));
  });
  await new Promise<void>(resolve => server.listen(0, "127.0.0.1", resolve));
  const address = server.address() as AddressInfo;
  return {
    url: `http://127.0.0.1:${address.port}`,
    close: () => new Promise(resolve => server.close(() => resolve())),
  };
}

describe("ADM-03 system admin me", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-03 cleanup failed");
  }, 120_000);

  it("reports system admin state through the official route", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    const mega = await listen(false);
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm03-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
      MEGA2_PUBLIC_BASE_URL: mega.url,
    });
    delete process.env.AUTH_PROVIDER;

    const anonymous = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/me`), {
      params: Promise.resolve({ segments: ["system-admin", "me"] }),
    });
    expect(anonymous.status).toBe(401);

    const signedUp = await getAuth().handler(new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email: EMAIL, password: PASSWORD, name: "Gate" }),
    }));
    expect(signedUp.status).toBe(200);
    const cookie = signedUp.headers.getSetCookie().find(entry => entry.startsWith("better-auth.session_token="))?.split(";", 1)[0];
    if (!cookie) throw new Error("sign-up issued no session cookie");
    const headers = new Headers({ cookie, origin: ORIGIN });
    const userId = (await getPool().query<{ id: string }>(`select id from "user"`)).rows[0]!.id;
    const sessionId = (await getPool().query<{ id: string }>(`select id from "session" where user_id = $1`, [userId])).rows[0]!.id;

    const read = async () => {
      const response = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/me`, { headers }), {
        params: Promise.resolve({ segments: ["system-admin", "me"] }),
      });
      const text = await response.text();
      expect(text).not.toContain(cookie.split("=")[1]!);
      expect(text.toLowerCase()).not.toContain("secret");
      return { status: response.status, body: JSON.parse(text) as { data: Record<string, unknown> } };
    };

    for (const role of ["user", "admin", null]) {
      await getPool().query(`update "user" set role = $2 where id = $1`, [userId, role]);
      const response = await read();
      expect(response.status).toBe(200);
      expect(response.body.data.systemAdmin).toBe(false);
      expect(response.body.data.mega2CodeAdmin).toBe(false);
    }

    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [userId]);
    const missing = await read();
    expect(missing.body.data).toMatchObject({ systemAdmin: false, systemAdminCredential: "missing", mega2CodeAdmin: false });
    await expect(requireSystemAdmin(headers)).rejects.toThrow("SYSTEM_ADMIN_REQUIRED");

    await getPool().query(`insert into system_admin_session (session_id, user_id) values ($1, $2)`, [sessionId, userId]);
    const allowed = await read();
    expect(allowed.body.data.systemAdmin).toBe(true);
    await expect(requireSystemAdmin(headers)).resolves.toMatchObject({ userId, sessionId });

    await getPool().query(`update "session" set impersonated_by = $2 where id = $1`, [sessionId, userId]);
    const impersonated = await read();
    expect(impersonated.status).toBe(403);

    delete process.env.MEGA2_PUBLIC_BASE_URL;
    await getPool().query(`update "session" set impersonated_by = null where id = $1`, [sessionId]);
    const unavailable = await read();
    expect(unavailable.status).toBe(200);
    expect(unavailable.body.data.mega2CodeAdmin).toBeUndefined();
    expect(unavailable.body.data.mega2CodeAdminStatus).toBe("unavailable");

    await closeDatabaseClient();
    process.env.DATABASE_URL = "postgres://127.0.0.1:1/no-such-database";
    const broken = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/me`, { headers }), {
      params: Promise.resolve({ segments: ["system-admin", "me"] }),
    });
    expect(broken.status).toBe(503);
    await mega.close();
  }, 180_000);
});
