// ADM-18: the Better Auth admin identity writes and /delete-user are closed
// in legacy and Feishu mode, over HTTP and through direct auth.api calls.
import { randomBytes } from "node:crypto";
import { NextRequest } from "next/server";
import { afterAll, describe, expect, it } from "vitest";

import { CLOSED_IDENTITY_WRITE_OPERATIONS } from "@megaui/auth";
import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import { POST as authRoutePost } from "@/app/api/auth/[...all]/route";
import { getAuth } from "@/lib/auth";
import { resolveWebActor } from "@/lib/enterprise-session";
import { authMiddleware } from "@/middlewares/auth";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] legacy-auth-admin-closed.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";
const SESSION_COOKIE = "better-auth.session_token";
const EMAIL = "adm18-legacy@example.test";
const PASSWORD = "adm18-password-long-enough";
const MANAGED = [
  "AUTH_MODE", "AUTH_PROVIDER", "DATABASE_URL", "BETTER_AUTH_SECRET", "BETTER_AUTH_URL", "APP_BASE_URL",
  "BETTER_AUTH_TRUSTED_ORIGINS", "EMAIL_PROVIDER", "EMAIL_DEFAULT_FROM", "MEGAUI_APP_NAME",
  "FEISHU_APP_ID", "FEISHU_APP_SECRET", "ENTERPRISE_OTP_HMAC_KEY", "FEISHU_PROVIDER", "NODE_ENV",
] as const;
const saved = new Map(MANAGED.map(key => [key, process.env[key]]));

function writeEnv(key: string, value: string | undefined): void {
  if (value === undefined) delete process.env[key];
  else process.env[key] = value;
}

let isolated: IsolatedPostgres | undefined;

function legacyMode(): void {
  process.env.AUTH_MODE = "legacy";
  delete process.env.AUTH_PROVIDER;
  delete process.env.FEISHU_APP_ID;
  delete process.env.FEISHU_APP_SECRET;
  delete process.env.ENTERPRISE_OTP_HMAC_KEY;
  delete process.env.FEISHU_PROVIDER;
}

function feishuMode(): void {
  process.env.AUTH_MODE = "enterprise";
  process.env.AUTH_PROVIDER = "feishu";
  writeEnv("NODE_ENV", "test");
  process.env.FEISHU_APP_ID = "cli_adm18";
  process.env.FEISHU_APP_SECRET = "adm18-app-secret";
  process.env.ENTERPRISE_OTP_HMAC_KEY = randomBytes(32).toString("base64url");
  delete process.env.FEISHU_PROVIDER;
}

async function authPost(path: string, body: unknown, cookie?: string): Promise<Response> {
  const request = new NextRequest(`${ORIGIN}${path}`, {
    method: "POST",
    headers: {
      "content-type": "application/json",
      origin: ORIGIN,
      ...(cookie ? { cookie } : {}),
    },
    body: JSON.stringify(body),
  });
  const blocked = await authMiddleware(request);
  if (blocked) return blocked;
  return authRoutePost(request);
}

async function countRows(table: "user" | "session"): Promise<number> {
  const result = await getPool().query<{ n: number }>(`select count(*)::int as n from "${table}"`);
  return result.rows[0]!.n;
}

type ApiEndpoint = ((input?: Record<string, unknown>) => Promise<unknown>) & { path?: string };

function endpoint(path: string): ApiEndpoint {
  const found = Object.values(getAuth().api as unknown as Record<string, ApiEndpoint>)
    .find(candidate => typeof candidate === "function" && candidate.path === path);
  if (!found) throw new Error(`no auth.api endpoint for ${path}`);
  return found;
}

describe("ADM-18 closed identity writes", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [() => closeDatabaseClient(), () => isolated?.destroy()]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    for (const [key, value] of saved) writeEnv(key, value);
    if (errors.length) throw new AggregateError(errors, "ADM-18 cleanup failed");
  }, 120_000);

  it("closes the twelve paths in legacy and Feishu mode without changing users or sessions", async () => {
    expect(CLOSED_IDENTITY_WRITE_OPERATIONS).toHaveLength(12);
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "adm18-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    legacyMode();

    const signedUp = await authPost("/api/auth/sign-up/email", { email: EMAIL, password: PASSWORD, name: "Ada" });
    expect(signedUp.status).toBe(200);
    const cookie = signedUp.headers.getSetCookie().find(entry => entry.startsWith(`${SESSION_COOKIE}=`))?.split(";", 1)[0];
    if (!cookie) throw new Error("sign-up issued no session cookie");

    const usersBefore = await countRows("user");
    const sessionsBefore = await countRows("session");
    expect(usersBefore).toBe(1);
    expect(sessionsBefore).toBeGreaterThan(0);

    const options = getAuth().options as { user?: { deleteUser?: { enabled?: boolean } } };
    expect(options.user?.deleteUser?.enabled).toBe(false);

    for (const mode of ["legacy", "feishu"] as const) {
      if (mode === "legacy") legacyMode(); else feishuMode();
      for (const operation of CLOSED_IDENTITY_WRITE_OPERATIONS) {
        const response = await authPost(`/api/auth${operation}`, { email: "other@example.test", userId: "user" }, cookie);
        expect(response.status, `${mode} ${operation}`).toBe(404);
        expect(response.headers.get("cache-control"), `${mode} ${operation}`).toBe("no-store");
        expect(await response.json()).toEqual({ error: "NOT_FOUND" });
        await expect(endpoint(operation)({
          body: { email: "other@example.test", password: PASSWORD, name: "Other", userId: "user" },
          headers: new Headers({ cookie, origin: ORIGIN, "content-type": "application/json" }),
        }), `${mode} api ${operation}`).rejects.toMatchObject({ status: "NOT_FOUND" });
      }
    }

    expect(await countRows("user")).toBe(usersBefore);
    expect(await countRows("session")).toBe(sessionsBefore);

    legacyMode();
    const actor = await resolveWebActor(new Headers({ cookie, origin: ORIGIN }));
    expect(actor?.kind).toBe("legacy");
    if (!actor) throw new Error("expected a legacy actor");
    await getPool().query(`update "session" set impersonated_by = $1 where id = $2`, [actor.userId, actor.sessionId]);
    expect(await resolveWebActor(new Headers({ cookie, origin: ORIGIN }))).toBeNull();
    await getPool().query(`update "session" set impersonated_by = null where id = $1`, [actor.sessionId]);
    expect((await resolveWebActor(new Headers({ cookie, origin: ORIGIN })))?.sessionId).toBe(actor.sessionId);

    const signedOut = await authPost("/api/auth/sign-out", {}, cookie);
    expect(signedOut.status).toBe(200);
    expect(await resolveWebActor(new Headers({ cookie, origin: ORIGIN }))).toBeNull();
  }, 180_000);
});
