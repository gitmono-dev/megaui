// BOT-12: Contract tests for POST /api/mega/bot/v1/channels (public/private, dm 403, single-txn rollback, scope denied).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import {
  closeDatabaseClient,
  getDb,
  megaBotGrantResources,
  megaChannelMembers,
  megaChannels,
  user as userTable,
  type Database,
} from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";
import {
  createBot,
  issueBotGrant,
  issueBotToken,
} from "@megaui/engine";

import { POST as createChannelPost } from "@/app/api/mega/bot/v1/channels/route";
import { getChatDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-channels-create.spec.ts: a docker daemon is required.");
}

describe("BOT-12: POST /api/mega/bot/v1/channels", () => {
  let isolated: IsolatedPostgres | undefined;
  const savedDatabaseUrl = process.env.DATABASE_URL;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
    resetEngineDomainsForTests();
    await closeDatabaseClient();
  }, 120_000);

  afterAll(async () => {
    const errors: unknown[] = [];
    for (const step of [
      () => resetEngineDomainsForTests(),
      () => closeDatabaseClient(),
      () => isolated?.destroy(),
    ]) {
      try {
        await step();
      } catch (err) {
        errors.push(err);
      }
    }
    if (savedDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = savedDatabaseUrl;
    if (errors.length) throw new AggregateError(errors, "BOT-12 cleanup failed");
  }, 120_000);

  it("creates public/private channels atomically with grant resource binding, rejects dm with 403 BOT_DM_FORBIDDEN, rolls back on tx failure, and enforces channels:write scope", async () => {
    const db = getDb();
    const now = new Date();
    const adminId = "user-bot12-admin";
    const delegatorId = "user-bot12-delegator";

    for (const u of [
      { id: adminId, name: "admin12", email: "admin12@example.com", role: "admin" },
      { id: delegatorId, name: "alice12", email: "alice12@example.com", role: "user" },
    ]) {
      await db.insert(userTable).values({
        id: u.id,
        name: u.name,
        email: u.email,
        emailVerified: true,
        role: u.role,
        createdAt: now,
        updatedAt: now,
      });
    }

    const bot = await createBot(
      db,
      {
        slug: "channel-bot-12",
        displayName: "Channel Bot 12",
        allowedScopes: ["channels:write", "code:read"],
        allowedPathPrefixes: ["/repo"],
      },
      adminId,
    );
    const tok = await issueBotToken(db, bot.id, { label: "main" }, adminId);

    // Pure channels:write grant with empty pathPrefixes
    const channelsGrant = await issueBotGrant(
      db,
      {
        botId: bot.id,
        scopes: ["channels:write"],
        pathPrefixes: [],
        ttlSeconds: 1800,
      },
      delegatorId,
    );

    const codeOnlyGrant = await issueBotGrant(
      db,
      {
        botId: bot.id,
        scopes: ["code:read"],
        pathPrefixes: ["/repo"],
        ttlSeconds: 1800,
      },
      delegatorId,
    );

    const headersFor = (grantPlaintext: string) => ({
      Authorization: `Bearer ${tok.plaintextToken}`,
      "X-Mega-Bot-Grant": grantPlaintext,
      "Content-Type": "application/json",
    });

    // 1) Public channel -> 201 + createdBy === delegatorId + registered in mega_bot_grant_resources
    const pubRes = await createChannelPost(
      new Request("http://localhost/api/mega/bot/v1/channels", {
        method: "POST",
        headers: headersFor(channelsGrant.plaintextGrant),
        body: JSON.stringify({
          name: "bot-public-room",
          type: "public",
          topic: "Automated status updates",
        }),
      }),
    );
    expect(pubRes.status).toBe(201);
    expect(pubRes.headers.get("cache-control")).toBe("no-store");
    const pubJson = (await pubRes.json()) as {
      data: { id: string; name: string; visibility: string; type: string; createdBy: string };
    };
    expect(pubJson.data.name).toBe("bot-public-room");
    expect(pubJson.data.visibility).toBe("public");
    expect(pubJson.data.type).toBe("public");
    expect(pubJson.data.createdBy).toBe(delegatorId);

    const [pubMember] = await db
      .select()
      .from(megaChannelMembers)
      .where(eq(megaChannelMembers.channelId, pubJson.data.id));
    expect(pubMember?.userId).toBe(delegatorId);

    const pubGrantRes = await db
      .select()
      .from(megaBotGrantResources)
      .where(eq(megaBotGrantResources.resourceId, pubJson.data.id));
    expect(pubGrantRes.length).toBe(1);
    expect(pubGrantRes[0]?.grantId).toBe(channelsGrant.grant.id);
    expect(pubGrantRes[0]?.resourceType).toBe("channel");

    // 2) Private channel -> 201
    const privRes = await createChannelPost(
      new Request("http://localhost/api/mega/bot/v1/channels", {
        method: "POST",
        headers: headersFor(channelsGrant.plaintextGrant),
        body: JSON.stringify({
          name: "bot-private-room",
          type: "private",
        }),
      }),
    );
    expect(privRes.status).toBe(201);
    const privJson = (await privRes.json()) as {
      data: { id: string; visibility: string; createdBy: string };
    };
    expect(privJson.data.visibility).toBe("private");
    expect(privJson.data.createdBy).toBe(delegatorId);

    // 3) DM channel -> 403 BOT_DM_FORBIDDEN
    const dmRes = await createChannelPost(
      new Request("http://localhost/api/mega/bot/v1/channels", {
        method: "POST",
        headers: headersFor(channelsGrant.plaintextGrant),
        body: JSON.stringify({ name: "forbidden-dm", type: "dm" }),
      }),
    );
    expect(dmRes.status).toBe(403);
    expect(((await dmRes.json()) as { error: { code: string } }).error.code).toBe(
      "BOT_DM_FORBIDDEN",
    );

    // 4) Missing channels:write scope -> 403 BOT_SCOPE_DENIED
    const noScopeRes = await createChannelPost(
      new Request("http://localhost/api/mega/bot/v1/channels", {
        method: "POST",
        headers: headersFor(codeOnlyGrant.plaintextGrant),
        body: JSON.stringify({ name: "denied-room", type: "public" }),
      }),
    );
    expect(noScopeRes.status).toBe(403);
    expect(((await noScopeRes.json()) as { error: { code: string } }).error.code).toBe(
      "BOT_SCOPE_DENIED",
    );

    // 5) Single-txn rollback check: createChannel(..., { tx }) rolls back completely if subsequent tx step throws
    let rolledBackChannelId = "";
    await expect(
      db.transaction(async (tx) => {
        const ch = await getChatDomain().members.createChannel(
          { name: "rollback-room", visibility: "private" },
          delegatorId,
          { tx: tx as unknown as Database },
        );
        rolledBackChannelId = ch.id;
        throw new Error("simulated registerGrantResource failure");
      }),
    ).rejects.toThrow("simulated registerGrantResource failure");

    const ghostChannels = await db
      .select()
      .from(megaChannels)
      .where(eq(megaChannels.id, rolledBackChannelId));
    expect(ghostChannels.length).toBe(0);

    // 6) Regression check: createChannel without tx still commits independently
    const standalone = await getChatDomain().members.createChannel(
      { name: "human-standalone-room", visibility: "public" },
      delegatorId,
    );
    const [standaloneRow] = await db
      .select()
      .from(megaChannels)
      .where(eq(megaChannels.id, standalone.id));
    expect(standaloneRow?.name).toBe("human-standalone-room");
  }, 60_000);
});
