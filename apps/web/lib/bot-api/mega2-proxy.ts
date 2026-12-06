// BOT-08: Shared megaui -> mega2 Bot proxy injecting 60s HS256 X-Mega-Service-Assertion & stripping sensitive client headers.
import {
  normalizeCanonicalPathPrefix,
  resolveMega2BaseUrl,
  signMega2ServiceAssertion,
} from "@megaui/engine";

import { getMega2BotAssertionConfig } from "@/lib/env";
import type { AuthenticatedBotContext } from "./auth";
import { BotApiError } from "./errors";

const DEFAULT_PROXY_TIMEOUT_MS = 15_000;
// eslint-disable-next-line no-control-regex
const UNSAFE_SEGMENT_CHAR = /[\\\x00-\x1f\x7f]/;
const ENCODED_TRAVERSAL_PATTERN = /%(?:2f|5c|00)/i;

/**
 * Validates route path segments strictly (no empty, `.`, `..`, backslashes, control chars, or encoded slashes/nulls).
 */
export function assertSafeRouteSegments(
  segments: readonly string[],
  rawUrlPath?: string,
): readonly string[] {
  if (rawUrlPath && ENCODED_TRAVERSAL_PATTERN.test(rawUrlPath)) {
    throw new BotApiError(
      403,
      "BOT_ROUTE_FORBIDDEN",
      "Encoded path traversal or separator is forbidden on Bot API routes",
    );
  }
  if (!Array.isArray(segments) || segments.length === 0) {
    throw new BotApiError(403, "BOT_ROUTE_FORBIDDEN", "Route path is empty");
  }
  for (const seg of segments) {
    if (
      typeof seg !== "string" ||
      seg.length === 0 ||
      seg === "." ||
      seg === ".." ||
      seg.includes("/") ||
      UNSAFE_SEGMENT_CHAR.test(seg)
    ) {
      throw new BotApiError(
        403,
        "BOT_ROUTE_FORBIDDEN",
        "Route contains forbidden path segment",
      );
    }
  }
  return segments;
}

/**
 * Normalizes an optional target repo path parameter for component-boundary checking.
 * Rejects traversal (`..`/`.`) or non-canonical paths with `403 BOT_PATH_DENIED`.
 */
export function parseOptionalTargetRepoPath(raw: unknown): string | undefined {
  if (raw === undefined || raw === null || raw === "") {
    return undefined;
  }
  if (typeof raw !== "string") {
    throw new BotApiError(403, "BOT_PATH_DENIED", "Invalid repository path parameter");
  }
  const candidate = raw.startsWith("/") ? raw : `/${raw}`;
  const trimmed =
    candidate.length > 1 && candidate.endsWith("/")
      ? candidate.slice(0, -1)
      : candidate;
  try {
    return normalizeCanonicalPathPrefix(trimmed);
  } catch {
    throw new BotApiError(
      403,
      "BOT_PATH_DENIED",
      `Repository path '${raw}' is not a valid canonical path`,
    );
  }
}

export interface ForwardToMega2Input {
  readonly context: AuthenticatedBotContext;
  readonly method: "GET" | "POST";
  /** Canonical Mega2 upstream path, e.g. `/api/v1/tree`. */
  readonly upstreamPath: string;
  readonly searchParams?: URLSearchParams;
  readonly body?: string;
  readonly contentType?: string | null;
  readonly accept?: string | null;
  readonly timeoutMs?: number;
}

export async function forwardBotRequestToMega2(
  input: ForwardToMega2Input,
): Promise<Response> {
  const assertionConfig = getMega2BotAssertionConfig();
  if (!assertionConfig) {
    throw new BotApiError(
      503,
      "BOT_UPSTREAM_UNCONFIGURED",
      "MEGA2_BOT_ASSERTION_SECRET is not configured for Mega2 Bot proxy",
    );
  }

  const signed = signMega2ServiceAssertion({
    secret: assertionConfig.secret,
    kid: assertionConfig.kid,
    botId: input.context.bot.id,
    botSlug: input.context.bot.slug,
    delegatorUsername: input.context.delegatorUsername,
    grantId: input.context.grant.id,
    effectiveScopes: input.context.effectiveScopes,
    effectivePathPrefixes: input.context.effectivePathPrefixes,
  });

  let baseUrl: string;
  try {
    baseUrl = resolveMega2BaseUrl();
  } catch {
    throw new BotApiError(
      503,
      "BOT_UPSTREAM_UNCONFIGURED",
      "MEGA2_PUBLIC_BASE_URL is not configured for Mega2 Bot proxy",
    );
  }
  const targetUrl = new URL(input.upstreamPath, baseUrl);
  if (input.searchParams) {
    targetUrl.search = input.searchParams.toString();
  }

  // Construct outbound headers from scratch: strictly strips Cookie, Authorization,
  // X-Mega-Bot-Grant, Proxy-Authorization, and any client-supplied X-Mega-Service-Assertion.
  const outboundHeaders = new Headers();
  outboundHeaders.set("X-Mega-Service-Assertion", signed.token);
  if (input.accept) {
    outboundHeaders.set("Accept", input.accept);
  }
  if (input.body !== undefined) {
    outboundHeaders.set(
      "Content-Type",
      input.contentType || "application/json",
    );
  }

  let upstreamResponse: Response;
  try {
    upstreamResponse = await fetch(targetUrl.toString(), {
      method: input.method,
      headers: outboundHeaders,
      body: input.method === "POST" ? input.body : undefined,
      signal: AbortSignal.timeout(input.timeoutMs ?? DEFAULT_PROXY_TIMEOUT_MS),
      cache: "no-store",
    });
  } catch {
    throw new BotApiError(
      502,
      "BOT_UPSTREAM_ERROR",
      "Mega2 upstream request failed or timed out",
    );
  }

  // Pass through upstream status and body verbatim (preserves 403/404/200 without swallowing).
  const responseHeaders = new Headers();
  const upstreamContentType = upstreamResponse.headers.get("content-type");
  if (upstreamContentType) {
    responseHeaders.set("Content-Type", upstreamContentType);
  }
  responseHeaders.set("Cache-Control", "no-store");

  return new Response(upstreamResponse.body, {
    status: upstreamResponse.status,
    headers: responseHeaders,
  });
}
