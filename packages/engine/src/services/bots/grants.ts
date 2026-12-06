// megaui-only (BOT-03 / BOT-33 / BOT-26 / ADR-BOT-02): Dynamic short-lived bot grant issuance, SHA-256 storage,
// owner listing/revocation, runtime grant ∩ bot intersection, and transactional resource registration.
import { randomBytes, randomUUID } from "node:crypto";
import {
  megaBotGrantResources,
  megaBotGrants,
  megaBots,
  megaBotStatuses,
  type Database,
  type MegaBotGrant,
  type MegaBotGrantResourceType,
} from "@megaui/database";
import { and, desc, eq } from "drizzle-orm";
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
import { sha256Hex, timingSafeHexEqual } from "./tokens";
import {
  BOT_GRANT_DEFAULT_TTL_SECONDS,
  BOT_GRANT_MAX_TTL_SECONDS,
  BOT_GRANT_PREFIX,
  BotDisabledError,
  BotPathDeniedError,
  BotScopeDeniedError,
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

export type DrizzleTx = Parameters<Parameters<Database["transaction"]>[0]>[0];
export type DatabaseOrTx = Database | DrizzleTx;

export interface VerifiedBotGrant {
  grant: BotGrantRecord;
  bot: BotRecord;
  effectiveScopes: BotScope[];
  effectivePathPrefixes: string[];
}

export interface RegisterGrantResourceInput {
  grantId: string;
  resourceType: MegaBotGrantResourceType;
  resourceId: string;
}

/**
 * Component-boundary intersection of grant path prefixes and bot allowed path prefixes.
 * Never allows `/app` to intersect with `/app2`.
 */
export function intersectPathPrefixes(
  grantPrefixes: readonly string[],
  botAllowedPrefixes: readonly string[],
): string[] {
  const seen = new Set<string>();
  const result: string[] = [];
  for (const g of grantPrefixes) {
    for (const b of botAllowedPrefixes) {
      let candidate: string | null = null;
      if (isPathWithinPrefix(g, b)) {
        candidate = g;
      } else if (isPathWithinPrefix(b, g)) {
        candidate = b;
      }
      if (candidate !== null && !seen.has(candidate)) {
        seen.add(candidate);
        result.push(candidate);
      }
    }
  }
  return result;
}

/**
 * Guard helper for Mega2 path-scoped routes (ADR-BOT-02):
 * rejects empty `effectivePathPrefixes` (or uncovered target path) with 403 BOT_PATH_DENIED.
 */
export function assertGrantAllowsMega2Path(
  effectivePathPrefixes: readonly string[],
  candidatePath?: string,
): string[] {
  if (effectivePathPrefixes.length === 0) {
    throw new BotPathDeniedError(
      "Effective path prefixes are empty for Mega2 repository access",
    );
  }
  if (
    candidatePath !== undefined &&
    !isPathCoveredByAnyPrefix(candidatePath, effectivePathPrefixes)
  ) {
    throw new BotPathDeniedError(
      `Path '${candidatePath}' is outside effective grant path prefixes`,
    );
  }
  return [...effectivePathPrefixes];
}

export async function verifyBotGrant(
  db: Database,
  plaintextGrant: string,
  expectedBotId?: string,
  now = new Date(),
): Promise<VerifiedBotGrant | null> {
  if (
    typeof plaintextGrant !== "string" ||
    !plaintextGrant.startsWith(BOT_GRANT_PREFIX) ||
    plaintextGrant.length < BOT_GRANT_PREFIX.length + 16
  ) {
    return null;
  }

  const computedHash = sha256Hex(plaintextGrant);
  const [row] = await db
    .select({
      grant: megaBotGrants,
      bot: megaBots,
    })
    .from(megaBotGrants)
    .innerJoin(megaBots, eq(megaBotGrants.botId, megaBots.id))
    .where(eq(megaBotGrants.grantHash, computedHash))
    .limit(1);

  if (!row) {
    return null;
  }
  if (!timingSafeHexEqual(computedHash, row.grant.grantHash)) {
    return null;
  }
  if (expectedBotId !== undefined && row.grant.botId !== expectedBotId) {
    return null;
  }
  if (row.grant.revokedAt !== null) {
    return null;
  }
  if (row.grant.expiresAt.getTime() <= now.getTime()) {
    return null;
  }
  if (row.bot.status !== megaBotStatuses.ACTIVE) {
    return null;
  }

  const bot = mapBotRow(row.bot);
  const grant = mapBotGrantRow(row.grant, {
    slug: bot.slug,
    displayName: bot.displayName,
  });

  const botScopeSet = new Set<BotScope>(bot.allowedScopes);
  const effectiveScopes = grant.scopes.filter((s) => botScopeSet.has(s));
  if (effectiveScopes.length === 0) {
    throw new BotScopeDeniedError(
      "Effective grant scopes are empty after intersecting with bot allowedScopes",
    );
  }

  const effectivePathPrefixes = intersectPathPrefixes(
    grant.pathPrefixes,
    bot.allowedPathPrefixes,
  );

  await db
    .update(megaBotGrants)
    .set({ lastUsedAt: now })
    .where(eq(megaBotGrants.id, row.grant.id));

  return {
    grant: { ...grant, lastUsedAt: now.toISOString() },
    bot,
    effectiveScopes,
    effectivePathPrefixes,
  };
}

export async function registerGrantResource(
  tx: DrizzleTx,
  input: RegisterGrantResourceInput,
): Promise<void> {
  if (!input.grantId || !input.resourceId) {
    throw new MegaBadRequestError("grantId and resourceId are required");
  }
  await tx
    .insert(megaBotGrantResources)
    .values({
      id: `bgr_${randomUUID().replace(/-/g, "")}`,
      grantId: input.grantId,
      resourceType: input.resourceType,
      resourceId: input.resourceId,
      createdAt: new Date(),
    })
    .onConflictDoNothing({
      target: [
        megaBotGrantResources.grantId,
        megaBotGrantResources.resourceType,
        megaBotGrantResources.resourceId,
      ],
    });
}

export async function hasGrantResourceAccess(
  db: DatabaseOrTx,
  grantId: string,
  resourceType: MegaBotGrantResourceType,
  resourceId: string,
): Promise<boolean> {
  if (!grantId || !resourceId) {
    return false;
  }
  const [grantRow] = await db
    .select({ resourceIds: megaBotGrants.resourceIds })
    .from(megaBotGrants)
    .where(eq(megaBotGrants.id, grantId))
    .limit(1);

  if (!grantRow) {
    return false;
  }
  if (grantRow.resourceIds.includes(resourceId)) {
    return true;
  }

  const [registered] = await db
    .select({ id: megaBotGrantResources.id })
    .from(megaBotGrantResources)
    .where(
      and(
        eq(megaBotGrantResources.grantId, grantId),
        eq(megaBotGrantResources.resourceType, resourceType),
        eq(megaBotGrantResources.resourceId, resourceId),
      ),
    )
    .limit(1);

  return registered !== undefined;
}
