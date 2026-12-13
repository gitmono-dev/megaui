import { randomUUID } from "node:crypto";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { chatImagePreview } from "@megaui/core";
import { createDatabaseClient } from "@megaui/database";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { seedMegaDatabase } from "../seed";
import { USERS } from "../testing/fixtures";
import { createChatDomain } from "./chat";
import { createNotificationsDomain } from "./notifications";
import {
  diffNewMentionedUsers,
  notifyMentionedUsers,
  resolveChatMessageSegments,
  resolveMentionedUsers,
  summarizeMentionSnippet,
} from "./mentions";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] mentions.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] mentions.test.ts: DATABASE_URL is unset — skipping PG mention suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

describe("resolveChatMessageSegments & summarizeMentionSnippet", () => {
  it("replaces chat images before the length limit and preserves captions", () => {
    const source = "![plot.png](https://assets.example/dir(1)/" + "a".repeat(120) + "?token=private)";
    const json = JSON.stringify({ root: { type: "root", version: 1, children: [{
      type: "mega-block", version: 1, blockId: "preview00001", variant: "text", children: [
        { type: "mega-image", version: 1, text: source },
        { type: "text", version: 1, text: " status" },
      ],
    }] } });
    expect(summarizeMentionSnippet(json, 80, chatImagePreview)).toBe("[Image] status");
    expect(summarizeMentionSnippet("before " + source + " after " + source, 80, chatImagePreview))
      .toBe("before [Image] after [Image]");
    expect(summarizeMentionSnippet("see [docs](https://example.org)", 80, chatImagePreview))
      .toBe("see [docs](https://example.org)");
  });

  it("extracts user-ref segments from Lexical JSON and plain text without dropping mentions", () => {
    const lexicalJson = JSON.stringify({
      root: {
        type: "root",
        version: 1,
        children: [
          {
            type: "mega-block",
            version: 1,
            blockId: "blk_1",
            variant: "text",
            children: [
              { type: "text", version: 1, text: "Hey " },
              {
                type: "mega-ref",
                version: 1,
                ref: { kind: "user", targetId: USERS.rafael.id, targetTitle: "@rafael" },
              },
              { type: "text", version: 1, text: " check this" },
            ],
          },
        ],
      },
    });
    const segments = resolveChatMessageSegments({ bodyJson: lexicalJson });
    expect(segments.some((s) => s.type === "user-ref" && s.username === USERS.rafael.id)).toBe(true);
    expect(summarizeMentionSnippet(lexicalJson)).toContain(`@${USERS.rafael.id}`);

    const plainSegments = resolveChatMessageSegments({ body: "ping @eleanor please" });
    expect(plainSegments).toEqual([
      { type: "text", text: "ping " },
      { type: "user-ref", username: "eleanor" },
      { type: "text", text: " please" },
    ]);
  });
});

describe.skipIf(!adminDatabaseUrl)("Universal @mentions, channel auto-join & Inbox notifications (PG)", () => {
  const testDbName = `megaui_mentions_${randomUUID().replace(/-/g, "").slice(0, 12)}`;
  let connectionString = "";

  beforeAll(async () => {
    const adminClient = createDatabaseClient({ connectionString: adminDatabaseUrl! });
    await adminClient.pool.query(`CREATE DATABASE "${testDbName}"`);
    await adminClient.close();

    connectionString = oneShotDatabaseUrl(adminDatabaseUrl!, testDbName);
    const dbClient = createDatabaseClient({ connectionString });
    await migrate(dbClient.db, { migrationsFolder });
    await seedMegaDatabase(dbClient.db);
    await dbClient.close();
  }, 60_000);

  afterAll(async () => {
    if (!adminDatabaseUrl) return;
    const adminClient = createDatabaseClient({ connectionString: adminDatabaseUrl });
    await adminClient.pool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [testDbName],
    );
    await adminClient.pool.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
    await adminClient.close();
  });

  it("resolves mentioned users, diffs new mentions, auto-joins private channels, and generates Inbox items", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const { chat } = createChatDomain(client.db);
      const { notifications } = createNotificationsDomain(client.db);

      const channel = await chat.createChannel(
        { name: "private-war-room", visibility: "private" },
        USERS.tianjing.id,
      );
      expect((await chat.listChannelMembers(channel.id, USERS.tianjing.id)).map((m) => m.userId)).toEqual([
        USERS.tianjing.id,
      ]);

      const mentioned = await resolveMentionedUsers(client.db, {
        body: `Hello @${USERS.rafael.username} and @${USERS.tianjing.username}`,
        excludeUserId: USERS.tianjing.id,
      });
      expect(mentioned.map((u) => u.id)).toEqual([USERS.rafael.id]);

      const joined = await chat.ensureChannelMembers(
        channel.id,
        mentioned.map((u) => u.id),
      );
      expect(joined).toEqual([USERS.rafael.id]);

      const membersAfter = await chat.listChannelMembers(channel.id, USERS.rafael.id);
      expect(membersAfter.map((m) => m.userId)).toContain(USERS.rafael.id);

      await notifyMentionedUsers(notifications, {
        recipients: mentioned,
        kind: "mention",
        entityType: "chat_message",
        entityId: "msg_1",
        url: `/workspace/channels/${channel.id}?message=msg_1`,
        summary: "Tianjing mentioned you in #private-war-room",
        idempotencyScope: "chat-mention:msg_1",
      });

      const rafaelInbox = await notifications.listNotifications(USERS.rafael.id, {});
      expect(rafaelInbox.items).toHaveLength(1);
      expect(rafaelInbox.items[0]?.url).toBe(`/workspace/channels/${channel.id}?message=msg_1`);

      const addedLater = await diffNewMentionedUsers(client.db, {
        previousBody: `Hello @${USERS.rafael.username}`,
        nextBody: `Hello @${USERS.rafael.username} and @${USERS.eleanor.username}`,
        excludeUserId: USERS.tianjing.id,
      });
      expect(addedLater.map((u) => u.id)).toEqual([USERS.eleanor.id]);
    } finally {
      await client.close();
    }
  });
});
