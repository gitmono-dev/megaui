import { randomUUID } from "node:crypto";
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { GET as megaGet } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-users-list.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
let isolated: IsolatedPostgres | undefined;

describe("ADM-05 system admin users", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    if (errors.length) throw new AggregateError(errors, "ADM-05 cleanup failed");
  }, 120_000);

  it("lists only existing users with stable id pagination", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm05-contract-secret-at-least-32-characters",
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
      body: JSON.stringify({ email: "ada@example.com", password: "adm05-password-long-enough", name: "Ada" }),
    }));
    const cookie = response.headers.getSetCookie().find(entry => entry.startsWith("better-auth.session_token="))?.split(";", 1)[0];
    if (!cookie) throw new Error("no cookie");
    const userId = (await getPool().query<{ id: string }>(`select id from "user"`)).rows[0]!.id;
    const sessionId = (await getPool().query<{ id: string }>(`select id from "session" where user_id = $1`, [userId])).rows[0]!.id;
    await getPool().query(`update "user" set role = 'system_admin' where id = $1`, [userId]);
    await getPool().query(`insert into system_admin_session (session_id, user_id) values ($1, $2)`, [sessionId, userId]);

    const other = await megaGet(new Request(`${ORIGIN}/api/mega/system-admin/users`), {
      params: Promise.resolve({ segments: ["system-admin", "users"] }),
    });
    expect(other.status).toBe(401);

    for (const [id, email] of [["V-100", "zero@example.com"], ["u-101", "one@example.com"], ["u-102", "two@example.com"]]) {
      await getPool().query(
        `insert into "user" (id, name, email, email_verified, role) values ($1, $1, $2, true, 'user')`,
        [id, email],
      );
    }
    const read = async (url: string) => megaGet(new Request(url, { headers: { cookie } }), {
      params: Promise.resolve({ segments: ["system-admin", "users"] }),
    });
    const first = await read(`${ORIGIN}/api/mega/system-admin/users?limit=2`);
    expect(first.status).toBe(200);
    const page = (await first.json()).data as { users: Array<{ id: string }>; nextAfter: string | null };
    expect(page.users.length).toBeLessThanOrEqual(2);
    expect(page.users.every(user => user.id.length > 0)).toBe(true);

    const after = page.users.at(-1)!.id;
    const second = await read(`${ORIGIN}/api/mega/system-admin/users?limit=2&after=${encodeURIComponent(after)}`);
    const secondPage = (await second.json()).data as { users: Array<{ id: string }> };
    expect(secondPage.users.every(user => user.id > after)).toBe(true);
    expect((await read(`${ORIGIN}/api/mega/system-admin/users?limit=101`)).status).toBe(400);
    expect(randomUUID()).toBeTruthy();

    // Every row keeps its fields and gains the Feishu binding and the Mega2 principal.
    await getPool().query(
      `insert into "user" (id, name, email, email_verified, role) values ('fs-x9', 'Zed Feishu', 'zed@example.com', true, 'user'),
                                                                         ('u-under', 'Under_Score', 'under@example.com', true, 'user')`,
    );
    await getPool().query(`insert into feishu_identities (app_id, open_id_hmac, user_id) values ('cli_users', $1, 'fs-x9')`, ["e".repeat(64)]);
    type Row = { id: string; name: string; email: string; role: string | null; banned: boolean | null; banExpires: string | null; feishuBound: boolean; mega2Principal: string | null };
    const search = async (q: string, extra = "") => ((await (await read(
      `${ORIGIN}/api/mega/system-admin/users?q=${encodeURIComponent(q)}${extra}`,
    )).json()).data as { users: Row[]; nextAfter: string | null });

    const zed = await search("zed@EXAMPLE");
    expect(zed.users).toEqual([{
      id: "fs-x9", name: "Zed Feishu", email: "zed@example.com", role: "user", banned: false, banExpires: null,
      feishuBound: true, mega2Principal: "fs_fs-x9",
    }]);
    expect((await search("one@")).users).toEqual([expect.objectContaining({ id: "u-101", feishuBound: false, mega2Principal: "u-101" })]);
    // `fs_<id>` matches by principal; the ID and the name match case-insensitively.
    expect((await search("fs_u-10")).users.map(user => user.id)).toEqual(["u-101", "u-102"]);
    expect((await search("V-1")).users.map(user => user.id)).toEqual(["V-100"]);
    // LIKE wildcards are literal: `_` matches only an underscore, `%` matches nothing here.
    expect((await search("r_s")).users.map(user => user.id)).toEqual(["u-under"]);
    // Unescaped, `e_a` would match the "exa" of every email.
    expect((await search("e_a")).users).toEqual([]);
    expect((await search("%")).users).toEqual([]);
    // A search still pages with the same cursor contract.
    const firstMatch = await search("example.com", "&limit=2");
    expect(firstMatch.users).toHaveLength(2);
    expect(firstMatch.nextAfter).toBe(firstMatch.users[1]!.id);
    const nextMatch = await search("example.com", `&limit=2&after=${encodeURIComponent(firstMatch.nextAfter!)}`);
    expect(nextMatch.users.every(user => user.id > firstMatch.nextAfter!)).toBe(true);
    expect((await read(`${ORIGIN}/api/mega/system-admin/users?q=${"x".repeat(201)}`)).status).toBe(400);
  }, 180_000);
});
