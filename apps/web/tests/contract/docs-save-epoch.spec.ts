// BOT-29 / BOT-40: HTTP contract tests for POST /api/mega/docs/:id/save Enforce expectedBotWriteEpoch (missing -> 409 MEGA_CONFLICT, invalid -> 400, non-body -> 200, dual-human same-epoch -> both 200).
import { afterAll, describe, expect, it } from "vitest";

import { closeDatabaseClient, getPool } from "@megaui/database";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  type IsolatedPostgres,
} from "@megaui/database/test-support";

import { POST as megaPost } from "@/app/api/mega/[...segments]/route";
import { getAuth } from "@/lib/auth";
import { getBotsDomain, getDocsDomain, resetEngineDomainsForTests } from "@/lib/engine";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] docs-save-epoch.spec.ts: a docker daemon is required.");
}

const ORIGIN = "http://127.0.0.1:3000";

function makeDocBody(text: string): string {
  return JSON.stringify({
    root: {
      type: "root",
      version: 1,
      children: [
        {
          type: "mega-block",
          blockId: "http29blk001",
          variant: "text",
          version: 1,
          children: [{ type: "text", text, version: 1 }],
        },
      ],
    },
  });
}

async function signUpAndGetCookie(email: string, name: string): Promise<{ cookie: string; userId: string }> {
  const res = await getAuth().handler(
    new Request(`${ORIGIN}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: ORIGIN },
      body: JSON.stringify({ email, password: "bot29-password-long-enough", name }),
    }),
  );
  expect(res.status).toBe(200);
  const cookie = res.headers.getSetCookie().map((c) => c.split(";", 1)[0]).join("; ");
  const userId = (
    await getPool().query<{ id: string }>(`select id from "user" where email = $1`, [email])
  ).rows[0]!.id;
  return { cookie, userId };
}

describe("BOT-29 HTTP /api/mega/docs/:id/save expectedBotWriteEpoch Expand contract", () => {
  let isolated: IsolatedPostgres | undefined;

  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [
      () => resetEngineDomainsForTests(),
      () => closeDatabaseClient(),
      () => isolated?.destroy(),
    ]) {
      try {
        await end();
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length) throw new AggregateError(errors, "BOT-29 cleanup failed");
  }, 120_000);

  it("passes through optional expectedBotWriteEpoch, rejects invalid with 400, enforces 409 MEGA_CONFLICT on stale or epoch>1 missing, and lets two humans save concurrently at same epoch", async () => {
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    resetEngineDomainsForTests();
    Object.assign(process.env, {
      AUTH_MODE: "legacy",
      NODE_ENV: "test",
      DATABASE_URL: isolated.databaseUrl,
      BETTER_AUTH_SECRET: "bot29-contract-secret-at-least-32-characters",
      BETTER_AUTH_URL: ORIGIN,
      APP_BASE_URL: ORIGIN,
      BETTER_AUTH_TRUSTED_ORIGINS: ORIGIN,
      EMAIL_PROVIDER: "test",
      EMAIL_DEFAULT_FROM: "noreply@example.com",
      MEGAUI_APP_NAME: "megaui",
    });
    delete process.env.AUTH_PROVIDER;

    const alice = await signUpAndGetCookie("alice-bot29@example.com", "alice_bot29");
    const bob = await signUpAndGetCookie("bob-bot29@example.com", "bob_bot29");

    const aliceHeaders = { "content-type": "application/json", origin: ORIGIN, cookie: alice.cookie };
    const bobHeaders = { "content-type": "application/json", origin: ORIGIN, cookie: bob.cookie };

    const createRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/docs`, {
        method: "POST",
        headers: aliceHeaders,
        body: JSON.stringify({ title: "Epoch HTTP Doc", body: makeDocBody("initial") }),
      }),
      { params: Promise.resolve({ segments: ["docs"] }) },
    );
    expect(createRes.status).toBe(200);
    const createdDoc = (await createRes.json()).data;
    expect(createdDoc.botWriteEpoch).toBe(1);
    expect(createdDoc.bodyRevision).toBe(1);

    const docId: string = createdDoc.id;

    // Grant bob editor access on the doc
    await getPool().query(
      `insert into mega_doc_collaborators (id, doc_id, user_id, role) values ($1, $2, $3, $4)`,
      [`collab_${docId}_${bob.userId}`, docId, bob.userId, "editor"],
    );

    // 1. Invalid expectedBotWriteEpoch -> 400
    for (const badEpoch of [0, -1, 1.5, "1"]) {
      const badRes = await megaPost(
        new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
          method: "POST",
          headers: aliceHeaders,
          body: JSON.stringify({ body: makeDocBody("bad"), expectedBotWriteEpoch: badEpoch }),
        }),
        { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
      );
      expect(badRes.status).toBe(400);
    }

    // 2. Enforce (BOT-40): omitting expectedBotWriteEpoch on body save at epoch=1 returns 409 MEGA_CONFLICT and leaves DB body unchanged
    const legacyOmitted = await megaPost(
      new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
        method: "POST",
        headers: aliceHeaders,
        body: JSON.stringify({ body: makeDocBody("legacy-unversioned-overwrite") }),
      }),
      { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
    );
    expect(legacyOmitted.status).toBe(409);
    expect((await legacyOmitted.json()).error.code).toBe("MEGA_CONFLICT");
    const untouchedDoc = await getDocsDomain().docs.getDoc(docId, alice.userId);
    expect(untouchedDoc.body).toContain("initial");
    expect(untouchedDoc.bodyRevision).toBe(1);
    expect(untouchedDoc.botWriteEpoch).toBe(1);

    // 3. Dual-human concurrent saves with expectedBotWriteEpoch = 1 -> BOTH 200 (zero 409; botWriteEpoch stays 1, bodyRevision advances to 3)
    const [resA, resB] = await Promise.all([
      megaPost(
        new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
          method: "POST",
          headers: aliceHeaders,
          body: JSON.stringify({ body: makeDocBody("alice-edit"), expectedBotWriteEpoch: 1 }),
        }),
        { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
      ),
      megaPost(
        new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
          method: "POST",
          headers: bobHeaders,
          body: JSON.stringify({ body: makeDocBody("bob-edit"), expectedBotWriteEpoch: 1 }),
        }),
        { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
      ),
    ]);
    expect(resA.status).toBe(200);
    expect(resB.status).toBe(200);
    const afterDual = await getDocsDomain().docs.getDoc(docId, alice.userId);
    expect(afterDual.botWriteEpoch).toBe(1);
    expect(afterDual.bodyRevision).toBe(3);

    // 4. Bot bumps epoch to 2 via engine saveDoc
    const bot = await getBotsDomain().createBot(
      {
        slug: "http-cas-bot",
        displayName: "HTTP CAS Bot",
        allowedScopes: ["docs:write"],
        allowedPathPrefixes: [],
      },
      alice.userId,
    );
    const afterBot = await getDocsDomain().docs.saveDoc(
      docId,
      { body: makeDocBody("bot-edit"), expectedBodyRevision: 3, actorBotId: bot.id },
      alice.userId,
    );
    expect(afterBot.botWriteEpoch).toBe(2);
    expect(afterBot.bodyRevision).toBe(4);

    // 5. Stale expectedBotWriteEpoch=1 -> 409 MEGA_CONFLICT
    const staleRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
        method: "POST",
        headers: aliceHeaders,
        body: JSON.stringify({ body: makeDocBody("stale"), expectedBotWriteEpoch: 1 }),
      }),
      { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
    );
    expect(staleRes.status).toBe(409);
    expect((await staleRes.json()).error.code).toBe("MEGA_CONFLICT");

    // 6. Missing expectedBotWriteEpoch when epoch > 1 -> 409 MEGA_CONFLICT
    const missingEpochRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
        method: "POST",
        headers: aliceHeaders,
        body: JSON.stringify({ body: makeDocBody("missing-epoch") }),
      }),
      { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
    );
    expect(missingEpochRes.status).toBe(409);
    expect((await missingEpochRes.json()).error.code).toBe("MEGA_CONFLICT");

    // 7. Non-body save (excerpt only) without expectedBotWriteEpoch still returns 200 and preserves epoch/revision
    const metaRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
        method: "POST",
        headers: aliceHeaders,
        body: JSON.stringify({ excerpt: "updated-excerpt" }),
      }),
      { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
    );
    expect(metaRes.status).toBe(200);
    expect((await metaRes.json()).data).toMatchObject({ botWriteEpoch: 2, bodyRevision: 4 });

    // 8. Human save with matching expectedBotWriteEpoch=2 -> 200
    const freshRes = await megaPost(
      new Request(`${ORIGIN}/api/mega/docs/${docId}/save`, {
        method: "POST",
        headers: aliceHeaders,
        body: JSON.stringify({ body: makeDocBody("human-on-e2"), expectedBotWriteEpoch: 2 }),
      }),
      { params: Promise.resolve({ segments: ["docs", docId, "save"] }) },
    );
    expect(freshRes.status).toBe(200);
    expect((await freshRes.json()).data).toMatchObject({ botWriteEpoch: 2, bodyRevision: 5 });
  }, 180_000);
});
