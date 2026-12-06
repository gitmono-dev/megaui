// megaui-only (BOT-19): 2-slot concurrency-safe bot token issuance, SHA-256 storage, and timingSafeEqual verification.
import { createHash, randomBytes, randomUUID, timingSafeEqual } from "node:crypto";
import {
  megaBots,
  megaBotStatuses,
  megaBotTokens,
  type Database,
  type MegaBotToken,
} from "@megaui/database";
import { and, desc, eq, isNull, sql } from "drizzle-orm";
import { MegaBadRequestError, MegaNotFoundError } from "../../errors";
import { mapBotRow } from "./bots";
import {
  BOT_MAX_ACTIVE_TOKENS,
  BOT_TOKEN_PREFIX,
  BotDisabledError,
  BotTokenLimitReachedError,
  type BotTokenRecord,
  type IssueBotTokenInput,
  type IssuedBotToken,
  type VerifiedBotToken,
} from "./types";

/** Advisory lock namespace ("bott") for per-bot 2-slot token serialization. */
const BOT_TOKEN_ISSUE_LOCK_NS = 0x626f7474;
// eslint-disable-next-line no-control-regex
const LABEL_CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;

export function sha256Hex(value: string): string {
  return createHash("sha256").update(value, "utf8").digest("hex");
}

export function timingSafeHexEqual(a: string, b: string): boolean {
  const bufA = Buffer.from(a, "utf8");
  const bufB = Buffer.from(b, "utf8");
  if (bufA.length !== bufB.length) {
    return false;
  }
  return timingSafeEqual(bufA, bufB);
}

function normalizeTokenLabel(raw: unknown): string | null {
  if (raw === undefined || raw === null) {
    return null;
  }
  if (typeof raw !== "string") {
    throw new MegaBadRequestError("Token label must be a string or null");
  }
  const trimmed = raw.trim();
  if (trimmed.length === 0) {
    return null;
  }
  if (trimmed.length > 120 || LABEL_CONTROL_CHAR_REGEX.test(trimmed)) {
    throw new MegaBadRequestError(
      "Token label must be <= 120 chars without control characters",
    );
  }
  return trimmed;
}

export function mapBotTokenRow(row: MegaBotToken): BotTokenRecord {
  return {
    id: row.id,
    botId: row.botId,
    label: row.label ?? null,
    tokenPrefix: row.tokenPrefix,
    createdBy: row.createdBy,
    lastUsedAt: row.lastUsedAt ? row.lastUsedAt.toISOString() : null,
    revokedAt: row.revokedAt ? row.revokedAt.toISOString() : null,
    createdAt: row.createdAt.toISOString(),
  };
}

export async function issueBotToken(
  db: Database,
  botId: string,
  input: IssueBotTokenInput,
  actorUserId: string,
): Promise<IssuedBotToken> {
  if (!actorUserId || typeof actorUserId !== "string") {
    throw new MegaBadRequestError("actorUserId is required");
  }
  const label = normalizeTokenLabel(input?.label);

  return db.transaction(async (tx) => {
    await tx.execute(
      sql`SELECT pg_advisory_xact_lock(${BOT_TOKEN_ISSUE_LOCK_NS}, hashtext(${botId}))`,
    );

    const [bot] = await tx
      .select()
      .from(megaBots)
      .where(eq(megaBots.id, botId))
      .limit(1);

    if (!bot) {
      throw new MegaNotFoundError("Bot", botId);
    }
    if (bot.status !== megaBotStatuses.ACTIVE) {
      throw new BotDisabledError(botId);
    }

    const activeTokens = await tx
      .select({ id: megaBotTokens.id })
      .from(megaBotTokens)
      .where(
        and(
          eq(megaBotTokens.botId, botId),
          isNull(megaBotTokens.revokedAt),
        ),
      );

    if (activeTokens.length >= BOT_MAX_ACTIVE_TOKENS) {
      throw new BotTokenLimitReachedError(botId);
    }

    const rawSecret = randomBytes(32).toString("base64url");
    const plaintextToken = `${BOT_TOKEN_PREFIX}${rawSecret}`;
    const tokenHash = sha256Hex(plaintextToken);
    const tokenPrefix = `${BOT_TOKEN_PREFIX}${rawSecret.slice(0, 8)}`;
    const id = `btok_${randomUUID().replace(/-/g, "")}`;
    const now = new Date();

    const [inserted] = await tx
      .insert(megaBotTokens)
      .values({
        id,
        botId,
        label,
        tokenPrefix,
        tokenHash,
        createdBy: actorUserId,
        lastUsedAt: null,
        revokedAt: null,
        createdAt: now,
      })
      .returning();

    if (!inserted) {
      throw new Error("Failed to insert bot token");
    }

    return {
      token: mapBotTokenRow(inserted),
      plaintextToken,
    };
  });
}

export async function revokeBotToken(
  db: Database,
  botId: string,
  tokenId: string,
): Promise<BotTokenRecord> {
  const [existing] = await db
    .select()
    .from(megaBotTokens)
    .where(and(eq(megaBotTokens.id, tokenId), eq(megaBotTokens.botId, botId)))
    .limit(1);

  if (!existing) {
    throw new MegaNotFoundError("BotToken", tokenId);
  }
  if (existing.revokedAt) {
    return mapBotTokenRow(existing);
  }

  const now = new Date();
  const [updated] = await db
    .update(megaBotTokens)
    .set({ revokedAt: now })
    .where(and(eq(megaBotTokens.id, tokenId), eq(megaBotTokens.botId, botId)))
    .returning();

  return mapBotTokenRow(updated!);
}

export async function listBotTokens(
  db: Database,
  botId: string,
): Promise<BotTokenRecord[]> {
  const [bot] = await db
    .select({ id: megaBots.id })
    .from(megaBots)
    .where(eq(megaBots.id, botId))
    .limit(1);

  if (!bot) {
    throw new MegaNotFoundError("Bot", botId);
  }

  const rows = await db
    .select()
    .from(megaBotTokens)
    .where(eq(megaBotTokens.botId, botId))
    .orderBy(desc(megaBotTokens.createdAt), desc(megaBotTokens.id));

  return rows.map(mapBotTokenRow);
}

export async function verifyBotToken(
  db: Database,
  plaintextToken: string,
): Promise<VerifiedBotToken | null> {
  if (
    typeof plaintextToken !== "string" ||
    !plaintextToken.startsWith(BOT_TOKEN_PREFIX) ||
    plaintextToken.length < BOT_TOKEN_PREFIX.length + 16
  ) {
    return null;
  }

  const computedHash = sha256Hex(plaintextToken);
  const [row] = await db
    .select({
      token: megaBotTokens,
      bot: megaBots,
    })
    .from(megaBotTokens)
    .innerJoin(megaBots, eq(megaBotTokens.botId, megaBots.id))
    .where(eq(megaBotTokens.tokenHash, computedHash))
    .limit(1);

  if (!row) {
    return null;
  }
  if (!timingSafeHexEqual(computedHash, row.token.tokenHash)) {
    return null;
  }
  if (row.token.revokedAt !== null) {
    return null;
  }
  if (row.bot.status !== megaBotStatuses.ACTIVE) {
    return null;
  }

  const now = new Date();
  await db
    .update(megaBotTokens)
    .set({ lastUsedAt: now })
    .where(eq(megaBotTokens.id, row.token.id));

  return {
    token: mapBotTokenRow({ ...row.token, lastUsedAt: now }),
    bot: mapBotRow(row.bot),
  };
}
