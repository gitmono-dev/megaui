// BOT-13: Verify batch IN (...) BotAttribution projection (zero N+1, zero query for human-only rows, deactivated bots preserved).
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Pool } from "pg";
import { createDatabaseClient, user as userTable, type DatabaseClient } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";
import { createChatDomain } from "../chat";
import { createDocsDomain } from "../docs";
import { createBot, deactivateBot } from "./bots";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/engine] attribution.test.ts: docker daemon is required.");
}

function makeDocBody(text: string): string {
  return JSON.stringify({
    root: {
      type: "root",
      version: 1,
      children: [
        {
          type: "mega-block",
          blockId: "bot13blk0001",
          variant: "text",
          version: 1,
          children: [{ type: "text", text, version: 1 }],
        },
      ],
    },
  });
}

describe("BOT-13: BotAttribution batch IN (...) projection", () => {
  let isolated: IsolatedPostgres | undefined;
  let client: DatabaseClient | undefined;
  const botSqlQueries: string[] = [];
  let restorePoolQuery: (() => void) | undefined;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    client = createDatabaseClient({ connectionString: isolated.databaseUrl });

    const origQuery = Pool.prototype.query;
    const patched = function (this: Pool, ...args: unknown[]) {
      const first = args[0];
      const text =
        typeof first === "string"
          ? first
          : first && typeof first === "object" && "text" in first
            ? String((first as { text: unknown }).text)
            : "";
      if (text.includes("mega_bots")) {
        botSqlQueries.push(text);
      }
      return (origQuery as (...a: unknown[]) => unknown).apply(this, args);
    };
    Pool.prototype.query = patched as typeof Pool.prototype.query;
    restorePoolQuery = () => {
      Pool.prototype.query = origQuery;
    };
  }, 120_000);

  afterAll(async () => {
    restorePoolQuery?.();
    await client?.close();
    await isolated?.destroy();
  }, 120_000);

  it("issues zero mega_bots queries for human-only records, single deduplicated IN (...) query for multi-bot docs/messages, and preserves deactivated bots", async () => {
    const db = client!.db;
    const docsDomain = createDocsDomain(db);
    const chatDomain = createChatDomain(db);
    const now = new Date();

    const adminId = "user-bot13-admin";
    const aliceId = "user-bot13-alice";
    for (const u of [
      { id: adminId, name: "admin13", email: "admin13@example.com", role: "admin" },
      { id: aliceId, name: "alice13", email: "alice13@example.com", role: "user" },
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

    // 1) Human-only doc and human-only channel messages -> ZERO mega_bots SQL queries
    const humanDoc = await docsDomain.docs.createDoc(
      { title: "Human Only Doc", body: makeDocBody("written by human") },
      aliceId,
    );
    const channel = await chatDomain.members.createChannel(
      { name: "attribution-room", visibility: "public" },
      aliceId,
    );
    await chatDomain.chat.sendChatMessage(
      { channelId: channel.id, segments: [{ type: "text", text: "human msg 1" }] },
      aliceId,
    );
    await chatDomain.chat.sendChatMessage(
      { channelId: channel.id, segments: [{ type: "text", text: "human msg 2" }] },
      aliceId,
    );

    botSqlQueries.length = 0;
    const loadedHumanDoc = await docsDomain.docs.getDoc(humanDoc.id, aliceId);
    const listedHumanDocs = await docsDomain.docs.listDocs(aliceId);
    const listedHumanMsgs = await chatDomain.chat.listChatMessages(channel.id, aliceId);
    expect(botSqlQueries.length).toBe(0);
    expect(loadedHumanDoc.botAttribution).toBeUndefined();
    expect(loadedHumanDoc.versions[0]?.botAttribution).toBeUndefined();
    expect(listedHumanDocs.every((d) => d.botAttribution === undefined)).toBe(true);
    expect(listedHumanMsgs.every((m) => m.botAttribution === undefined)).toBe(true);

    // 2) Create 2 Bots and author multiple docs, versions, and channel messages
    const botA = await createBot(
      db,
      {
        slug: "bot-alpha",
        displayName: "Bot Alpha",
        allowedScopes: ["docs:write", "channels:write"],
        allowedPathPrefixes: [],
      },
      adminId,
    );
    const botB = await createBot(
      db,
      {
        slug: "bot-beta",
        displayName: "Bot Beta",
        allowedScopes: ["docs:write", "channels:write"],
        allowedPathPrefixes: [],
      },
      adminId,
    );

    const botDoc1 = await docsDomain.docs.createDoc(
      { title: "Bot Doc 1", body: makeDocBody("alpha v1"), actorBotId: botA.id },
      aliceId,
    );
    await docsDomain.docs.saveDoc(
      botDoc1.id,
      {
        body: makeDocBody("beta v2"),
        expectedBodyRevision: 1,
        actorBotId: botB.id,
      },
      aliceId,
    );
    const botDoc2 = await docsDomain.docs.createDoc(
      { title: "Bot Doc 2", body: makeDocBody("alpha doc 2"), actorBotId: botA.id },
      aliceId,
    );

    await chatDomain.chat.sendChatMessage(
      {
        channelId: channel.id,
        segments: [{ type: "text", text: "from alpha 1" }],
        actorBotId: botA.id,
      },
      aliceId,
    );
    await chatDomain.chat.sendChatMessage(
      {
        channelId: channel.id,
        segments: [{ type: "text", text: "from beta 1" }],
        actorBotId: botB.id,
      },
      aliceId,
    );
    await chatDomain.chat.sendChatMessage(
      {
        channelId: channel.id,
        segments: [{ type: "text", text: "from alpha 2" }],
        actorBotId: botA.id,
      },
      aliceId,
    );

    // 3) listDocs issues EXACTLY 1 mega_bots query (single IN (...) batch, zero N+1)
    botSqlQueries.length = 0;
    const allDocs = await docsDomain.docs.listDocs(aliceId);
    expect(botSqlQueries.length).toBe(1);
    expect(botSqlQueries[0]!.toLowerCase()).toContain(" in ");

    const d1 = allDocs.find((d) => d.id === botDoc1.id)!;
    const d2 = allDocs.find((d) => d.id === botDoc2.id)!;
    const dh = allDocs.find((d) => d.id === humanDoc.id)!;
    expect(dh.botAttribution).toBeUndefined();
    expect(d1.botAttribution).toEqual({
      id: botB.id,
      slug: "bot-beta",
      displayName: "Bot Beta",
    });
    expect(d1.versions.find((v) => v.version === 1)?.botAttribution).toEqual({
      id: botA.id,
      slug: "bot-alpha",
      displayName: "Bot Alpha",
    });
    expect(d1.versions.find((v) => v.version === 2)?.botAttribution).toEqual({
      id: botB.id,
      slug: "bot-beta",
      displayName: "Bot Beta",
    });
    expect(d2.botAttribution).toEqual({
      id: botA.id,
      slug: "bot-alpha",
      displayName: "Bot Alpha",
    });

    // 4) listChatMessages issues EXACTLY 1 mega_bots query (single IN (...) batch, zero N+1)
    botSqlQueries.length = 0;
    const allMsgs = await chatDomain.chat.listChatMessages(channel.id, aliceId);
    expect(botSqlQueries.length).toBe(1);
    expect(botSqlQueries[0]!.toLowerCase()).toContain(" in ");
    expect(allMsgs.length).toBe(5);
    expect(allMsgs[0]?.botAttribution).toBeUndefined();
    expect(allMsgs[1]?.botAttribution).toBeUndefined();
    expect(allMsgs[2]?.botAttribution).toEqual({
      id: botA.id,
      slug: "bot-alpha",
      displayName: "Bot Alpha",
    });
    expect(allMsgs[3]?.botAttribution).toEqual({
      id: botB.id,
      slug: "bot-beta",
      displayName: "Bot Beta",
    });
    expect(allMsgs[4]?.botAttribution).toEqual({
      id: botA.id,
      slug: "bot-alpha",
      displayName: "Bot Alpha",
    });

    // 5) Soft-deactivated Bot preserves full attribution across docs, versions, and messages
    await deactivateBot(db, botA.id);

    // Also human edits botDoc2 -> doc.botAttribution resets to undefined, while version 1 retains deactivated botA!
    await docsDomain.docs.saveDoc(
      botDoc2.id,
      { body: makeDocBody("human took over"), expectedBotWriteEpoch: 1 },
      aliceId,
    );

    const reloadedDoc2 = await docsDomain.docs.getDoc(botDoc2.id, aliceId);
    expect(reloadedDoc2.botAttribution).toBeUndefined();
    expect(reloadedDoc2.versions.find((v) => v.version === 1)?.botAttribution).toEqual({
      id: botA.id,
      slug: "bot-alpha",
      displayName: "Bot Alpha",
    });

    const reloadedMsgs = await chatDomain.chat.listChatMessages(channel.id, aliceId);
    expect(reloadedMsgs[2]?.botAttribution).toEqual({
      id: botA.id,
      slug: "bot-alpha",
      displayName: "Bot Alpha",
    });
  }, 60_000);
});
