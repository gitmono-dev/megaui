// BOT-19: DB integration tests for 2-slot advisory-locked bot token lifecycle & timingSafeEqual verification.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabaseClient, megaBotTokens } from "@megaui/database";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MegaNotFoundError, MegaStableConflictError } from "../../errors";
import { seedMegaDatabase } from "../../seed";
import { USERS } from "../../testing/fixtures";
import { createBot, deactivateBot } from "./bots";
import {
  issueBotToken,
  listBotTokens,
  revokeBotToken,
  sha256Hex,
  verifyBotToken,
} from "./tokens";
import {
  BOT_ERROR_CODES,
  BOT_TOKEN_PREFIX,
  BotDisabledError,
  BotTokenLimitReachedError,
} from "./types";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] bots/tokens.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] bots/tokens.test.ts: DATABASE_URL is unset — skipping PG bot tokens suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

describe.skipIf(!adminDatabaseUrl)("bots token service: 2-slot lock, hashing, timingSafeEqual (BOT-19)", () => {
  const testDbName = `megaui_test_bot_tokens_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  let adminPool: import("pg").Pool;
  let connectionString: string;

  beforeAll(async () => {
    const { Pool } = await import("pg");
    adminPool = new Pool({ connectionString: adminDatabaseUrl });
    await adminPool.query(`CREATE DATABASE "${testDbName}"`);
    connectionString = oneShotDatabaseUrl(adminDatabaseUrl!, testDbName);
    const migratePool = new Pool({ connectionString });
    const client = createDatabaseClient({ connectionString });
    try {
      await migrate((await import("drizzle-orm/node-postgres")).drizzle(migratePool), {
        migrationsFolder,
      });
      await seedMegaDatabase(client.db);
    } finally {
      await client.close();
      await migratePool.end();
    }
  });

  afterAll(async () => {
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [testDbName],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
    await adminPool.end();
  });

  it("issues one-time mbot_ token stored only as SHA-256 hash + prefix and verifies via timingSafeEqual", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "token-hash-bot",
          displayName: "Token Hash Bot",
          allowedScopes: ["code:read"],
          allowedPathPrefixes: ["/"],
        },
        USERS.tianjing.id,
      );

      const issued = await issueBotToken(
        client.db,
        bot.id,
        { label: "primary-slot" },
        USERS.tianjing.id,
      );

      expect(issued.plaintextToken.startsWith(BOT_TOKEN_PREFIX)).toBe(true);
      expect(issued.plaintextToken.length).toBeGreaterThanOrEqual(48);
      expect(issued.token.tokenPrefix).toBe(issued.plaintextToken.slice(0, 13));
      expect(Object.keys(issued.token)).not.toContain("tokenHash");
      expect(Object.keys(issued.token)).not.toContain("plaintextToken");

      const [dbRow] = await client.db
        .select()
        .from(megaBotTokens)
        .where(eq(megaBotTokens.id, issued.token.id));
      expect(dbRow?.tokenHash).toBe(sha256Hex(issued.plaintextToken));
      expect(dbRow?.tokenHash).not.toBe(issued.plaintextToken);
      expect(dbRow?.tokenPrefix).not.toBe(issued.plaintextToken);

      const verified = await verifyBotToken(client.db, issued.plaintextToken);
      expect(verified).not.toBeNull();
      expect(verified?.bot.id).toBe(bot.id);
      expect(verified?.token.id).toBe(issued.token.id);
      expect(verified?.token.lastUsedAt).not.toBeNull();

      // Wrong token, wrong prefix, or missing token returns null
      expect(await verifyBotToken(client.db, `${issued.plaintextToken}x`)).toBeNull();
      expect(await verifyBotToken(client.db, "bad_prefix_1234567890123456")).toBeNull();
      expect(await verifyBotToken(client.db, "")).toBeNull();

      // listBotTokens exposes zero hash/plaintext
      const listed = await listBotTokens(client.db, bot.id);
      expect(listed).toHaveLength(1);
      expect(listed[0]?.id).toBe(issued.token.id);
      expect(Object.keys(listed[0]!)).not.toContain("tokenHash");
      expect(JSON.stringify(listed)).not.toContain(issued.plaintextToken);
      expect(JSON.stringify(listed)).not.toContain(dbRow!.tokenHash);
    } finally {
      await client.close();
    }
  });

  it("enforces 2-slot active token limit atomically under concurrent pg_advisory_xact_lock contention", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "concurrent-token-bot",
          displayName: "Concurrent Token Bot",
          allowedScopes: ["code:read"],
          allowedPathPrefixes: ["/"],
        },
        USERS.tianjing.id,
      );

      // Fire 6 simultaneous issuance requests across separate connections/queries
      const results = await Promise.allSettled(
        Array.from({ length: 6 }, (_, i) =>
          issueBotToken(client.db, bot.id, { label: `slot-${i}` }, USERS.tianjing.id),
        ),
      );

      const fulfilled = results.filter((r) => r.status === "fulfilled");
      const rejected = results.filter((r) => r.status === "rejected");

      expect(fulfilled).toHaveLength(2);
      expect(rejected).toHaveLength(4);
      for (const rej of rejected) {
        expect(rej.status === "rejected" && rej.reason).toBeInstanceOf(
          BotTokenLimitReachedError,
        );
        expect(rej.status === "rejected" && rej.reason).toBeInstanceOf(
          MegaStableConflictError,
        );
        expect(
          rej.status === "rejected" && (rej.reason as BotTokenLimitReachedError).code,
        ).toBe(BOT_ERROR_CODES.TOKEN_LIMIT_REACHED);
      }

      // Revoking one frees a slot for rotation
      const firstIssued = (fulfilled[0] as PromiseFulfilledResult<Awaited<ReturnType<typeof issueBotToken>>>).value;
      const revoked = await revokeBotToken(client.db, bot.id, firstIssued.token.id);
      expect(revoked.revokedAt).not.toBeNull();
      expect(await verifyBotToken(client.db, firstIssued.plaintextToken)).toBeNull();

      const third = await issueBotToken(
        client.db,
        bot.id,
        { label: "rotated-slot" },
        USERS.tianjing.id,
      );
      expect(third.token.id).toMatch(/^btok_/);
    } finally {
      await client.close();
    }
  });

  it("rejects issuance on disabled bot with 409 BOT_DISABLED and invalidates tokens after deactivation", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "disabled-token-bot",
          displayName: "Disabled Token Bot",
          allowedScopes: ["docs:write"],
          allowedPathPrefixes: [],
        },
        USERS.tianjing.id,
      );

      const issued = await issueBotToken(client.db, bot.id, {}, USERS.tianjing.id);
      expect(await verifyBotToken(client.db, issued.plaintextToken)).not.toBeNull();

      await deactivateBot(client.db, bot.id);

      expect(await verifyBotToken(client.db, issued.plaintextToken)).toBeNull();

      let caught: unknown;
      try {
        await issueBotToken(client.db, bot.id, {}, USERS.tianjing.id);
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(BotDisabledError);
      expect((caught as BotDisabledError).code).toBe(BOT_ERROR_CODES.DISABLED);

      await expect(
        revokeBotToken(client.db, bot.id, "btok_missing"),
      ).rejects.toThrow(MegaNotFoundError);
    } finally {
      await client.close();
    }
  });
});
