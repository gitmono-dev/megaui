// megaui-only (BOT-02 / BOT-32 / ADR-BOT-01): Bot registration, lookup, listing, tightening, soft deactivation, and input normalization.
import { randomUUID } from "node:crypto";
import {
  megaBotGrants,
  megaBots,
  megaBotStatuses,
  megaBotTokens,
  type Database,
  type MegaBot,
  type MegaBotStatus,
} from "@megaui/database";
import { and, desc, eq, isNull } from "drizzle-orm";
import { MegaBadRequestError, MegaNotFoundError } from "../../errors";
import {
  BOT_MAX_PATH_PREFIXES,
  BOT_MEGA2_SCOPES,
  BOT_SCOPES,
  BOT_SLUG_REGEX,
  BotSlugConflictError,
  type BotRecord,
  type BotScope,
  type CreateBotInput,
  type DeactivateBotResult,
  type UpdateBotInput,
} from "./types";

const BOT_SCOPE_SET = new Set<string>(BOT_SCOPES);
const BOT_MEGA2_SCOPE_SET = new Set<string>(BOT_MEGA2_SCOPES);
// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;
// eslint-disable-next-line no-control-regex
const DESCRIPTION_CONTROL_CHAR_REGEX = /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/;

export function isMega2BotScope(scope: string): boolean {
  return BOT_MEGA2_SCOPE_SET.has(scope);
}

export function normalizeBotSlug(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new MegaBadRequestError("Bot slug must be a string");
  }
  if (raw !== raw.trim() || !BOT_SLUG_REGEX.test(raw)) {
    throw new MegaBadRequestError(
      "Bot slug must match ^[a-z0-9][a-z0-9._-]{1,62}$ without surrounding whitespace",
    );
  }
  return raw;
}

export function normalizeBotDisplayName(raw: unknown): string {
  if (typeof raw !== "string") {
    throw new MegaBadRequestError("Bot displayName must be a string");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0 || trimmed.length > 120) {
    throw new MegaBadRequestError(
      "Bot displayName must be between 1 and 120 characters",
    );
  }
  if (CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new MegaBadRequestError(
      "Bot displayName must not contain control characters",
    );
  }
  return trimmed;
}

export function normalizeBotDescription(raw: unknown): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== "string") {
    throw new MegaBadRequestError("Bot description must be a string or null");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > 1000) {
    throw new MegaBadRequestError(
      "Bot description must not exceed 1000 characters",
    );
  }
  if (DESCRIPTION_CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new MegaBadRequestError(
      "Bot description must not contain control characters",
    );
  }
  return trimmed;
}

export function normalizeBotScopes(raw: unknown): BotScope[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    throw new MegaBadRequestError("allowedScopes must be a non-empty array");
  }
  const seen = new Set<BotScope>();
  const result: BotScope[] = [];
  for (const item of raw) {
    if (typeof item !== "string" || !BOT_SCOPE_SET.has(item)) {
      throw new MegaBadRequestError(
        `Invalid bot scope: ${String(item)}`,
      );
    }
    const scope = item as BotScope;
    if (!seen.has(scope)) {
      seen.add(scope);
      result.push(scope);
    }
  }
  return result;
}

export function normalizeCanonicalPathPrefix(raw: unknown): string {
  if (typeof raw !== "string" || raw.length === 0) {
    throw new MegaBadRequestError("Path prefix must be a non-empty string");
  }
  if (raw !== raw.trim()) {
    throw new MegaBadRequestError(
      `Path prefix must not have leading or trailing whitespace: ${raw}`,
    );
  }
  if (CONTROL_CHAR_REGEX.test(raw)) {
    throw new MegaBadRequestError(
      "Path prefix must not contain control characters",
    );
  }
  if (!raw.startsWith("/") || raw.includes("\\")) {
    throw new MegaBadRequestError(
      `Path prefix must start with '/' and contain no backslashes: ${raw}`,
    );
  }
  if (raw === "/") {
    return "/";
  }
  if (raw.endsWith("/") || raw.includes("//")) {
    throw new MegaBadRequestError(
      `Path prefix must be canonical without trailing or duplicate slashes: ${raw}`,
    );
  }
  const segments = raw.slice(1).split("/");
  for (const seg of segments) {
    if (seg.length === 0 || seg === "." || seg === "..") {
      throw new MegaBadRequestError(
        `Path prefix must not contain '.', '..', or empty segments: ${raw}`,
      );
    }
  }
  return raw;
}

export function normalizeBotPathPrefixes(raw: unknown): string[] {
  if (raw === undefined) {
    return [];
  }
  if (!Array.isArray(raw)) {
    throw new MegaBadRequestError("allowedPathPrefixes must be an array");
  }
  if (raw.length > BOT_MAX_PATH_PREFIXES) {
    throw new MegaBadRequestError(
      `allowedPathPrefixes must not exceed ${BOT_MAX_PATH_PREFIXES} entries`,
    );
  }
  const seen = new Set<string>();
  const result: string[] = [];
  for (const item of raw) {
    const normalized = normalizeCanonicalPathPrefix(item);
    if (!seen.has(normalized)) {
      seen.add(normalized);
      result.push(normalized);
    }
  }
  return result;
}

export function mapBotRow(row: MegaBot): BotRecord {
  return {
    id: row.id,
    slug: row.slug,
    displayName: row.displayName,
    description: row.description ?? null,
    status: row.status as MegaBotStatus,
    allowedScopes: [...(row.allowedScopes as BotScope[])],
    allowedPathPrefixes: [...row.allowedPathPrefixes],
    createdBy: row.createdBy,
    disabledAt: row.disabledAt ? row.disabledAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
    updatedAt: row.updatedAt.toISOString(),
  };
}

function isPgUniqueViolation(error: unknown): boolean {
  if (!error || typeof error !== "object") return false;
  const err = error as { code?: unknown; cause?: { code?: unknown } };
  return err.code === "23505" || err.cause?.code === "23505";
}

export async function createBot(
  db: Database,
  input: CreateBotInput,
  actorUserId: string,
): Promise<BotRecord> {
  if (!actorUserId || typeof actorUserId !== "string") {
    throw new MegaBadRequestError("actorUserId is required");
  }
  const slug = normalizeBotSlug(input.slug);
  const displayName = normalizeBotDisplayName(input.displayName);
  const description = normalizeBotDescription(input.description);
  const allowedScopes = normalizeBotScopes(input.allowedScopes);
  const allowedPathPrefixes = normalizeBotPathPrefixes(
    input.allowedPathPrefixes,
  );

  const id = `bot_${randomUUID().replace(/-/g, "")}`;
  const now = new Date();

  try {
    const [inserted] = await db
      .insert(megaBots)
      .values({
        id,
        slug,
        displayName,
        description,
        status: megaBotStatuses.ACTIVE,
        allowedScopes,
        allowedPathPrefixes,
        createdBy: actorUserId,
        disabledAt: null,
        createdAt: now,
        updatedAt: now,
      })
      .returning();

    if (!inserted) {
      throw new Error("Failed to insert bot record");
    }
    return mapBotRow(inserted);
  } catch (error) {
    if (isPgUniqueViolation(error)) {
      throw new BotSlugConflictError(slug);
    }
    throw error;
  }
}

export async function getBot(
  db: Database,
  botId: string,
): Promise<BotRecord> {
  const [row] = await db
    .select()
    .from(megaBots)
    .where(eq(megaBots.id, botId))
    .limit(1);

  if (!row) {
    throw new MegaNotFoundError("Bot", botId);
  }
  return mapBotRow(row);
}

export async function listBots(db: Database): Promise<BotRecord[]> {
  const rows = await db
    .select()
    .from(megaBots)
    .orderBy(desc(megaBots.createdAt), desc(megaBots.id));

  return rows.map(mapBotRow);
}

export async function updateBot(
  db: Database,
  botId: string,
  input: UpdateBotInput,
): Promise<BotRecord> {
  const patch: Partial<typeof megaBots.$inferInsert> = {
    updatedAt: new Date(),
  };

  let hasField = false;
  if (input.displayName !== undefined) {
    patch.displayName = normalizeBotDisplayName(input.displayName);
    hasField = true;
  }
  if (input.description !== undefined) {
    patch.description = normalizeBotDescription(input.description);
    hasField = true;
  }
  if (input.allowedScopes !== undefined) {
    patch.allowedScopes = normalizeBotScopes(input.allowedScopes);
    hasField = true;
  }
  if (input.allowedPathPrefixes !== undefined) {
    patch.allowedPathPrefixes = normalizeBotPathPrefixes(
      input.allowedPathPrefixes,
    );
    hasField = true;
  }

  if (!hasField) {
    throw new MegaBadRequestError("At least one updatable bot field is required");
  }

  const [updated] = await db
    .update(megaBots)
    .set(patch)
    .where(eq(megaBots.id, botId))
    .returning();

  if (!updated) {
    throw new MegaNotFoundError("Bot", botId);
  }
  return mapBotRow(updated);
}

export async function deactivateBot(
  db: Database,
  botId: string,
): Promise<DeactivateBotResult> {
  return db.transaction(async (tx) => {
    const [existing] = await tx
      .select()
      .from(megaBots)
      .where(eq(megaBots.id, botId))
      .limit(1);

    if (!existing) {
      throw new MegaNotFoundError("Bot", botId);
    }

    const now = new Date();
    const [updatedBot] = await tx
      .update(megaBots)
      .set({
        status: megaBotStatuses.DISABLED,
        disabledAt: existing.disabledAt ?? now,
        updatedAt: now,
      })
      .where(eq(megaBots.id, botId))
      .returning();

    const revokedTokens = await tx
      .update(megaBotTokens)
      .set({ revokedAt: now })
      .where(
        and(
          eq(megaBotTokens.botId, botId),
          isNull(megaBotTokens.revokedAt),
        ),
      )
      .returning({ id: megaBotTokens.id });

    const revokedGrants = await tx
      .update(megaBotGrants)
      .set({ revokedAt: now })
      .where(
        and(
          eq(megaBotGrants.botId, botId),
          isNull(megaBotGrants.revokedAt),
        ),
      )
      .returning({ id: megaBotGrants.id });

    return {
      bot: mapBotRow(updatedBot!),
      revokedTokenCount: revokedTokens.length,
      revokedGrantCount: revokedGrants.length,
    };
  });
}

export async function reactivateBot(
  db: Database,
  botId: string,
): Promise<BotRecord> {
  const now = new Date();
  const [updated] = await db
    .update(megaBots)
    .set({
      status: megaBotStatuses.ACTIVE,
      disabledAt: null,
      updatedAt: now,
    })
    .where(eq(megaBots.id, botId))
    .returning();

  if (!updated) {
    throw new MegaNotFoundError("Bot", botId);
  }
  return mapBotRow(updated);
}
