import { z } from "zod";

/**
 * Build-time env schema (imported by `next.config.ts`).
 * Runtime-only secrets (auth / DB) are read lazily in `lib/auth.ts`
 * and health so CI build stays green without baking secrets into the image.
 * Auth-mail configuration is parsed only in `lib/email-runtime.ts`.
 */
const envSchema = z.object({
  NODE_ENV: z
    .enum(["development", "test", "production"])
    .default("development"),
  MEGAUI_APP_NAME: z.string().min(1).default("megaui"),
  MEGA2_OCI_BASE_URL: z.string().refine(value => {
    if (!value.trim()) return true;
    try {
      const url = new URL(value);
      return ["http:", "https:"].includes(url.protocol) && !url.username && !url.password && url.pathname === "/" && !url.search && !url.hash;
    } catch { return false; }
  }, "MEGA2_OCI_BASE_URL must be an HTTP(S) origin").optional(),
  // FSL-132: AUTH_MODE / AUTH_PROVIDER are parsed only by `resolveAuthMode`
  // (@megaui/core, GC-02); startup refuses a pair it rejects (instrumentation.ts).
});

export type Env = z.infer<typeof envSchema>;

function loadEnv(): Env {
  const parsed = envSchema.safeParse(process.env);

  if (!parsed.success) {
    const message = parsed.error.issues
      .map((issue) => `${issue.path.join(".")}: ${issue.message}`)
      .join("; ");
    throw new Error(`Invalid environment configuration: ${message}`);
  }

  return parsed.data;
}

export const env: Env = loadEnv();

function requireEnv(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(
      `[@megaui/web] ${name} is required at runtime (GC-07 fail-closed)`,
    );
  }
  return value;
}

/** Runtime config for auth / DB (not validated at build). */
export function getRuntimeSecrets() {
  return {
    appName: env.MEGAUI_APP_NAME,
    databaseUrl: requireEnv("DATABASE_URL"),
    betterAuthSecret: requireEnv("BETTER_AUTH_SECRET"),
    betterAuthUrl: requireEnv("BETTER_AUTH_URL"),
    appBaseUrl: process.env.APP_BASE_URL?.trim() || requireEnv("BETTER_AUTH_URL"),
    trustedOrigins: process.env.BETTER_AUTH_TRUSTED_ORIGINS?.trim(),
    s3PublicUrl: process.env.S3_PUBLIC_URL?.trim(),
  };
}

export interface Mega2BotAssertionRuntimeConfig {
  readonly secret: string;
  readonly kid: string;
}

/**
 * BOT-07: Lazily reads `MEGA2_BOT_ASSERTION_SECRET` & `MEGA2_BOT_ASSERTION_KID`
 * at request time so unset values never block `next build` or human traffic.
 * Returns `null` when unconfigured or when the secret is shorter than 32 bytes.
 */
export function getMega2BotAssertionConfig(
  source: Readonly<Record<string, string | undefined>> = process.env,
): Mega2BotAssertionRuntimeConfig | null {
  const secret = source.MEGA2_BOT_ASSERTION_SECRET?.trim();
  const kid = source.MEGA2_BOT_ASSERTION_KID?.trim() || "v1";
  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    return null;
  }
  return { secret, kid };
}

/** Minimum length of `MEGA2_INTERNAL_ADMIN_BEARER`, matching Mega2's `oauth.internal_admin_token` check. */
export const MEGA2_INTERNAL_ADMIN_BEARER_MIN_LENGTH = 32;

/**
 * Lazily reads `MEGA2_INTERNAL_ADMIN_BEARER` (the Bearer token Mega2 accepts as
 * `MEGA_OAUTH__INTERNAL_ADMIN_TOKEN` on its internal admin endpoints) at request
 * time, like `getMega2BotAssertionConfig`, so an unset value never blocks
 * `next build` or human traffic. Returns `null` when unset or blank. A value that
 * is set but shorter than 32 characters is a misconfiguration and throws
 * (GC-07): it is never silently treated as unset. The value is never echoed.
 */
export function getMega2InternalAdminBearer(
  source: Readonly<Record<string, string | undefined>> = process.env,
): string | null {
  const token = source.MEGA2_INTERNAL_ADMIN_BEARER?.trim();
  if (!token) {
    return null;
  }
  if (token.length < MEGA2_INTERNAL_ADMIN_BEARER_MIN_LENGTH) {
    throw new Error(
      `[@megaui/web] MEGA2_INTERNAL_ADMIN_BEARER must be at least ${MEGA2_INTERNAL_ADMIN_BEARER_MIN_LENGTH} characters when set (GC-07 fail-closed)`,
    );
  }
  return token;
}
