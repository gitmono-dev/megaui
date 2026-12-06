// BOT-03: DB integration tests for issueBotGrant TTL, scope subset, path boundaries, and pure Docs/Channels empty paths.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabaseClient } from "@megaui/database";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { MegaBadRequestError } from "../../errors";
import { seedMegaDatabase } from "../../seed";
import { USERS } from "../../testing/fixtures";
import { createBot, deactivateBot } from "./bots";
import { issueBotGrant } from "./grants";
import {
  BOT_ERROR_CODES,
  BOT_GRANT_DEFAULT_TTL_SECONDS,
  BOT_GRANT_MAX_TTL_SECONDS,
  BotDisabledError,
} from "./types";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] bots/grants.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] bots/grants.test.ts: DATABASE_URL is unset — skipping PG bot grants suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

describe.skipIf(!adminDatabaseUrl)("bots grant service: TTL & subset validation (BOT-03)", () => {
  const testDbName = `megaui_test_bot_grants_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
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

  it("defaults ttlSeconds to 1800s (30m) and rejects <= 0 or > 86400s (24h)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "grant-ttl-bot",
          displayName: "Grant TTL Bot",
          allowedScopes: ["code:read", "docs:write"],
          allowedPathPrefixes: ["/apps"],
        },
        USERS.tianjing.id,
      );

      const before = Date.now();
      const defaulted = await issueBotGrant(
        client.db,
        {
          botId: bot.id,
          scopes: ["code:read"],
          pathPrefixes: ["/apps/web"],
        },
        USERS.tianjing.id,
      );
      expect(defaulted.ttlSeconds).toBe(BOT_GRANT_DEFAULT_TTL_SECONDS);
      const deltaMs = defaulted.expiresAt.getTime() - before;
      expect(deltaMs).toBeGreaterThanOrEqual(1799_000);
      expect(deltaMs).toBeLessThanOrEqual(1810_000);

      // Exact upper bound 86400 is valid
      const maxValid = await issueBotGrant(
        client.db,
        {
          botId: bot.id,
          scopes: ["docs:write"],
          pathPrefixes: [],
          ttlSeconds: BOT_GRANT_MAX_TTL_SECONDS,
        },
        USERS.tianjing.id,
      );
      expect(maxValid.ttlSeconds).toBe(86400);

      for (const badTtl of [0, -1, -60, 86401, 100000, 1.5, Number.NaN]) {
        await expect(
          issueBotGrant(
            client.db,
            {
              botId: bot.id,
              scopes: ["docs:write"],
              ttlSeconds: badTtl,
            },
            USERS.tianjing.id,
          ),
        ).rejects.toThrow(MegaBadRequestError);
      }
    } finally {
      await client.close();
    }
  });

  it("validates non-empty scope subset, disabled bot 409, path component boundaries, and pure Docs/Channels empty paths", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "grant-subset-bot",
          displayName: "Grant Subset Bot",
          allowedScopes: ["code:read", "docs:write", "channels:write"],
          allowedPathPrefixes: ["/app"],
        },
        USERS.tianjing.id,
      );

      // Empty scopes or out-of-subset scope -> 400
      await expect(
        issueBotGrant(
          client.db,
          { botId: bot.id, scopes: [], pathPrefixes: ["/app"] },
          USERS.tianjing.id,
        ),
      ).rejects.toThrow(MegaBadRequestError);

      await expect(
        issueBotGrant(
          client.db,
          { botId: bot.id, scopes: ["cl:collab_write"], pathPrefixes: ["/app"] },
          USERS.tianjing.id,
        ),
      ).rejects.toThrow(MegaBadRequestError);

      // Mega2 scope requires non-empty pathPrefixes within component boundary (/app does NOT match /app2)
      await expect(
        issueBotGrant(
          client.db,
          { botId: bot.id, scopes: ["code:read"], pathPrefixes: [] },
          USERS.tianjing.id,
        ),
      ).rejects.toThrow(MegaBadRequestError);

      await expect(
        issueBotGrant(
          client.db,
          { botId: bot.id, scopes: ["code:read"], pathPrefixes: ["/app2"] },
          USERS.tianjing.id,
        ),
      ).rejects.toThrow(MegaBadRequestError);

      // Valid sub-path inside /app succeeds
      const validCode = await issueBotGrant(
        client.db,
        { botId: bot.id, scopes: ["code:read"], pathPrefixes: ["/app/sub"] },
        USERS.tianjing.id,
      );
      expect(validCode.pathPrefixes).toEqual(["/app/sub"]);

      // Pure Docs/Channels allows empty pathPrefixes: []
      const pureDocs = await issueBotGrant(
        client.db,
        { botId: bot.id, scopes: ["docs:write", "channels:write"], pathPrefixes: [] },
        USERS.tianjing.id,
      );
      expect(pureDocs.pathPrefixes).toEqual([]);
      expect(pureDocs.scopes).toEqual(["docs:write", "channels:write"]);

      // Disabled bot -> 409 BOT_DISABLED
      await deactivateBot(client.db, bot.id);
      let caught: unknown;
      try {
        await issueBotGrant(
          client.db,
          { botId: bot.id, scopes: ["docs:write"], pathPrefixes: [] },
          USERS.tianjing.id,
        );
      } catch (err) {
        caught = err;
      }
      expect(caught).toBeInstanceOf(BotDisabledError);
      expect((caught as BotDisabledError).code).toBe(BOT_ERROR_CODES.DISABLED);
    } finally {
      await client.close();
    }
  });
});
