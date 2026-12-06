// BOT-23: Contract tests for PUT /api/mega/bot/v1/docs/[id] (expectedBodyRevision, dual fences, CAS, mandatory version snapshot, finally release).
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { eq } from "drizzle-orm";

import {
  closeDatabaseClient,
  getDb,
  megaDocCollaborators,
  megaDocCollaboratorRoles,
  megaDocs,
  megaDocVersions,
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

import { POST as createDocPost } from "@/app/api/mega/bot/v1/docs/route";
import { GET as getDocGet, PUT as editDocPut } from "@/app/api/mega/bot/v1/docs/[id]/route";
import { getDocsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] bot-api-docs-edit.spec.ts: a docker daemon is required.");
}

const COLLAB_TOKEN = "bot23-test-internal-token";

interface FakeCollabState {
  acquireBehavior: "ok" | "active_session" | "locked";
  verifyBehavior: "valid" | "low_remaining" | "invalid";
  calls: Array<{ path: string; body: Record<string, unknown> }>;
}

const collabState: FakeCollabState = {
  acquireBehavior: "ok",
  verifyBehavior: "valid",
  calls: [],
};

let collabServer: ReturnType<typeof createServer> | null = null;
let collabUrl = "";

function makeBodyJson(text: string): string {
  return JSON.stringify({
    root: {
      type: "root",
      version: 1,
      children: [
        {
          type: "mega-block",
          blockId: "bot23blk0001",
          variant: "text",
          version: 1,
          children: [{ type: "text", text, version: 1 }],
        },
      ],
    },
  });
}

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

describe("BOT-23: PUT /api/mega/bot/v1/docs/[id]", () => {
  let isolated: IsolatedPostgres | undefined;
  const savedDatabaseUrl = process.env.DATABASE_URL;
  const savedCollabUrl = process.env.MEGA_COLLAB_INTERNAL_URL;
  const savedCollabToken = process.env.MEGA_COLLAB_INTERNAL_TOKEN;

  beforeAll(async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    process.env.DATABASE_URL = isolated.databaseUrl;
    resetEngineDomainsForTests();
    await closeDatabaseClient();

    collabServer = createServer(async (req, res) => {
      if (req.headers.authorization !== `Bearer ${COLLAB_TOKEN}`) {
        sendJson(res, 401, { error: { code: "UNAUTHORIZED", message: "bad token" } });
        return;
      }
      const body = await readJson(req);
      const path = req.url ?? "";
      collabState.calls.push({ path, body });

      if (path === "/internal/room-lock/acquire") {
        if (collabState.acquireBehavior === "active_session") {
          sendJson(res, 409, {
            error: {
              code: "DOC_ACTIVE_COLLAB_SESSION",
              message: "Active human session in document",
            },
          });
          return;
        }
        if (collabState.acquireBehavior === "locked") {
          sendJson(res, 409, {
            error: {
              code: "DOC_WRITE_LOCKED",
              message: "Document already locked",
            },
          });
          return;
        }
        sendJson(res, 200, {
          data: {
            leaseId: "lease-bot23-1",
            expiresAt: new Date(Date.now() + 5_000).toISOString(),
          },
        });
        return;
      }

      if (path === "/internal/room-lock/verify") {
        if (collabState.verifyBehavior === "valid") {
          sendJson(res, 200, {
            data: {
              valid: true,
              remainingMs: 3_500,
              expiresAt: new Date(Date.now() + 3_500).toISOString(),
            },
          });
          return;
        }
        if (collabState.verifyBehavior === "low_remaining") {
          sendJson(res, 200, {
            data: {
              valid: true,
              remainingMs: 400,
              expiresAt: new Date(Date.now() + 400).toISOString(),
            },
          });
          return;
        }
        sendJson(res, 200, {
          data: { valid: false, remainingMs: 0, expiresAt: null },
        });
        return;
      }

      if (path === "/internal/room-lock/release") {
        const committed =
          typeof body.committedBotWriteEpoch === "number" ? body.committedBotWriteEpoch : 1;
        sendJson(res, 200, {
          data: { released: true, minBotWriteEpoch: committed, evictedRooms: [] },
        });
        return;
      }

      sendJson(res, 404, { error: { code: "NOT_FOUND", message: "unknown" } });
    });

    await new Promise<void>((resolve) => {
      collabServer!.listen(0, "127.0.0.1", () => resolve());
    });
    const addr = collabServer.address() as AddressInfo;
    collabUrl = `http://127.0.0.1:${addr.port}`;
    process.env.MEGA_COLLAB_INTERNAL_URL = collabUrl;
    process.env.MEGA_COLLAB_INTERNAL_TOKEN = COLLAB_TOKEN;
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
    if (errors.length) throw new AggregateError(errors, "BOT-23 cleanup failed");
  }, 120_000);

  beforeEach(() => {
    collabState.acquireBehavior = "ok";
    collabState.verifyBehavior = "valid";
    collabState.calls = [];
  });

  it("enforces expectedBodyRevision, ACL/scope/resource gates, collab lock fences, dual-column CAS, mandatory version snapshot, and finally release", async () => {
    const db = getDb();
    const now = new Date();

    const adminId = "user-bot23-admin";
    const ownerId = "user-bot23-owner";
    const viewerId = "user-bot23-viewer";

    for (const u of [
      { id: adminId, name: "admin23", email: "admin23@example.com" },
      { id: ownerId, name: "owner23", email: "owner23@example.com" },
      { id: viewerId, name: "viewer23", email: "viewer23@example.com" },
    ]) {
      await db.insert(userTable).values({
        id: u.id,
        name: u.name,
        email: u.email,
        emailVerified: true,
        role: u.id === adminId ? "admin" : "user",
        createdAt: now,
        updatedAt: now,
      });
    }

    const bot = await createBot(
      db,
      {
        slug: "docs-editor-bot",
        displayName: "Docs Editor Bot",
        allowedScopes: ["docs:write", "code:read"],
        allowedPathPrefixes: ["/repo"],
      },
      adminId,
    );
    const issuedTok = await issueBotToken(db, bot.id, { label: "primary" }, adminId);

    const ownerGrant = await issueBotGrant(
      db,
      {
        botId: bot.id,
        scopes: ["docs:write"],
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

    const authHeaders = (grantToken: string) => ({
      Authorization: `Bearer ${issuedTok.plaintextToken}`,
      "X-Mega-Bot-Grant": grantToken,
      "Content-Type": "application/json",
    });

    // 1) Create doc via POST /docs (registers doc in ownerGrant automatically)
    const createRes = await createDocPost(
      new Request("http://localhost/api/mega/bot/v1/docs", {
        method: "POST",
        headers: authHeaders(ownerGrant.plaintextGrant),
        body: JSON.stringify({
          title: "Bot23 Target Doc",
          body: makeBodyJson("initial bot body"),
        }),
      }),
    );
    expect(createRes.status).toBe(201);
    const createdJson = (await createRes.json()) as {
      data: { id: string; bodyRevision: number; botWriteEpoch: number };
    };
    const docId = createdJson.data.id;
    expect(createdJson.data.bodyRevision).toBe(1);
    expect(createdJson.data.botWriteEpoch).toBe(1);

    // 2) Missing or invalid expectedBodyRevision -> 400
    for (const badPayload of [
      { body: makeBodyJson("no rev") },
      { body: makeBodyJson("zero rev"), expectedBodyRevision: 0 },
      { body: makeBodyJson("neg rev"), expectedBodyRevision: -2 },
      { body: makeBodyJson("float rev"), expectedBodyRevision: 1.5 },
    ]) {
      const badRes = await editDocPut(
        new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
          method: "PUT",
          headers: authHeaders(ownerGrant.plaintextGrant),
          body: JSON.stringify(badPayload),
        }),
        { params: Promise.resolve({ id: docId }) },
      );
      expect(badRes.status).toBe(400);
    }

    // 3) Missing docs:write scope -> 403 BOT_SCOPE_DENIED
    const noScopeRes = await editDocPut(
      new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
        method: "PUT",
        headers: authHeaders(codeOnlyGrant.plaintextGrant),
        body: JSON.stringify({ body: makeBodyJson("x"), expectedBodyRevision: 1 }),
      }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(noScopeRes.status).toBe(403);
    expect(((await noScopeRes.json()) as { error: { code: string } }).error.code).toBe(
      "BOT_SCOPE_DENIED",
    );

    // 4) Doc not in grant resource set -> 403
    const unrelatedDoc = await getDocsDomain().docs.createDoc(
      { title: "Unrelated Human Doc", body: makeBodyJson("private") },
      ownerId,
    );
    const outsideGrantRes = await editDocPut(
      new Request(`http://localhost/api/mega/bot/v1/docs/${unrelatedDoc.id}`, {
        method: "PUT",
        headers: authHeaders(ownerGrant.plaintextGrant),
        body: JSON.stringify({ body: makeBodyJson("hack"), expectedBodyRevision: 1 }),
      }),
      { params: Promise.resolve({ id: unrelatedDoc.id }) },
    );
    expect(outsideGrantRes.status).toBe(403);

    // 5) Delegator without write ACL (viewer only, even when doc IS explicitly in grant resources) -> 403
    await db.insert(megaDocCollaborators).values({
      id: "collab-bot23-viewer",
      docId,
      userId: viewerId,
      role: megaDocCollaboratorRoles.VIEWER,
      createdAt: now,
      updatedAt: now,
    });
    const viewerGrant = await issueBotGrant(
      db,
      {
        botId: bot.id,
        scopes: ["docs:write"],
        pathPrefixes: [],
        ttlSeconds: 1800,
      },
      viewerId,
    );
    await db.transaction(async (tx) => {
      await registerGrantResource(tx, {
        grantId: viewerGrant.grant.id,
        resourceType: "doc",
        resourceId: docId,
      });
    });
    const viewerEditRes = await editDocPut(
      new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
        method: "PUT",
        headers: authHeaders(viewerGrant.plaintextGrant),
        body: JSON.stringify({ body: makeBodyJson("viewer write"), expectedBodyRevision: 1 }),
      }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(viewerEditRes.status).toBe(403);

    // 6) Active human collab session -> 409 DOC_ACTIVE_COLLAB_SESSION & zero DB changes
    collabState.calls = [];
    collabState.acquireBehavior = "active_session";
    const activeRes = await editDocPut(
      new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
        method: "PUT",
        headers: authHeaders(ownerGrant.plaintextGrant),
        body: JSON.stringify({ body: makeBodyJson("should not write"), expectedBodyRevision: 1 }),
      }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(activeRes.status).toBe(409);
    expect(((await activeRes.json()) as { error: { code: string } }).error.code).toBe(
      "DOC_ACTIVE_COLLAB_SESSION",
    );
    expect(collabState.calls.map((c) => c.path)).toEqual(["/internal/room-lock/acquire"]);
    const [docAfterActive] = await db.select().from(megaDocs).where(eq(megaDocs.id, docId));
    expect(docAfterActive?.bodyRevision).toBe(1);
    expect(docAfterActive?.botWriteEpoch).toBe(1);

    // 7) beforeCommit verifyRoomLock failure -> rollback, 409 DOC_WRITE_LOCK_LOST, release called WITHOUT epoch
    collabState.calls = [];
    collabState.acquireBehavior = "ok";
    collabState.verifyBehavior = "low_remaining";
    const verifyFailRes = await editDocPut(
      new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
        method: "PUT",
        headers: authHeaders(ownerGrant.plaintextGrant),
        body: JSON.stringify({ body: makeBodyJson("verify fail write"), expectedBodyRevision: 1 }),
      }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(verifyFailRes.status).toBe(409);
    expect(((await verifyFailRes.json()) as { error: { code: string } }).error.code).toBe(
      "DOC_WRITE_LOCK_LOST",
    );
    expect(collabState.calls.map((c) => c.path)).toEqual([
      "/internal/room-lock/acquire",
      "/internal/room-lock/verify",
      "/internal/room-lock/release",
    ]);
    expect(collabState.calls[1]?.body.minRemainingMs).toBe(1_500);
    expect(collabState.calls[2]?.body.committedBotWriteEpoch).toBeUndefined();
    const [docAfterVerifyFail] = await db.select().from(megaDocs).where(eq(megaDocs.id, docId));
    expect(docAfterVerifyFail?.bodyRevision).toBe(1);
    expect(docAfterVerifyFail?.botWriteEpoch).toBe(1);

    // 8) Concurrent human edit bumps bodyRevision 1 -> 2; Bot with stale expectedBodyRevision=1 -> 409 DOC_REVISION_CONFLICT
    await getDocsDomain().docs.saveDoc(
      docId,
      { body: makeBodyJson("human concurrent edit"), expectedBotWriteEpoch: 1 },
      ownerId,
    );
    collabState.calls = [];
    collabState.verifyBehavior = "valid";
    const staleRevRes = await editDocPut(
      new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
        method: "PUT",
        headers: authHeaders(ownerGrant.plaintextGrant),
        body: JSON.stringify({ body: makeBodyJson("stale bot write"), expectedBodyRevision: 1 }),
      }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(staleRevRes.status).toBe(409);
    expect(((await staleRevRes.json()) as { error: { code: string } }).error.code).toBe(
      "DOC_REVISION_CONFLICT",
    );
    expect(collabState.calls.map((c) => c.path)).toEqual([
      "/internal/room-lock/acquire",
      "/internal/room-lock/release",
    ]);
    expect(collabState.calls[1]?.body.committedBotWriteEpoch).toBeUndefined();

    // 9) Successful Bot edit (omitting summary!) -> 200, bodyRevision 2->3, botWriteEpoch 1->2,
    //    mandatory mega_doc_versions row with actorBotId, and release called with committedBotWriteEpoch=2
    collabState.calls = [];
    const okRes = await editDocPut(
      new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
        method: "PUT",
        headers: authHeaders(ownerGrant.plaintextGrant),
        body: JSON.stringify({
          body: makeBodyJson("fresh bot edit"),
          expectedBodyRevision: 2,
        }),
      }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(okRes.status).toBe(200);
    const okJson = (await okRes.json()) as {
      data: { id: string; bodyRevision: number; botWriteEpoch: number; actorBotId: string };
    };
    expect(okJson.data.bodyRevision).toBe(3);
    expect(okJson.data.botWriteEpoch).toBe(2);
    expect(okJson.data.actorBotId).toBe(bot.id);

    expect(collabState.calls.map((c) => c.path)).toEqual([
      "/internal/room-lock/acquire",
      "/internal/room-lock/verify",
      "/internal/room-lock/release",
    ]);
    expect(collabState.calls[2]?.body.committedBotWriteEpoch).toBe(2);

    // Mandatory version snapshot persisted with actorBotId
    const versions = await db
      .select()
      .from(megaDocVersions)
      .where(eq(megaDocVersions.docId, docId));
    expect(versions.length).toBe(2);
    const latestVersion = versions.find((v) => v.version === 2);
    expect(latestVersion?.actorBotId).toBe(bot.id);
    expect(latestVersion?.summary).toBe("Updated by bot");

    // GET reflects updated bodyRevision, botWriteEpoch, actorBotId
    const getRes = await getDocGet(
      new Request(`http://localhost/api/mega/bot/v1/docs/${docId}`, {
        method: "GET",
        headers: authHeaders(ownerGrant.plaintextGrant),
      }),
      { params: Promise.resolve({ id: docId }) },
    );
    expect(getRes.status).toBe(200);
    const getJson = (await getRes.json()) as {
      data: { bodyRevision: number; botWriteEpoch: number; actorBotId: string };
    };
    expect(getJson.data.bodyRevision).toBe(3);
    expect(getJson.data.botWriteEpoch).toBe(2);
    expect(getJson.data.actorBotId).toBe(bot.id);
  }, 60_000);
});
