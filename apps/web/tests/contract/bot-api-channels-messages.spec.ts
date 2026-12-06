// BOT-24: Contract tests for POST /api/mega/bot/v1/channels/[id]/messages (actorBotId persistence, dm 403, grant/membership 403, best-effort collab push).
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import {
  closeDatabaseClient,
  getDb,
  megaMessages,
  user as userTable,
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
  registerGrantResource,
} from "@megaui/engine";

import { POST as createChannelPost } from "@/app/api/mega/bot/v1/channels/route";
import { POST as sendMessagePost } from "@/app/api/mega/bot/v1/channels/[id]/messages/route";
import { getChatDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-channels-messages.spec.ts: a docker daemon is required.");
}

const COLLAB_TOKEN = "bot24-internal-token";
let collabBehavior: "ok" | "error" = "ok";
let collabCalls: Array<{ path: string; body: Record<string, unknown> }> = [];
let collabServer: ReturnType<typeof createServer> | null = null;

async function readJson(req: IncomingMessage): Promise<Record<string, unknown>> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    chunks.push(typeof chunk === "string" ? Buffer.from(chunk) : chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString("utf8") || "{}") as Record<string, unknown>;
}

function sendJson(res: ServerResponse, status: number, body: unknown) {
  const raw = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(raw),
  });
  res.end(raw);
}

describe("BOT-24: POST /api/mega/bot/v1/channels/[id]/messages", () => {
  let isolated: IsolatedPostgres | undefined;
  const savedDatabaseUrl = process.env.DATABASE_URL;
  const savedCollabUrl = process.env.MEGA_COLLAB_INTERNAL_URL;
  const savedCollabToken = process.env.MEGA_COLLAB_INTERNAL_TOKEN;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;

    collabServer = createServer(async (req, res) => {
      if (req.headers.authorization !== `Bearer ${COLLAB_TOKEN}`) {
        sendJson(res, 401, { error: { code: "UNAUTHORIZED", message: "bad token" } });
        return;
      }
      const body = await readJson(req);
      collabCalls.push({ path: req.url ?? "", body });
      if (collabBehavior === "error") {
        sendJson(res, 503, { error: { code: "UNAVAILABLE", message: "bridge down" } });
        return;
      }
      sendJson(res, 200, { data: { appended: true, roomName: body.roomName } });
    });

    await new Promise<void>((resolve) => {
      collabServer!.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = collabServer.address() as AddressInfo;
    process.env.MEGA_COLLAB_INTERNAL_URL = `http://127.0.0.1:${addr.port}`;
    process.env.MEGA_COLLAB_INTERNAL_TOKEN = COLLAB_TOKEN;

    resetEngineDomainsForTests();
    await closeDatabaseClient();
  }, 120_000);

  afterAll(async () => {
    const errors: unknown[] = [];
    for (const step of [
      () =>
        collabServer
          ? new Promise<void>((resolve) => collabServer!.close(() => resolve()))
          : Promise.resolve(),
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
    collabServer = null;
    if (savedDatabaseUrl === undefined) delete process.env.DATABASE_URL;
    else process.env.DATABASE_URL = savedDatabaseUrl;
    if (savedCollabUrl === undefined) delete process.env.MEGA_COLLAB_INTERNAL_URL;
    else process.env.MEGA_COLLAB_INTERNAL_URL = savedCollabUrl;
    if (savedCollabToken === undefined) delete process.env.MEGA_COLLAB_INTERNAL_TOKEN;
    else process.env.MEGA_COLLAB_INTERNAL_TOKEN = savedCollabToken;
    if (errors.length) throw new AggregateError(errors, "BOT-24 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    collabBehavior = "ok";
    collabCalls = [];
  });

  it("persists actorBotId, rejects dm/missing-scope/ungranted/non-member with 403, pushes best-effort collab hint, and leaves human messages with actor_bot_id = NULL", async () => {
    const db = getDb();
    const now = new Date();
    const adminId = "user-bot24-admin";
    const ownerId = "user-bot24-owner";
    const outsiderId = "user-bot24-outsider";

    for (const u of [
      { id: adminId, name: "admin24", email: "admin24@example.com", role: "admin" },
      { id: ownerId, name: "owner24", email: "owner24@example.com", role: "user" },
      { id: outsiderId, name: "outsider24", email: "outsider24@example.com", role: "user" },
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
        slug: "chat-bot-24",
        displayName: "Chat Bot 24",
        allowedScopes: ["channels:write", "code:read"],
        allowedPathPrefixes: ["/repo"],
      },
      adminId,
    );
    const tok = await issueBotToken(db, bot.id, { label: "main" }, adminId);

    const ownerGrant = await issueBotGrant(
      db,
      {
        botId: bot.id,
        scopes: ["channels:write"],
        pathPrefixes: [],
        ttlSeconds: 1800,
      },
      ownerId,
    );
    const codeOnlyGrant = await issueBotGrant(
      db,
      {
        botId: bot.id,
        scopes: ["code:read"],
        pathPrefixes: ["/repo"],
        ttlSeconds: 1800,
      },
      ownerId,
    );

    const headersFor = (grantPlaintext: string) => ({
      Authorization: `Bearer ${tok.plaintextToken}`,
      "X-Mega-Bot-Grant": grantPlaintext,
      "Content-Type": "application/json",
    });

    // Create a private channel via BOT-12 (bound to ownerGrant, ownerId is member)
    const chRes = await createChannelPost(
      new Request("http://localhost/api/mega/bot/v1/channels", {
        method: "POST",
        headers: headersFor(ownerGrant.plaintextGrant),
        body: JSON.stringify({ name: "bot24-private", type: "private" }),
      }),
    );
    expect(chRes.status).toBe(201);
    const chJson = (await chRes.json()) as { data: { id: string } };
    const channelId = chJson.data.id;

    // 1) Missing channels:write scope -> 403 BOT_SCOPE_DENIED
    const noScopeRes = await sendMessagePost(
      new Request(`http://localhost/api/mega/bot/v1/channels/${channelId}/messages`, {
        method: "POST",
        headers: headersFor(codeOnlyGrant.plaintextGrant),
        body: JSON.stringify({ text: "denied" }),
      }),
      { params: Promise.resolve({ id: channelId }) },
    );
    expect(noScopeRes.status).toBe(403);
    expect(((await noScopeRes.json()) as { error: { code: string } }).error.code).toBe(
      "BOT_SCOPE_DENIED",
    );

    // 2) DM channel -> 403 BOT_DM_FORBIDDEN
    const dmChannel = await getChatDomain().members.openOrCreateDm(outsiderId, ownerId);
    const dmRes = await sendMessagePost(
      new Request(`http://localhost/api/mega/bot/v1/channels/${dmChannel.id}/messages`, {
        method: "POST",
        headers: headersFor(ownerGrant.plaintextGrant),
        body: JSON.stringify({ text: "hello dm" }),
      }),
      { params: Promise.resolve({ id: dmChannel.id }) },
    );
    expect(dmRes.status).toBe(403);
    expect(((await dmRes.json()) as { error: { code: string } }).error.code).toBe(
      "BOT_DM_FORBIDDEN",
    );

    // 3) Channel NOT in Grant resource set -> 403
    const ungrantedChannel = await getChatDomain().members.createChannel(
      { name: "ungranted-room", visibility: "public" },
      ownerId,
    );
    const ungrantedRes = await sendMessagePost(
      new Request(`http://localhost/api/mega/bot/v1/channels/${ungrantedChannel.id}/messages`, {
        method: "POST",
        headers: headersFor(ownerGrant.plaintextGrant),
        body: JSON.stringify({ text: "no resource grant" }),
      }),
      { params: Promise.resolve({ id: ungrantedChannel.id }) },
    );
    expect(ungrantedRes.status).toBe(403);

    // 4) Delegator NOT a member of private channel (even if channel is in grant resource set) -> 403
    const outsiderGrant = await issueBotGrant(
      db,
      {
        botId: bot.id,
        scopes: ["channels:write"],
        pathPrefixes: [],
        ttlSeconds: 1800,
      },
      outsiderId,
    );
    await db.transaction(async (tx) => {
      await registerGrantResource(tx, {
        grantId: outsiderGrant.grant.id,
        resourceType: "channel",
        resourceId: channelId,
      });
    });
    const nonMemberRes = await sendMessagePost(
      new Request(`http://localhost/api/mega/bot/v1/channels/${channelId}/messages`, {
        method: "POST",
        headers: headersFor(outsiderGrant.plaintextGrant),
        body: JSON.stringify({ text: "outsider attempt" }),
      }),
      { params: Promise.resolve({ id: channelId }) },
    );
    expect(nonMemberRes.status).toBe(403);

    // 5) Happy path -> 201 with authorId=ownerId, actorBotId=bot.id, DB persisted, collab appendCollectionChild called
    collabCalls = [];
    const okRes = await sendMessagePost(
      new Request(`http://localhost/api/mega/bot/v1/channels/${channelId}/messages`, {
        method: "POST",
        headers: headersFor(ownerGrant.plaintextGrant),
        body: JSON.stringify({ text: "Hello from Bot 24!" }),
      }),
      { params: Promise.resolve({ id: channelId }) },
    );
    expect(okRes.status).toBe(201);
    const okJson = (await okRes.json()) as {
      data: { id: string; authorId: string; actorBotId: string; segments: Array<{ type: string; text?: string }> };
    };
    expect(okJson.data.authorId).toBe(ownerId);
    expect(okJson.data.actorBotId).toBe(bot.id);
    expect(okJson.data.segments).toEqual([{ type: "text", text: "Hello from Bot 24!" }]);

    const [botMsgRow] = await db
      .select()
      .from(megaMessages)
      .where(eq(megaMessages.id, okJson.data.id));
    expect(botMsgRow?.authorId).toBe(ownerId);
    expect(botMsgRow?.actorBotId).toBe(bot.id);

    expect(collabCalls).toEqual([
      {
        path: "/internal/collection/append",
        body: {
          roomName: `collection:channel:${channelId}`,
          childId: okJson.data.id,
        },
      },
    ]);

    // 6) Best-effort collab push: 503 from collab bridge does NOT roll back committed message
    collabCalls = [];
    collabBehavior = "error";
    const bestEffortRes = await sendMessagePost(
      new Request(`http://localhost/api/mega/bot/v1/channels/${channelId}/messages`, {
        method: "POST",
        headers: headersFor(ownerGrant.plaintextGrant),
        body: JSON.stringify({ segments: [{ type: "text", text: "Persisted despite collab 503" }] }),
      }),
      { params: Promise.resolve({ id: channelId }) },
    );
    expect(bestEffortRes.status).toBe(201);
    const bestEffortJson = (await bestEffortRes.json()) as { data: { id: string } };
    const [persistedRow] = await db
      .select()
      .from(megaMessages)
      .where(eq(megaMessages.id, bestEffortJson.data.id));
    expect(persistedRow?.actorBotId).toBe(bot.id);
    expect(collabCalls.length).toBe(1);

    // 7) Human send leaves actor_bot_id = NULL
    const humanMsg = await getChatDomain().chat.sendChatMessage(
      { channelId, segments: [{ type: "text", text: "Human message" }] },
      ownerId,
    );
    const [humanRow] = await db
      .select()
      .from(megaMessages)
      .where(eq(megaMessages.id, humanMsg.id));
    expect(humanRow?.authorId).toBe(ownerId);
    expect(humanRow?.actorBotId).toBeNull();
  }, 60_000);
});
