// BOT-03: DB integration tests for issueBotGrant TTL, scope subset, path boundaries, and pure Docs/Channels empty paths.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createDatabaseClient, megaBotGrants } from "@megaui/database";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MegaBadRequestError,
  MegaForbiddenError,
  MegaNotFoundError,
} from "../../errors";
import { seedMegaDatabase } from "../../seed";
import { USERS } from "../../testing/fixtures";
import {
  createBot,
  deactivateBot,
  updateBot,
} from "./bots";
import {
  assertGrantAllowsMega2Path,
  hasGrantResourceAccess,
  issueBotGrant,
  listUserBotGrants,
  registerGrantResource,
  revokeBotGrant,
  verifyBotGrant,
} from "./grants";
import { sha256Hex } from "./tokens";
import {
  BOT_ERROR_CODES,
  BOT_GRANT_DEFAULT_TTL_SECONDS,
  BOT_GRANT_MAX_TTL_SECONDS,
  BOT_GRANT_PREFIX,
  BotDisabledError,
  BotPathDeniedError,
  BotScopeDeniedError,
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
      const deltaMs = new Date(defaulted.grant.expiresAt).getTime() - before;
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
      expect(validCode.grant.pathPrefixes).toEqual(["/app/sub"]);

      // Pure Docs/Channels allows empty pathPrefixes: []
      const pureDocs = await issueBotGrant(
        client.db,
        { botId: bot.id, scopes: ["docs:write", "channels:write"], pathPrefixes: [] },
        USERS.tianjing.id,
      );
      expect(pureDocs.grant.pathPrefixes).toEqual([]);
      expect(pureDocs.grant.scopes).toEqual(["docs:write", "channels:write"]);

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

  it("persists one-time mgrant_ SHA-256 hash only, isolates listUserBotGrants per user, and enforces owner-only revocation (BOT-33)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "grant-persist-bot-33",
          displayName: "Grant Persist Bot",
          allowedScopes: ["code:read", "docs:write"],
          allowedPathPrefixes: ["/"],
        },
        USERS.tianjing.id,
      );

      const first = await issueBotGrant(
        client.db,
        {
          botId: bot.id,
          label: "tianjing-grant-1",
          scopes: ["docs:write"],
          pathPrefixes: [],
        },
        USERS.tianjing.id,
      );
      await new Promise((r) => setTimeout(r, 15));
      const second = await issueBotGrant(
        client.db,
        {
          botId: bot.id,
          label: "tianjing-grant-2",
          scopes: ["code:read"],
          pathPrefixes: ["/"],
        },
        USERS.tianjing.id,
      );
      const otherUserGrant = await issueBotGrant(
        client.db,
        {
          botId: bot.id,
          label: "wei-grant",
          scopes: ["docs:write"],
          pathPrefixes: [],
        },
        USERS.eleanor.id,
      );

      expect(first.plaintextGrant.startsWith(BOT_GRANT_PREFIX)).toBe(true);
      expect(first.plaintextGrant.length).toBeGreaterThanOrEqual(50);
      expect(first.grant.grantPrefix).toBe(first.plaintextGrant.slice(0, 15));

      const [dbRow] = await client.db
        .select()
        .from(megaBotGrants)
        .where(eq(megaBotGrants.id, first.grant.id));
      expect(dbRow?.grantHash).toBe(sha256Hex(first.plaintextGrant));
      expect(dbRow?.grantHash).not.toBe(first.plaintextGrant);

      const tianjingList = await listUserBotGrants(client.db, USERS.tianjing.id);
      expect(tianjingList.every((g) => g.userId === USERS.tianjing.id)).toBe(true);
      expect(tianjingList.some((g) => g.id === otherUserGrant.grant.id)).toBe(false);
      const idx2 = tianjingList.findIndex((g) => g.id === second.grant.id);
      const idx1 = tianjingList.findIndex((g) => g.id === first.grant.id);
      expect(idx2).toBeGreaterThanOrEqual(0);
      expect(idx1).toBeGreaterThan(idx2);
      expect(JSON.stringify(tianjingList)).not.toContain(first.plaintextGrant);
      expect(JSON.stringify(tianjingList)).not.toContain(dbRow!.grantHash);
      expect(Object.keys(tianjingList[0]!)).not.toContain("grantHash");

      // Non-owner cannot revoke -> 403 MegaForbiddenError
      await expect(
        revokeBotGrant(client.db, first.grant.id, USERS.eleanor.id),
      ).rejects.toThrow(MegaForbiddenError);

      // Missing grant -> 404 MegaNotFoundError
      await expect(
        revokeBotGrant(client.db, "bgrant_missing_33", USERS.tianjing.id),
      ).rejects.toThrow(MegaNotFoundError);

      // Owner can revoke immediately
      const revoked = await revokeBotGrant(client.db, first.grant.id, USERS.tianjing.id);
      expect(revoked.revokedAt).not.toBeNull();
    } finally {
      await client.close();
    }
  });

  it("evaluates runtime grant ∩ bot intersection, empty path split, and transactional resource registration (BOT-26)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "grant-runtime-bot-26",
          displayName: "Grant Runtime Bot",
          allowedScopes: ["code:read", "docs:write", "channels:write"],
          allowedPathPrefixes: ["/app", "/shared"],
        },
        USERS.tianjing.id,
      );

      // 1. Mixed grant with initial resourceIds
      const mixed = await issueBotGrant(
        client.db,
        {
          botId: bot.id,
          scopes: ["code:read", "docs:write"],
          pathPrefixes: ["/app"],
          resourceIds: ["doc_existing_1"],
        },
        USERS.tianjing.id,
      );

      // Pure docs/channels grant with empty pathPrefixes
      const pureDocs = await issueBotGrant(
        client.db,
        {
          botId: bot.id,
          scopes: ["docs:write", "channels:write"],
          pathPrefixes: [],
        },
        USERS.tianjing.id,
      );

      // Invalid / wrong bot / expired / revoked return null
      expect(await verifyBotGrant(client.db, `${mixed.plaintextGrant}x`)).toBeNull();
      expect(await verifyBotGrant(client.db, mixed.plaintextGrant, "bot_other")).toBeNull();
      expect(
        await verifyBotGrant(
          client.db,
          mixed.plaintextGrant,
          bot.id,
          new Date(new Date(mixed.grant.expiresAt).getTime() + 1000),
        ),
      ).toBeNull();

      // Pure docs grant passes verifyBotGrant with empty effectivePathPrefixes
      const verifiedPure = await verifyBotGrant(client.db, pureDocs.plaintextGrant, bot.id);
      expect(verifiedPure?.effectiveScopes).toEqual(["docs:write", "channels:write"]);
      expect(verifiedPure?.effectivePathPrefixes).toEqual([]);
      expect(() => assertGrantAllowsMega2Path(verifiedPure!.effectivePathPrefixes)).toThrow(
        BotPathDeniedError,
      );

      // Tighten bot path prefixes to ["/app2"] (component boundary: /app ∩ /app2 = [])
      await updateBot(client.db, bot.id, {
        allowedPathPrefixes: ["/app2"],
      });

      // Mixed grant STILL passes verifyBotGrant (keeps docs:write), but Mega2 path helper rejects with BOT_PATH_DENIED
      const verifiedTightened = await verifyBotGrant(client.db, mixed.plaintextGrant, bot.id);
      expect(verifiedTightened).not.toBeNull();
      expect(verifiedTightened?.effectiveScopes).toEqual(["code:read", "docs:write"]);
      expect(verifiedTightened?.effectivePathPrefixes).toEqual([]);
      let pathErr: unknown;
      try {
        assertGrantAllowsMega2Path(verifiedTightened!.effectivePathPrefixes, "/app/file.ts");
      } catch (err) {
        pathErr = err;
      }
      expect(pathErr).toBeInstanceOf(BotPathDeniedError);
      expect((pathErr as BotPathDeniedError).code).toBe(BOT_ERROR_CODES.PATH_DENIED);

      // Tighten bot path prefixes to ["/app/sub"] -> intersection of /app and /app/sub is ["/app/sub"]
      await updateBot(client.db, bot.id, {
        allowedPathPrefixes: ["/app/sub"],
      });
      const verifiedSub = await verifyBotGrant(client.db, mixed.plaintextGrant, bot.id);
      expect(verifiedSub?.effectivePathPrefixes).toEqual(["/app/sub"]);
      expect(assertGrantAllowsMega2Path(verifiedSub!.effectivePathPrefixes, "/app/sub/a.ts")).toEqual([
        "/app/sub",
      ]);
      expect(() =>
        assertGrantAllowsMega2Path(verifiedSub!.effectivePathPrefixes, "/app/sub2/a.ts"),
      ).toThrow(BotPathDeniedError);

      // Tighten bot scopes so mixed grant scope intersection becomes empty -> throws BOT_SCOPE_DENIED
      await updateBot(client.db, bot.id, {
        allowedScopes: ["channels:write"],
      });
      let scopeErr: unknown;
      try {
        await verifyBotGrant(client.db, mixed.plaintextGrant, bot.id);
      } catch (err) {
        scopeErr = err;
      }
      expect(scopeErr).toBeInstanceOf(BotScopeDeniedError);
      expect((scopeErr as BotScopeDeniedError).code).toBe(BOT_ERROR_CODES.SCOPE_DENIED);

      // Restore bot scopes for resource access & transactional rollback tests
      await updateBot(client.db, bot.id, {
        allowedScopes: ["code:read", "docs:write", "channels:write"],
      });

      // hasGrantResourceAccess hits initial resourceIds
      expect(
        await hasGrantResourceAccess(client.db, mixed.grant.id, "doc", "doc_existing_1"),
      ).toBe(true);
      expect(
        await hasGrantResourceAccess(client.db, mixed.grant.id, "doc", "doc_unowned"),
      ).toBe(false);

      // registerGrantResource rolls back when outer transaction fails
      await expect(
        client.db.transaction(async (tx) => {
          await registerGrantResource(tx, {
            grantId: mixed.grant.id,
            resourceType: "doc",
            resourceId: "doc_rolled_back",
          });
          throw new Error("boom rollback");
        }),
      ).rejects.toThrow("boom rollback");
      expect(
        await hasGrantResourceAccess(client.db, mixed.grant.id, "doc", "doc_rolled_back"),
      ).toBe(false);

      // registerGrantResource commits atomically with outer transaction
      await client.db.transaction(async (tx) => {
        await registerGrantResource(tx, {
          grantId: mixed.grant.id,
          resourceType: "doc",
          resourceId: "doc_created_by_bot",
        });
      });
      expect(
        await hasGrantResourceAccess(client.db, mixed.grant.id, "doc", "doc_created_by_bot"),
      ).toBe(true);
      expect(
        await hasGrantResourceAccess(client.db, mixed.grant.id, "channel", "doc_created_by_bot"),
      ).toBe(false);

      // Revoked grant & disabled bot return null
      await revokeBotGrant(client.db, pureDocs.grant.id, USERS.tianjing.id);
      expect(await verifyBotGrant(client.db, pureDocs.plaintextGrant, bot.id)).toBeNull();
      await deactivateBot(client.db, bot.id);
      expect(await verifyBotGrant(client.db, mixed.plaintextGrant, bot.id)).toBeNull();
    } finally {
      await client.close();
    }
  });
});
