// megaui:libs/auth/auth.ts@0ff3a9d
//
// Diff vs upstream (GC-03, registered on the PK-06 task card):
// - Factory `createAuth(config)` with explicit deps (db, email, secret,
//   baseURL, appName) instead of `@config` / `@libs/*` singletons.
// - Removed wechat plugin, phoneNumber plugin, captcha plugin, and the
//   validation-better-auth adapter (validators package not in megaui;
//   WA-02 can add client-side validation). No upstream phone temp-email
//   domains.
// - Social providers opt-in via `resolveSocialProviders` (default off).
// - Kept better-auth `admin` plugin (schema fields retained in PK-04).
// - Email hooks call `@megaui/email` EmailSender (camelCase template
//   params + required `appName`).
// - PG-only drizzle adapter (ADR-ARCH-02).
// - No brand appName default — `appName` is required on config.

import { APIError, createAuthMiddleware } from "better-auth/api";
import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { admin } from "better-auth/plugins";
import { sql } from "drizzle-orm";
import type { Database } from "@megaui/database";
import { account, rateLimit, session, user, verification } from "@megaui/database";
import type { EmailSender } from "@megaui/email";
import { getTranslation, defaultLocale, type SupportedLocale } from "@megaui/i18n";

import { getRefererInfo } from "./referer-info";
import {
  resolveSocialProviders,
  type SocialProvidersInput,
} from "./social-providers";
import {
  resolveAuthTrustedOrigins,
  type TrustedOriginsSources,
} from "./trusted-origins";
import {
  assertAllowedUserImageUrl,
  UserImageValidationError,
} from "./user-image-url";
import {
  FEISHU_LOGIN_REQUEST_PATH,
  feishuLogin,
  feishuLoginRequestRateLimitRule,
  type FeishuLoginPluginOptions,
} from "./feishu-login/plugin";
import { createFeishuLoginOperationPolicy } from "./feishu-login/policy";
import {
  assertHumanOnlyAuthPlugins,
  IDENTITY_WRITE_GUARD_PLUGIN_ID,
} from "./human-session-guard";

/** The HTTP route prefix the Web mounts the auth handler under (`/api/auth/[...all]`). */
export const AUTH_ROUTE_PREFIX = "/api/auth";

/**
 * ADM-18: Better Auth admin and delete-user writes are closed in every mode.
 * HTTP and direct `auth.api` calls share this exact path list.
 */
export const CLOSED_IDENTITY_WRITE_OPERATIONS = Object.freeze([
  "/admin/create-user",
  "/admin/update-user",
  "/admin/set-role",
  "/admin/set-user-password",
  "/admin/ban-user",
  "/admin/unban-user",
  "/admin/impersonate-user",
  "/admin/stop-impersonating",
  "/admin/remove-user",
  "/admin/revoke-user-sessions",
  "/admin/revoke-user-session",
  "/delete-user",
] as const);

const CLOSED_IDENTITY_WRITE_OPERATION_SET: ReadonlySet<string> = new Set(CLOSED_IDENTITY_WRITE_OPERATIONS);

export function isClosedIdentityWriteOperation(path: unknown): path is (typeof CLOSED_IDENTITY_WRITE_OPERATIONS)[number] {
  return typeof path === "string" && CLOSED_IDENTITY_WRITE_OPERATION_SET.has(path);
}

function identityWriteDeniedResponse(): Response {
  return new Response(JSON.stringify({ error: "NOT_FOUND" }), {
    status: 404,
    headers: { "content-type": "application/json", "cache-control": "no-store" },
  });
}

function authOperation(request: Request, baseURL: string): string | null {
  let basePath: string;
  let pathname: string;
  try {
    const base = new URL(baseURL).pathname;
    basePath = base === "/" ? "" : base.replace(/\/+$/, "");
    pathname = new URL(request.url).pathname;
  } catch {
    return null;
  }
  if (!pathname.startsWith(`${basePath}/`)) return null;
  return pathname.slice(basePath.length);
}

const guardClosedIdentityWrite = createAuthMiddleware(async (ctx) => {
  if (isClosedIdentityWriteOperation(ctx.path)) {
    throw new APIError("NOT_FOUND", { message: "AUTH_OPERATION_NOT_FOUND" });
  }
});

function createIdentityWriteGuard() {
  return {
    id: IDENTITY_WRITE_GUARD_PLUGIN_ID,
    version: "1",
    onRequest: async (request: Request, ctx: { baseURL: string }) => {
      if (isClosedIdentityWriteOperation(authOperation(request, ctx.baseURL))) {
        return { response: identityWriteDeniedResponse() };
      }
    },
    hooks: {
      before: [{ matcher: () => true, handler: guardClosedIdentityWrite }],
    },
  };
}

export interface CreateAuthConfig {
  /** Display name in auth emails / better-auth `appName` (required — no brand default). */
  appName: string;
  /** better-auth secret (`BETTER_AUTH_SECRET`). */
  secret: string;
  /** Canonical auth base URL (`BETTER_AUTH_URL`). */
  baseURL: string;
  db: Database;
  email: EmailSender;
  /** Hours advertised in verification / reset emails. @default 1 */
  emailExpiryHours?: number;
  requireEmailVerification?: boolean;
  socialProviders?: SocialProvidersInput;
  trustedOrigins?: TrustedOriginsSources;
  /**
   * Optional public object-store base (`S3_PUBLIC_URL`) used to allow http
   * avatar URLs under that prefix. https URLs are always allowed.
   */
  allowedImagePublicUrlBase?: string;
  /** Override NODE_ENV-driven rate limit / dev hooks. */
  nodeEnv?: string;
  /**
   * FSL-123: the Feishu login request endpoint (`POST /feishu-login/request`). The plugin is
   * registered only when this is passed; Better Auth's per-address rate limit still applies to
   * admissible requests, while invalid inputs answer 400 ahead of it (ADR-FSL-11 order).
   * FSL-127: passing it also registers the Feishu-mode operation allowlist ahead of every other
   * plugin (only `/feishu-login/request`, `/feishu-login/verify`, `/get-session` and `/sign-out`
   * stay reachable, over HTTP and through direct `auth.api` calls).
   * FSL-133: the old enterprise options (pairing, operation policy, session projection) are gone.
   */
  feishuLogin?: FeishuLoginPluginOptions;
  /**
   * ADM-36: optional post-login callback. The web app injects it from `apps/web/lib/auth.ts`.
   * Google consumes a bootstrap proof before the login returns; GitHub does not call it.
   */
  onSessionCreated?: (session: { readonly id: string; readonly userId: string }) => Promise<void>;
}

function requireNonEmpty(value: string | undefined, name: string): string {
  if (!value?.trim()) {
    throw new Error(
      `[@megaui/auth] ${name} is required (GC-07 fail-closed — no brand/default fallback)`,
    );
  }
  return value.trim();
}

function attachDevContext(
  request: Request | undefined,
  key: "verificationUrl" | "resetUrl",
  url: string,
  nodeEnv: string,
): void {
  if (nodeEnv !== "development" || !request) return;
  const req = request as Request & { context?: Record<string, string> };
  req.context = req.context ?? {};
  req.context[key] = url;
}

// Better Auth 1.7.30 passes a millisecond cutoff after a successful window reset.
// Preserve the adapter instance (including its registered schema checks).
function authDatabase(db: Database): ReturnType<typeof drizzleAdapter> {
  const create = drizzleAdapter(db, {
    provider: "pg",
    schema: { user, account, session, verification, rateLimit },
  });
  let nextAttempt = 0;
  let running = false;
  let consecutiveFullPages = 0;
  return (options) => {
    const adapter = create(options);
    const delegate = adapter.deleteMany.bind(adapter);
    adapter.deleteMany = async (request) => {
      if (request.model !== "rateLimit") return delegate(request);
      const filter = request.where?.[0];
      if (Object.keys(request).length !== 2 || !Array.isArray(request.where) || request.where.length !== 1
        || !filter || Object.keys(filter).length !== 3 || filter.field !== "lastRequest"
        || filter.operator !== "lt" || typeof filter.value !== "number"
        || !Number.isSafeInteger(filter.value) || filter.value <= 0 || filter.value > Date.now()) {
        throw new Error("RATE_LIMIT_INVALID_CLEANUP");
      }
      const cutoff = filter.value;
      const now = performance.now();
      if (running || now < nextAttempt) return 0;
      nextAttempt = now + 60_000;
      running = true;
      let busy = false;
      try {
        const page = await db.transaction(async (tx) => {
          await tx.execute(sql`SET LOCAL lock_timeout = '20ms'`);
          await tx.execute(sql`SET LOCAL statement_timeout = '100ms'`);
          const lock = await tx.execute<{ acquired: boolean }>(
            sql`SELECT pg_try_advisory_xact_lock(1920299621, 39) AS acquired`,
          );
          if (!lock.rows[0]?.acquired) {
            busy = true;
            return tx.rollback();
          }
          // Page first. Locking the ordered scan directly could walk the whole backlog.
          const result = await tx.execute<{ candidates: number; oldest: string | null; removed: number }>(sql`
            WITH page AS MATERIALIZED (
              SELECT id FROM public.rate_limit WHERE last_request < ${cutoff}
              ORDER BY last_request LIMIT 128
            ), locked AS MATERIALIZED (
              SELECT l.id FROM page p CROSS JOIN LATERAL (
                SELECT r.id FROM public.rate_limit r
                WHERE r.id = p.id AND r.last_request < ${cutoff}
                FOR UPDATE SKIP LOCKED
              ) l
            ), removed AS (
              DELETE FROM public.rate_limit
              WHERE id = ANY(ARRAY(SELECT id FROM locked)) AND last_request < ${cutoff}
              RETURNING id
            )
            SELECT (SELECT count(*)::int FROM page) AS candidates,
                   (SELECT min(last_request) FROM public.rate_limit
                     WHERE id = ANY(ARRAY(SELECT id FROM page))) AS oldest,
                   (SELECT count(*)::int FROM removed) AS removed
          `);
          return result.rows[0];
        });
        if (!page) return 0;
        consecutiveFullPages = page.candidates === 128 ? consecutiveFullPages + 1 : 0;
        const oldestMs = page.oldest === null ? null : Number(page.oldest);
        const lag = consecutiveFullPages >= 3 || (oldestMs !== null && cutoff - oldestMs > 3_600_000);
        const metrics = { candidates: page.candidates, removed: page.removed, oldestMs, consecutiveFullPages };
        if (lag) console.warn("RATE_LIMIT_CLEANUP_LAG", metrics);
        else console.info("RATE_LIMIT_CLEANUP", metrics);
        return page.removed;
      } catch {
        console.warn(busy ? "RATE_LIMIT_CLEANUP_BUSY" : "RATE_LIMIT_CLEANUP_FAILED", { removed: 0 });
        return 0;
      } finally {
        running = false;
      }
    };
    return adapter;
  };
}


/**
 * Build a better-auth instance for megaui (PG drizzle adapter + email hooks).
 */
export function createAuth(config: CreateAuthConfig) {
  const appName = requireNonEmpty(config.appName, "appName");
  const secret = requireNonEmpty(config.secret, "secret");
  const baseURL = requireNonEmpty(config.baseURL, "baseURL");
  const emailExpiryHours = config.emailExpiryHours ?? 1;
  const requireEmailVerification = config.requireEmailVerification ?? false;
  const nodeEnv = config.nodeEnv ?? process.env.NODE_ENV ?? "production";
  const socialProviders = resolveSocialProviders(config.socialProviders ?? {});
  const trustedOriginsSources = config.trustedOrigins ?? {};
  const imagePublicUrlBase = config.allowedImagePublicUrlBase;

  function normalizePersistedUserImage(image: string | null | undefined): string | null {
    try {
      const normalized = assertAllowedUserImageUrl(image, {
        publicUrlBase: imagePublicUrlBase,
      });
      return normalized === "" ? null : normalized;
    } catch (error) {
      if (error instanceof UserImageValidationError) {
        throw new APIError("BAD_REQUEST", {
          code: error.code,
          message: getTranslation(defaultLocale).validators.userImage[error.code],
        });
      }
      throw error;
    }
  }

  const plugins = [
    // FSL-127: first, so its `onRequest` and `before` hook run ahead of every other plugin's.
    ...(config.feishuLogin ? [createFeishuLoginOperationPolicy()] : []),
    // ADM-18: closes the admin plugin's identity writes and `/delete-user` in every mode.
    createIdentityWriteGuard(),
    admin({
      adminRoles: ["admin"],
    }),
    ...(config.feishuLogin ? [feishuLogin(config.feishuLogin)] : []),
  ];
  // HSG-01: enforce the human-only Better Auth plugin allowlist fail-closed at startup.
  assertHumanOnlyAuthPlugins(plugins);

  return betterAuth({
    appName,
    secret,
    baseURL,
    trustedOrigins: async () => resolveAuthTrustedOrigins(trustedOriginsSources),
    database: authDatabase(config.db),
    databaseHooks: {
      user: {
        create: {
          before: async (userRecord) => ({
            data: {
              ...userRecord,
              image:
                userRecord.image == null
                  ? userRecord.image
                  : normalizePersistedUserImage(userRecord.image),
            },
          }),
        },
        update: {
          before: async (userRecord) => {
            if (!("image" in userRecord)) {
              return { data: userRecord };
            }
            return {
              data: {
                ...userRecord,
                image:
                  userRecord.image == null
                    ? userRecord.image
                    : normalizePersistedUserImage(userRecord.image),
              },
            };
          },
        },
      },
      session: {
        create: {
          before: async (created) => {
            const userId = typeof created.userId === "string" ? created.userId : "";
            if (!userId) return;
            const client = await (config.db as unknown as { $client: { connect: () => Promise<import("pg").PoolClient> } }).$client.connect();
            try {
              await client.query("begin");
              await client.query("select pg_advisory_xact_lock($1)", [814021]);
              const result = await client.query<{ ok: boolean }>(
                `select not (banned = true and (ban_expires is null or ban_expires >= clock_timestamp())) as ok
                   from "user" where id = $1`,
                [userId],
              );
              if (result.rows[0]?.ok !== true) {
                await client.query("rollback");
                throw new APIError("FORBIDDEN", { message: "BANNED_USER" });
              }
              await client.query("commit");
            } catch (error) {
              try { await client.query("rollback"); } catch { /* already closed */ }
              throw error;
            } finally {
              client.release();
            }
          },
          after: async (created) => {
            if (!config.onSessionCreated) return;
            const userId = "userId" in created && typeof created.userId === "string" ? created.userId : "";
            if (!created.id || userId === "") return;
            await config.onSessionCreated({ id: created.id, userId });
          },
        },
      },
    },
    user: {
      deleteUser: {
        enabled: false,
      },
    },
    hooks: {
      after: createAuthMiddleware(async (ctx) => {
        if (nodeEnv !== "development") return;
        const returned = ctx.context.returned;
        const devData = (ctx.request as Request & { context?: Record<string, string> } | undefined)
          ?.context;
        if (!returned || !devData) return;

        const dev: Record<string, string> = {};
        if (devData.verificationUrl) {
          dev.verificationUrl = devData.verificationUrl;
          dev.message = "Development mode: Use this verification URL instead of checking email";
        }
        if (devData.resetUrl) {
          dev.resetUrl = devData.resetUrl;
          dev.message = "Development mode: Use this reset URL instead of checking email";
        }
        if (Object.keys(dev).length === 0) return;
        return ctx.json({ ...(returned as object), dev });
      }),
    },
    emailAndPassword: {
      enabled: true,
      autoSignIn: true,
      requireEmailVerification,
      sendResetPassword: async ({ user: authUser, url }, request) => {
        const { locale } = getRefererInfo(request);
        attachDevContext(request, "resetUrl", url, nodeEnv);

        const emailResult = await config.email.sendResetPasswordEmail(authUser.email, {
          name: authUser.name || authUser.email.split("@")[0] || "user",
          resetUrl: url,
          expiryHours: emailExpiryHours,
          appName,
          locale,
        });

        if (!emailResult.success) {
          const t = getTranslation(locale as SupportedLocale);
          throw new APIError("INTERNAL_SERVER_ERROR", {
            code: "EMAIL_SEND_FAILED",
            message: t.auth.authErrors.EMAIL_SEND_FAILED,
          });
        }
      },
    },
    emailVerification: {
      sendOnSignUp: requireEmailVerification,
      sendVerificationEmail: async ({ user: authUser, url }, request) => {
        const { locale, lastSegment } = getRefererInfo(request);
        const isUserInitiated = request?.headers?.get("x-resend-source") === "user-initiated";

        // better-auth may auto-trigger verification on sign-in when the
        // account is unverified; skip unless the user explicitly resends.
        if (lastSegment === "signin" && !isUserInitiated) {
          return;
        }

        attachDevContext(request, "verificationUrl", url, nodeEnv);

        const emailResult = await config.email.sendVerificationEmail(authUser.email, {
          name: authUser.name || authUser.email.split("@")[0] || "user",
          verificationUrl: url,
          expiryHours: emailExpiryHours,
          appName,
          locale,
        });

        if (!emailResult.success) {
          const t = getTranslation(locale as SupportedLocale);
          throw new APIError("INTERNAL_SERVER_ERROR", {
            code: "EMAIL_SEND_FAILED",
            message: t.auth.authErrors.EMAIL_SEND_FAILED,
          });
        }
      },
      autoSignInAfterVerification: true,
    },
    socialProviders,
    account: {
      accountLinking: {
        enabled: true,
        trustedProviders: [],
      },
    },
    session: {
      // Every session is re-read server side (the Feishu mode also checks its
      // `feishu_login_sessions` row, FSL-126). A signed cookie cache would keep a
      // removed session usable until it expires, so keep it disabled for every mode.
      // FSL-133: the session declares no additional (enterprise) field.
      cookieCache: {
        enabled: false,
      },
    },
    plugins,
    rateLimit: {
      storage: "database",
      enabled: nodeEnv === "production",
      customRules: {
        "/send-verification-email": {
          window: 60,
          max: 1,
        },
        "/request-password-reset": {
          window: 60,
          max: 1,
        },
        ...(config.feishuLogin ? { [FEISHU_LOGIN_REQUEST_PATH]: feishuLoginRequestRateLimitRule } : {}),
      },
    },
  });
}

export type Auth = ReturnType<typeof createAuth>;

export { toNextJsHandler } from "better-auth/next-js";
