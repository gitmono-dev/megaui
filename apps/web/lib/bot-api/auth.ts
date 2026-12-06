// BOT-21 (ADR-BOT-02 / ADR-BOT-03): Dual-credential sessionless auth middleware for /api/mega/bot/v1/**.
// Strictly ignores human Cookie headers and never invokes Better Auth getSession.
import { getPool } from "@megaui/database";
import {
  assertGrantAllowsMega2Path,
  BotPathDeniedError,
  BotScopeDeniedError,
  MEGA2_RESERVED_ANONYMOUS_USER,
  type BotGrantRecord,
  type BotRecord,
  type BotScope,
  type BotTokenRecord,
} from "@megaui/engine";

import { getBotsDomain } from "@/lib/engine";
import { deriveMega2Actor, feishuMega2Principal } from "@/lib/mega2-session";
import { BotApiError } from "./errors";

// eslint-disable-next-line no-control-regex
const INVALID_USERNAME_CHAR = /[\s\x00-\x1f\x7f]/;

export interface AuthenticateBotOptions {
  /** When true (Mega2 path-scoped routes), rejects empty effectivePathPrefixes or uncovered targetPath with 403 BOT_PATH_DENIED. */
  readonly requirePathPrefix?: boolean;
  /** Optional canonical target path to validate against effectivePathPrefixes when requirePathPrefix is true. */
  readonly targetPath?: string;
}

export interface AuthenticatedBotContext {
  readonly bot: BotRecord;
  readonly token: BotTokenRecord;
  readonly grant: BotGrantRecord;
  readonly delegatorUserId: string;
  readonly delegatorUsername: string;
  readonly effectiveScopes: BotScope[];
  readonly effectivePathPrefixes: string[];
}

function parseBearerBotToken(headers: Headers): string | null {
  const raw = headers.get("authorization")?.trim();
  if (!raw) return null;
  const match = /^Bearer\s+(\S+)$/i.exec(raw);
  if (!match?.[1]) return null;
  return match[1];
}

function isUserCurrentlyBanned(
  banned: boolean | null,
  banExpires: Date | null,
  now = new Date(),
): boolean {
  if (banned !== true) return false;
  if (banExpires === null) return true;
  return banExpires.getTime() > now.getTime();
}

function sanitizeDelegatorUsername(candidate: string | undefined): string | null {
  if (!candidate) return null;
  if (
    candidate.length === 0 ||
    candidate === MEGA2_RESERVED_ANONYMOUS_USER ||
    INVALID_USERNAME_CHAR.test(candidate)
  ) {
    return null;
  }
  return candidate;
}

/**
 * Sessionless FSL-156 delegator resolution directly from PostgreSQL (never reads cookies or calls Better Auth).
 */
async function resolveSessionlessDelegatorUsername(
  userId: string,
): Promise<string | null> {
  const pool = getPool();
  const userResult = await pool.query<{
    id: string;
    name: string;
    email: string | null;
    banned: boolean | null;
    ban_expires: Date | null;
  }>(
    `select id, name, email, banned, ban_expires from "user" where id = $1 limit 1`,
    [userId],
  );
  const userRow = userResult.rows[0];
  if (!userRow) {
    return null;
  }
  if (isUserCurrentlyBanned(userRow.banned, userRow.ban_expires)) {
    return null;
  }

  // Check if this user has an active Feishu identity binding (FSL-156 -> fs_<userId>)
  const feishuResult = await pool.query<{ user_id: string }>(
    `select user_id from feishu_identities where user_id = $1 limit 1`,
    [userId],
  );
  if ((feishuResult.rowCount ?? 0) > 0) {
    const principal = feishuMega2Principal(userId);
    // FSL-156 conflict check: ensure no other local user derives to the same principal
    const others = await pool.query<{ id: string; name: string; email: string | null }>(
      `select id, name, email from "user" where id <> $1 and (name = $2 or lower(split_part(email, '@', 1)) = lower($2))`,
      [userId, principal],
    );
    for (const other of others.rows) {
      if (deriveMega2Actor({ name: other.name, email: other.email }) === principal) {
        return null;
      }
    }
    return sanitizeDelegatorUsername(principal);
  }

  // Legacy user: derive via REF-10 rule; if display name contains spaces, fall back to email local part
  const derived = deriveMega2Actor({ name: userRow.name, email: userRow.email });
  const direct = sanitizeDelegatorUsername(derived);
  if (direct) {
    return direct;
  }
  if (userRow.email) {
    const at = userRow.email.indexOf("@");
    if (at > 0) {
      return sanitizeDelegatorUsername(userRow.email.slice(0, at));
    }
  }
  return null;
}

export async function authenticateBotRequest(
  request: Request,
  requiredScope?: BotScope,
  options: AuthenticateBotOptions = {},
): Promise<AuthenticatedBotContext> {
  // Never read request.headers.get("cookie") and never invoke Better Auth getSession.
  const rawToken = parseBearerBotToken(request.headers);
  if (!rawToken) {
    throw new BotApiError(
      401,
      "BOT_TOKEN_INVALID",
      "Missing or malformed Authorization: Bearer mbot_* header",
    );
  }

  const botsDomain = getBotsDomain();
  const verifiedToken = await botsDomain.verifyBotToken(rawToken);
  if (!verifiedToken) {
    throw new BotApiError(
      401,
      "BOT_TOKEN_INVALID",
      "Bot token is invalid, revoked, or belongs to a disabled bot",
    );
  }

  const rawGrant = request.headers.get("x-mega-bot-grant")?.trim();
  if (!rawGrant) {
    throw new BotApiError(
      401,
      "BOT_GRANT_INVALID",
      "Missing X-Mega-Bot-Grant header",
    );
  }

  let verifiedGrant;
  try {
    verifiedGrant = await botsDomain.verifyBotGrant(rawGrant, verifiedToken.bot.id);
  } catch (error) {
    if (error instanceof BotScopeDeniedError) {
      throw new BotApiError(403, "BOT_SCOPE_DENIED", error.message);
    }
    throw error;
  }

  if (!verifiedGrant) {
    throw new BotApiError(
      401,
      "BOT_GRANT_INVALID",
      "Bot grant is invalid, expired, revoked, or does not belong to this bot",
    );
  }

  const delegatorUsername = await resolveSessionlessDelegatorUsername(
    verifiedGrant.grant.userId,
  );
  if (!delegatorUsername) {
    throw new BotApiError(
      403,
      "BOT_DELEGATOR_UNAVAILABLE",
      "Delegator account is unavailable, banned, or has no valid Mega2 principal mapping",
    );
  }

  if (
    requiredScope !== undefined &&
    !verifiedGrant.effectiveScopes.includes(requiredScope)
  ) {
    throw new BotApiError(
      403,
      "BOT_SCOPE_DENIED",
      `Effective grant scopes do not include required scope '${requiredScope}'`,
    );
  }

  if (options.requirePathPrefix) {
    try {
      assertGrantAllowsMega2Path(
        verifiedGrant.effectivePathPrefixes,
        options.targetPath,
      );
    } catch (error) {
      if (error instanceof BotPathDeniedError) {
        throw new BotApiError(403, "BOT_PATH_DENIED", error.message);
      }
      throw error;
    }
  }

  return {
    bot: verifiedToken.bot,
    token: verifiedToken.token,
    grant: verifiedGrant.grant,
    delegatorUserId: verifiedGrant.grant.userId,
    delegatorUsername,
    effectiveScopes: verifiedGrant.effectiveScopes,
    effectivePathPrefixes: verifiedGrant.effectivePathPrefixes,
  };
}
