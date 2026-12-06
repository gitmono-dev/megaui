// BOT-03 (ADR-BOT-02): Dynamic short-lived bot grant TTL & scope/path subset validation.
import { megaBots, megaBotStatuses, type Database } from "@megaui/database";
import { eq } from "drizzle-orm";
import { MegaBadRequestError, MegaNotFoundError } from "../../errors";
import {
  isMega2BotScope,
  mapBotRow,
  normalizeBotPathPrefixes,
  normalizeBotScopes,
} from "./bots";
import {
  BOT_GRANT_DEFAULT_TTL_SECONDS,
  BOT_GRANT_MAX_TTL_SECONDS,
  BotDisabledError,
  type BotRecord,
  type BotScope,
  type IssueBotGrantInput,
  type ValidatedBotGrantRequest,
} from "./types";

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

/**
 * Component-boundary prefix check for canonical paths (`/` or `/seg/seg`).
 * `/app` covers `/app` and `/app/sub`, never `/app2`.
 */
export function isPathWithinPrefix(candidatePath: string, allowedPrefix: string): boolean {
  if (allowedPrefix === "/") {
    return candidatePath.startsWith("/");
  }
  if (candidatePath === allowedPrefix) {
    return true;
  }
  return candidatePath.startsWith(`${allowedPrefix}/`);
}

export function isPathCoveredByAnyPrefix(
  candidatePath: string,
  allowedPrefixes: readonly string[],
): boolean {
  return allowedPrefixes.some((prefix) => isPathWithinPrefix(candidatePath, prefix));
}

function normalizeGrantLabel(raw: unknown): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== "string") {
    throw new MegaBadRequestError("Grant label must be a string or null");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > 120 || CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new MegaBadRequestError(
      "Grant label must be <= 120 chars without control characters",
    );
  }
  return trimmed;
}

function normalizeGrantTtlSeconds(raw: unknown): number {
  if (raw === undefined) {
    return BOT_GRANT_DEFAULT_TTL_SECONDS;
  }
  if (
    typeof raw !== "number" ||
    !Number.isFinite(raw) ||
    !Number.isInteger(raw)
  ) {
    throw new MegaBadRequestError("ttlSeconds must be an integer");
  }
  if (raw <= 0 || raw > BOT_GRANT_MAX_TTL_SECONDS) {
    throw new MegaBadRequestError(
      `ttlSeconds must be between 1 and ${BOT_GRANT_MAX_TTL_SECONDS} seconds`,
    );
  }
  return raw;
}

function normalizeGrantResourceIds(raw: unknown): string[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new MegaBadRequestError("resourceIds must be an array");
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    if (typeof item !== "string") {
      throw new MegaBadRequestError("Each resourceId must be a string");
    }
    const trimmed = item.trim();
    if (trimmed.length === 0 || trimmed.length > 128 || CONTROL_CHAR_REGEX.test(trimmed)) {
      throw new MegaBadRequestError(
        "Each resourceId must be 1..128 chars without control characters",
      );
    }
    if (!seen.has(trimmed)) {
      seen.add(trimmed);
      result.push(trimmed);
    }
  }
  return result;
}

export function validateBotGrantRequest(
  bot: BotRecord,
  input: IssueBotGrantInput,
  actorUserId: string,
  now = new Date(),
): ValidatedBotGrantRequest {
  if (!actorUserId || typeof actorUserId !== "string") {
    throw new MegaBadRequestError("actorUserId is required");
  }
  if (bot.status !== megaBotStatuses.ACTIVE) {
    throw new BotDisabledError(bot.id);
  }

  const ttlSeconds = normalizeGrantTtlSeconds(input.ttlSeconds);
  const label = normalizeGrantLabel(input.label);
  const scopes: BotScope[] = normalizeBotScopes(input.scopes);

  const botScopeSet = new Set<BotScope>(bot.allowedScopes);
  for (const scope of scopes) {
    if (!botScopeSet.has(scope)) {
      throw new MegaBadRequestError(
        `Requested scope '${scope}' exceeds bot allowedScopes`,
      );
    }
  }

  const pathPrefixes = normalizeBotPathPrefixes(input.pathPrefixes);
  const requiresMega2Paths = scopes.some((scope) => isMega2BotScope(scope));

  if (requiresMega2Paths) {
    if (pathPrefixes.length === 0) {
      throw new MegaBadRequestError(
        "pathPrefixes must be non-empty when requesting Mega2 scopes",
      );
    }
    for (const prefix of pathPrefixes) {
      if (!isPathCoveredByAnyPrefix(prefix, bot.allowedPathPrefixes)) {
        throw new MegaBadRequestError(
          `Requested pathPrefix '${prefix}' exceeds bot allowedPathPrefixes`,
        );
      }
    }
  } else {
    // Pure Docs/Channels grants may pass empty pathPrefixes; if any non-empty prefix is supplied,
    // it must still respect the bot's configured prefix boundary.
    for (const prefix of pathPrefixes) {
      if (!isPathCoveredByAnyPrefix(prefix, bot.allowedPathPrefixes)) {
        throw new MegaBadRequestError(
          `Requested pathPrefix '${prefix}' exceeds bot allowedPathPrefixes`,
        );
      }
    }
  }

  const resourceIds = normalizeGrantResourceIds(input.resourceIds);
  const expiresAt = new Date(now.getTime() + ttlSeconds * 1000);

  return {
    bot,
    userId: actorUserId,
    label,
    scopes,
    pathPrefixes,
    resourceIds,
    ttlSeconds,
    expiresAt,
  };
}

export async function issueBotGrant(
  db: Database,
  input: IssueBotGrantInput,
  actorUserId: string,
): Promise<ValidatedBotGrantRequest> {
  if (!input?.botId || typeof input.botId !== "string") {
    throw new MegaBadRequestError("botId is required");
  }

  const [row] = await db
    .select()
    .from(megaBots)
    .where(eq(megaBots.id, input.botId))
    .limit(1);

  if (!row) {
    throw new MegaNotFoundError("Bot", input.botId);
  }

  return validateBotGrantRequest(mapBotRow(row), input, actorUserId);
}
