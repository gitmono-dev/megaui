// BOT-02: DB integration tests for createBot, getBot, listBots, and input normalization.
import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createDatabaseClient,
  megaBotGrants,
  megaBotTokens,
} from "@megaui/database";
import { eq } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MegaBadRequestError,
  MegaNotFoundError,
  MegaStableConflictError,
} from "../../errors";
import { seedMegaDatabase } from "../../seed";
import { USERS } from "../../testing/fixtures";
import {
  createBot,
  deactivateBot,
  getBot,
  listBots,
  reactivateBot,
  updateBot,
} from "./bots";
import { BOT_ERROR_CODES, BOT_SCOPES, BotSlugConflictError } from "./types";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] bots/bots.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] bots/bots.test.ts: DATABASE_URL is unset — skipping PG bots suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

describe.skipIf(!adminDatabaseUrl)("bots service: createBot / getBot / listBots (BOT-02)", () => {
  const testDbName = `megaui_test_bots_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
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

  it("creates an active bot with normalized deduplicated scopes and path prefixes", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const created = await createBot(
        client.db,
        {
          slug: "orion.reviewer-1",
          displayName: "  Orion Reviewer  ",
          description: "  Reviews code changes  ",
          allowedScopes: ["code:read", "cl:read", "code:read", "cl:collab_write"],
          allowedPathPrefixes: ["/apps/web", "/packages/core", "/apps/web"],
        },
        USERS.tianjing.id,
      );

      expect(created.id).toMatch(/^bot_/);
      expect(created.slug).toBe("orion.reviewer-1");
      expect(created.displayName).toBe("Orion Reviewer");
      expect(created.description).toBe("Reviews code changes");
      expect(created.status).toBe("active");
      expect(created.allowedScopes).toEqual(["code:read", "cl:read", "cl:collab_write"]);
      expect(created.allowedPathPrefixes).toEqual(["/apps/web", "/packages/core"]);
      expect(created.createdBy).toBe(USERS.tianjing.id);
      expect(created.disabledAt).toBeNull();

      const fetched = await getBot(client.db, created.id);
      expect(fetched).toEqual(created);
    } finally {
      await client.close();
    }
  });

  it("rejects duplicate slug with 409 BOT_SLUG_CONFLICT", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      await createBot(
        client.db,
        {
          slug: "dup-bot-slug",
          displayName: "First Bot",
          allowedScopes: ["code:read"],
          allowedPathPrefixes: ["/"],
        },
        USERS.tianjing.id,
      );

      let caught: unknown;
      try {
        await createBot(
          client.db,
          {
            slug: "dup-bot-slug",
            displayName: "Second Bot",
            allowedScopes: ["code:read"],
            allowedPathPrefixes: ["/"],
          },
          USERS.tianjing.id,
        );
      } catch (err) {
        caught = err;
      }

      expect(caught).toBeInstanceOf(BotSlugConflictError);
      expect(caught).toBeInstanceOf(MegaStableConflictError);
      expect((caught as BotSlugConflictError).code).toBe(BOT_ERROR_CODES.SLUG_CONFLICT);
    } finally {
      await client.close();
    }
  });

  it("rejects scopes outside the 6-scope allowlist or empty scopes with 400", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      await expect(
        createBot(
          client.db,
          {
            slug: "bad-scope-empty",
            displayName: "Bad Scope",
            allowedScopes: [],
          },
          USERS.tianjing.id,
        ),
      ).rejects.toThrow(MegaBadRequestError);

      await expect(
        createBot(
          client.db,
          {
            slug: "bad-scope-unknown",
            displayName: "Bad Scope",
            allowedScopes: ["code:write"],
          },
          USERS.tianjing.id,
        ),
      ).rejects.toThrow(MegaBadRequestError);

      // Verify all 6 official scopes are accepted together.
      const fullBot = await createBot(
        client.db,
        {
          slug: "all-six-scopes",
          displayName: "All Six Scopes",
          allowedScopes: [...BOT_SCOPES],
          allowedPathPrefixes: ["/"],
        },
        USERS.tianjing.id,
      );
      expect(fullBot.allowedScopes).toEqual([...BOT_SCOPES]);
    } finally {
      await client.close();
    }
  });

  it("rejects invalid slugs and non-canonical path prefixes with 400", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      for (const badSlug of ["", "A", "UpperCase", "-starts-dash", "has space", "a".repeat(64)]) {
        await expect(
          createBot(
            client.db,
            {
              slug: badSlug,
              displayName: "Bad Slug",
              allowedScopes: ["docs:write"],
            },
            USERS.tianjing.id,
          ),
        ).rejects.toThrow(MegaBadRequestError);
      }

      const invalidPrefixes = [
        "apps/web",
        "/apps/../secret",
        "/apps/./web",
        "/apps//web",
        "/apps/web/",
        "/apps\\web",
        "/apps/\u0000web",
        " /apps/web",
      ];
      for (const badPrefix of invalidPrefixes) {
        await expect(
          createBot(
            client.db,
            {
              slug: `bad-prefix-${randomUUID().slice(0, 6)}`,
              displayName: "Bad Prefix",
              allowedScopes: ["code:read"],
              allowedPathPrefixes: [badPrefix],
            },
            USERS.tianjing.id,
          ),
        ).rejects.toThrow(MegaBadRequestError);
      }

      // Exceeds DEP-SPB-06 64-entry limit
      const tooMany = Array.from({ length: 65 }, (_, idx) => `/dir${idx}`);
      await expect(
        createBot(
          client.db,
          {
            slug: "too-many-prefixes",
            displayName: "Too Many Prefixes",
            allowedScopes: ["code:read"],
            allowedPathPrefixes: tooMany,
          },
          USERS.tianjing.id,
        ),
      ).rejects.toThrow(MegaBadRequestError);
    } finally {
      await client.close();
    }
  });

  it("allows empty allowedPathPrefixes for pure Docs/Channels bots", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const docsBot = await createBot(
        client.db,
        {
          slug: "docs-channels-bot",
          displayName: "Docs & Channels Bot",
          allowedScopes: ["docs:write", "channels:write"],
          allowedPathPrefixes: [],
        },
        USERS.tianjing.id,
      );
      expect(docsBot.allowedPathPrefixes).toEqual([]);
      expect(docsBot.allowedScopes).toEqual(["docs:write", "channels:write"]);
    } finally {
      await client.close();
    }
  });

  it("throws MegaNotFoundError for unknown botId in getBot", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      await expect(getBot(client.db, "bot_nonexistent")).rejects.toThrow(
        MegaNotFoundError,
      );
    } finally {
      await client.close();
    }
  });

  it("lists bots in reverse chronological order without secret fields", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const first = await createBot(
        client.db,
        {
          slug: "list-order-first",
          displayName: "List First",
          allowedScopes: ["docs:write"],
          allowedPathPrefixes: [],
        },
        USERS.tianjing.id,
      );
      await new Promise((r) => setTimeout(r, 15));
      const second = await createBot(
        client.db,
        {
          slug: "list-order-second",
          displayName: "List Second",
          allowedScopes: ["channels:write"],
          allowedPathPrefixes: [],
        },
        USERS.tianjing.id,
      );

      const all = await listBots(client.db);
      const idxSecond = all.findIndex((b) => b.id === second.id);
      const idxFirst = all.findIndex((b) => b.id === first.id);
      expect(idxSecond).toBeGreaterThanOrEqual(0);
      expect(idxFirst).toBeGreaterThan(idxSecond);

      for (const item of all) {
        expect(Object.keys(item)).not.toContain("tokenHash");
        expect(Object.keys(item)).not.toContain("grantHash");
        expect(Object.keys(item)).not.toContain("secret");
      }
    } finally {
      await client.close();
    }
  });

  it("updates scopes/prefixes while leaving existing grant rows intact (BOT-32)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "tighten-bot-32",
          displayName: "Tighten Bot",
          allowedScopes: ["code:read", "cl:read", "docs:write"],
          allowedPathPrefixes: ["/apps/web", "/packages/core"],
        },
        USERS.tianjing.id,
      );

      await client.db.insert(megaBotGrants).values({
        id: "bgrant_keep_unchanged",
        botId: bot.id,
        userId: USERS.tianjing.id,
        label: "Existing Grant",
        grantPrefix: "mgrant_keep1234",
        grantHash: "a".repeat(64),
        scopes: ["code:read", "cl:read", "docs:write"],
        pathPrefixes: ["/apps/web"],
        resourceIds: [],
        expiresAt: new Date(Date.now() + 1800_000),
      });

      await expect(
        updateBot(client.db, bot.id, { allowedScopes: ["bad:scope"] }),
      ).rejects.toThrow(MegaBadRequestError);

      await expect(
        updateBot(client.db, bot.id, { allowedPathPrefixes: ["/apps/../bad"] }),
      ).rejects.toThrow(MegaBadRequestError);

      const updated = await updateBot(client.db, bot.id, {
        displayName: "Tightened Bot",
        allowedScopes: ["docs:write"],
        allowedPathPrefixes: [],
      });
      expect(updated.displayName).toBe("Tightened Bot");
      expect(updated.allowedScopes).toEqual(["docs:write"]);
      expect(updated.allowedPathPrefixes).toEqual([]);

      // Existing grant row remains untouched; runtime intersection handles tightening.
      const [grantRow] = await client.db
        .select()
        .from(megaBotGrants)
        .where(eq(megaBotGrants.id, "bgrant_keep_unchanged"));
      expect(grantRow?.scopes).toEqual(["code:read", "cl:read", "docs:write"]);
      expect(grantRow?.pathPrefixes).toEqual(["/apps/web"]);
      expect(grantRow?.revokedAt).toBeNull();
    } finally {
      await client.close();
    }
  });

  it("deactivates bot and cascades revocation to active tokens & grants in one txn, and reactivateBot does not resurrect them (BOT-32)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const bot = await createBot(
        client.db,
        {
          slug: "cascade-bot-32",
          displayName: "Cascade Bot",
          allowedScopes: ["code:read", "docs:write"],
          allowedPathPrefixes: ["/"],
        },
        USERS.tianjing.id,
      );

      const oldRevokedAt = new Date("2026-01-01T00:00:00.000Z");
      await client.db.insert(megaBotTokens).values([
        {
          id: "btok_active_1",
          botId: bot.id,
          label: "active-1",
          tokenPrefix: "mbot_act1",
          tokenHash: "1".repeat(64),
          createdBy: USERS.tianjing.id,
          revokedAt: null,
        },
        {
          id: "btok_already_revoked",
          botId: bot.id,
          label: "revoked-old",
          tokenPrefix: "mbot_old1",
          tokenHash: "2".repeat(64),
          createdBy: USERS.tianjing.id,
          revokedAt: oldRevokedAt,
        },
      ]);

      await client.db.insert(megaBotGrants).values([
        {
          id: "bgrant_active_1",
          botId: bot.id,
          userId: USERS.tianjing.id,
          label: "active-grant",
          grantPrefix: "mgrant_act1",
          grantHash: "3".repeat(64),
          scopes: ["code:read"],
          pathPrefixes: ["/"],
          resourceIds: [],
          expiresAt: new Date(Date.now() + 1800_000),
          revokedAt: null,
        },
        {
          id: "bgrant_already_revoked",
          botId: bot.id,
          userId: USERS.tianjing.id,
          label: "old-grant",
          grantPrefix: "mgrant_old1",
          grantHash: "4".repeat(64),
          scopes: ["code:read"],
          pathPrefixes: ["/"],
          resourceIds: [],
          expiresAt: new Date(Date.now() + 1800_000),
          revokedAt: oldRevokedAt,
        },
      ]);

      const deactivated = await deactivateBot(client.db, bot.id);
      expect(deactivated.bot.status).toBe("disabled");
      expect(deactivated.bot.disabledAt).not.toBeNull();
      expect(deactivated.revokedTokenCount).toBe(1);
      expect(deactivated.revokedGrantCount).toBe(1);

      const tokensAfterDeactivate = await client.db
        .select()
        .from(megaBotTokens)
        .where(eq(megaBotTokens.botId, bot.id));
      expect(tokensAfterDeactivate.every((t) => t.revokedAt !== null)).toBe(true);
      expect(
        tokensAfterDeactivate.find((t) => t.id === "btok_already_revoked")?.revokedAt?.toISOString(),
      ).toBe(oldRevokedAt.toISOString());

      const grantsAfterDeactivate = await client.db
        .select()
        .from(megaBotGrants)
        .where(eq(megaBotGrants.botId, bot.id));
      expect(grantsAfterDeactivate.every((g) => g.revokedAt !== null)).toBe(true);

      const reactivated = await reactivateBot(client.db, bot.id);
      expect(reactivated.status).toBe("active");
      expect(reactivated.disabledAt).toBeNull();

      // Historical tokens & grants stay revoked after reactivation.
      const tokensAfterReactivate = await client.db
        .select()
        .from(megaBotTokens)
        .where(eq(megaBotTokens.botId, bot.id));
      expect(tokensAfterReactivate.every((t) => t.revokedAt !== null)).toBe(true);

      const grantsAfterReactivate = await client.db
        .select()
        .from(megaBotGrants)
        .where(eq(megaBotGrants.botId, bot.id));
      expect(grantsAfterReactivate.every((g) => g.revokedAt !== null)).toBe(true);
    } finally {
      await client.close();
    }
  });
});
