// BOT-03 / BOT-33 (ADR-BOT-02): Dynamic short-lived bot grant issuance, SHA-256 storage, listing, and owner revocation.
import { randomBytes, randomUUID } from "node:crypto";
import {
  megaBotGrants,
  megaBots,
  megaBotStatuses,
  type Database,
  type MegaBotGrant,
} from "@megaui/database";
import { desc, eq } from "drizzle-orm";
import {
  MegaBadRequestError,
  MegaForbiddenError,
  MegaNotFoundError,
} from "../../errors";
import {
  isMega2BotScope,
  mapBotRow,
  normalizeBotPathPrefixes,
  normalizeBotScopes,
} from "./bots";
import { sha256Hex } from "./tokens";
import {
  BOT_GRANT_DEFAULT_TTL_SECONDS,
  BOT_GRANT_MAX_TTL_SECONDS,
  BOT_GRANT_PREFIX,
  BotDisabledError,
  type BotGrantRecord,
  type BotRecord,
  type BotScope,
  type IssueBotGrantInput,
  type IssuedBotGrant,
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

export function mapBotGrantRow(
  row: MegaBotGrant,
  botMeta?: { slug: string; displayName: string },
): BotGrantRecord {
  return {
    id: row.id,
    botId: row.botId,
    ...(botMeta ? { botSlug: botMeta.slug, botDisplayName: botMeta.displayName } : {}),
    userId: row.userId,
    label: row.label ?? null,
    grantPrefix: row.grantPrefix,
    scopes: [...(row.scopes as BotScope[])],
    pathPrefixes: [...row.pathPrefixes],
    resourceIds: [...row.resourceIds],
    expiresAt: row.expiresAt.toISOString(),
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function issueBotGrant(
  db: Database,
  input: IssueBotGrantInput,
  actorUserId: string,
): Promise<IssuedBotGrant> {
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

  const now = new Date();
  const validated = validateBotGrantRequest(mapBotRow(row), input, actorUserId, now);

  const rawSecret = randomBytes(32).toString("base64url");
  const plaintextGrant = `${BOT_GRANT_PREFIX}${rawSecret}`;
  const grantHash = sha256Hex(plaintextGrant);
  const grantPrefix = `${BOT_GRANT_PREFIX}${rawSecret.slice(0, 8)}`;
  const id = `bgrant_${randomUUID().replace(/-/g, "")}`;

  const [inserted] = await db
    .insert(megaBotGrants)
    .values({
      id,
      botId: validated.bot.id,
      userId: validated.userId,
      label: validated.label,
      grantPrefix,
      grantHash,
      scopes: validated.scopes,
      pathPrefixes: validated.pathPrefixes,
      resourceIds: validated.resourceIds,
      expiresAt: validated.expiresAt,
      lastUsedAt: null,
      revokedAt: null,
      createdAt: now,
    })
    .returning();

  if (!inserted) {
    throw new Error("Failed to insert bot grant");
  }

  return {
    grant: mapBotGrantRow(inserted, {
      slug: validated.bot.slug,
      displayName: validated.bot.displayName,
    }),
    plaintextGrant,
    ttlSeconds: validated.ttlSeconds,
  };
}

export async function listUserBotGrants(
  db: Database,
  actorUserId: string,
): Promise<BotGrantRecord[]> {
  const rows = await db
    .select({
      grant: megaBotGrants,
      botSlug: megaBots.slug,
      botDisplayName: megaBots.displayName,
    })
    .from(megaBotGrants)
    .innerJoin(megaBots, eq(megaBotGrants.botId, megaBots.id))
    .where(eq(megaBotGrants.userId, actorUserId))
    .orderBy(desc(megaBotGrants.createdAt), desc(megaBotGrants.id));

  return rows.map((r) =>
    mapBotGrantRow(r.grant, {
      slug: r.botSlug,
      displayName: r.botDisplayName,
    }),
  );
}

export async function revokeBotGrant(
  db: Database,
  grantId: string,
  actorUserId: string,
): Promise<BotGrantRecord> {
  const [existing] = await db
    .select()
    .from(megaBotGrants)
    .where(eq(megaBotGrants.id, grantId))
    .limit(1);

  if (!existing) {
    throw new MegaNotFoundError("BotGrant", grantId);
  }
  if (existing.userId !== actorUserId) {
    throw new MegaForbiddenError("Cannot revoke another user's bot grant");
  }
  if (existing.revokedAt) {
    return mapBotGrantRow(existing);
  }

  const now = new Date();
  const [updated] = await db
    .update(megaBotGrants)
    .set({ revokedAt: now })
    .where(eq(megaBotGrants.id, grantId))
    .returning();

  return mapBotGrantRow(updated!);
}
