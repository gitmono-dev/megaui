// BOT-14: Real Next standalone + isolated tmpfs PG + real Chromium E2E for Docs dual-principal Bot attribution.
import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { randomUUID } from "node:crypto";
import { existsSync } from "node:fs";
import { cp } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { expect, test } from "@playwright/test";
import { Pool } from "pg";

async function findFreePort(): Promise<number> {
  return new Promise((resolve, reject) => {
    const srv = createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const addr = srv.address();
      if (!addr || typeof addr === "string") {
        srv.close(() => reject(new Error("failed to allocate free port")));
        return;
      }
      const { port } = addr;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

async function waitForHttpReady(url: string, timeoutMs = 45_000): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.status < 500) return;
    } catch {
      // retry until ready
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Next standalone server did not become ready at ${url}`);
}

async function startIsolatedPg(containerName: string): Promise<string> {
  execFileSync(
    "docker",
    [
      "run",
      "-d",
      "--name",
      containerName,
      "--tmpfs",
      "/var/lib/postgresql/data:rw,size=512m",
      "-e",
      "POSTGRES_USER=megaui",
      "-e",
      "POSTGRES_PASSWORD=megaui",
      "-e",
      "POSTGRES_DB=website",
      "-p",
      "127.0.0.1::5432",
      "postgres:16",
    ],
    { stdio: "pipe" },
  );

  const port = execFileSync(
    "docker",
    [
      "inspect",
      "--format",
      '{{(index (index .NetworkSettings.Ports "5432/tcp") 0).HostPort}}',
      containerName,
    ],
    { encoding: "utf8" },
  ).trim();

  for (let i = 0; i < 40; i++) {
    try {
      execFileSync(
        "docker",
        ["exec", containerName, "pg_isready", "-U", "megaui", "-d", "website"],
        { stdio: "pipe" },
      );
      break;
    } catch {
      await new Promise((r) => setTimeout(r, 250));
    }
  }

  const databaseUrl = `postgres://megaui:megaui@127.0.0.1:${port}/website`;
  execFileSync("pnpm", ["--filter", "@megaui/database", "run", "db:migrate"], {
    cwd: process.cwd(),
    env: { ...process.env, DATABASE_URL: databaseUrl },
    stdio: "pipe",
  });
  return databaseUrl;
}

function makeDocBody(text: string): string {
  return JSON.stringify({
    root: {
      type: "root",
      version: 1,
      children: [
        {
          type: "mega-block",
          blockId: "bot14e2eblk1",
          variant: "text",
          version: 1,
          children: [{ type: "text", text, version: 1 }],
        },
      ],
    },
  });
}

test.describe("BOT-14 Docs dual-principal Bot attribution E2E", () => {
  test.describe.configure({ mode: "serial" });

  let pgContainerName = "";
  let databaseUrl = "";
  let serverProc: ChildProcess | undefined;
  let baseUrl = "";
  let cookieHeader = "";
  let cookieName = "better-auth.session_token";
  let cookieValue = "";

  test.beforeAll(async () => {
    const webDir = path.resolve(process.cwd(), "apps/web");
    const standaloneDir = path.join(webDir, ".next/standalone/apps/web");
    const standaloneServer = path.join(standaloneDir, "server.js");
    if (!existsSync(standaloneServer)) {
      throw new Error(
        `Standalone build missing at ${standaloneServer}. Run 'pnpm turbo run build --filter=@megaui/web' first.`,
      );
    }
    const standaloneStatic = path.join(standaloneDir, ".next/static");
    if (!existsSync(standaloneStatic)) {
      await cp(path.join(webDir, ".next/static"), standaloneStatic, { recursive: true });
    }
    const standalonePublic = path.join(webDir, "public");
    if (existsSync(standalonePublic) && !existsSync(path.join(standaloneDir, "public"))) {
      await cp(standalonePublic, path.join(standaloneDir, "public"), { recursive: true });
    }

    pgContainerName = `megaui-e2e-bot14-${randomUUID().slice(0, 8)}`;
    databaseUrl = await startIsolatedPg(pgContainerName);

    const port = await findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;
    serverProc = spawn(process.execPath, [standaloneServer], {
      cwd: standaloneDir,
      env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(port),
        HOSTNAME: "127.0.0.1",
        AUTH_MODE: "legacy",
        DATABASE_URL: databaseUrl,
        BETTER_AUTH_SECRET: "bot14-e2e-secret-at-least-32-characters-long",
        BETTER_AUTH_URL: baseUrl,
        APP_BASE_URL: baseUrl,
        BETTER_AUTH_TRUSTED_ORIGINS: baseUrl,
        EMAIL_PROVIDER: "test",
        EMAIL_DEFAULT_FROM: "noreply@example.com",
        MEGAUI_APP_NAME: "megaui",
        MEGA_COLLAB_INTERNAL_URL: "",
        MEGA_COLLAB_INTERNAL_TOKEN: "",
      },
      stdio: "pipe",
    });

    await waitForHttpReady(`${baseUrl}/en/signin`);

    // Sign up human user & promote to admin so we can create a Bot through real HTTP BFF
    const signUpRes = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: baseUrl },
      body: JSON.stringify({
        email: "alice-bot14@example.com",
        password: "Bot14Password!123",
        name: "Alice Bot14",
      }),
    });
    expect(signUpRes.status).toBe(200);
    const setCookies = signUpRes.headers.getSetCookie();
    const sessionCookie = setCookies.find((c) => c.includes("session_token="));
    expect(sessionCookie).toBeTruthy();
    const pair = sessionCookie!.split(";")[0]!;
    const eqIdx = pair.indexOf("=");
    cookieName = pair.slice(0, eqIdx);
    cookieValue = pair.slice(eqIdx + 1);
    cookieHeader = pair;

    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const userId = (
        await pool.query<{ id: string }>(
          `SELECT id FROM "user" WHERE email = 'alice-bot14@example.com'`,
        )
      ).rows[0]!.id;
      const sessionId = (
        await pool.query<{ id: string }>(
          `SELECT id FROM "session" WHERE user_id = $1 ORDER BY created_at DESC LIMIT 1`,
          [userId],
        )
      ).rows[0]!.id;
      await pool.query(`UPDATE "user" SET role = 'system_admin' WHERE id = $1`, [userId]);
      await pool.query(
        `INSERT INTO system_admin_session (session_id, user_id) VALUES ($1, $2)`,
        [sessionId, userId],
      );
    } finally {
      await pool.end();
    }
  }, 120_000);

  test.afterAll(async () => {
    if (serverProc && !serverProc.killed) {
      serverProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 300));
      if (!serverProc.killed) serverProc.kill("SIGKILL");
    }
    if (pgContainerName) {
      try {
        execFileSync("docker", ["rm", "-f", pgContainerName], { stdio: "pipe" });
      } catch {
        // already removed
      }
    }
  });

  test("shows Bot attribution after Bot create/edit and hides current badge after human edit while keeping historical version Bot attribution", async ({
    page,
  }) => {
    // 1. Create Bot + issue Token via real Admin BFF
    const createBotRes = await fetch(`${baseUrl}/api/mega/system-admin/bots`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: cookieHeader,
        origin: baseUrl,
      },
      body: JSON.stringify({
        slug: "doc-helper-bot",
        displayName: "Doc Helper Bot",
        allowedScopes: ["docs:write"],
        allowedPathPrefixes: [],
      }),
    });
    expect(createBotRes.ok).toBe(true);
    const botId = ((await createBotRes.json()) as { data: { bot: { id: string } } }).data.bot.id;

    const tokRes = await fetch(`${baseUrl}/api/mega/system-admin/bots/${botId}/tokens`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: cookieHeader,
        origin: baseUrl,
      },
      body: JSON.stringify({ label: "e2e" }),
    });
    expect(tokRes.ok).toBe(true);
    const botToken = ((await tokRes.json()) as { data: { plaintextToken: string } }).data
      .plaintextToken;

    // 2. Issue short-lived User Grant via real Grant BFF
    const grantRes = await fetch(`${baseUrl}/api/mega/bot-grants`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: cookieHeader,
        origin: baseUrl,
      },
      body: JSON.stringify({
        botId,
        scopes: ["docs:write"],
        pathPrefixes: [],
        ttlSeconds: 1800,
      }),
    });
    expect(grantRes.ok).toBe(true);
    const grantToken = ((await grantRes.json()) as { data: { plaintextGrant: string } }).data
      .plaintextGrant;

    // 3. Bot creates doc (v1) and edits doc (v2) via real Bot API
    const botHeaders = {
      Authorization: `Bearer ${botToken}`,
      "X-Mega-Bot-Grant": grantToken,
      "Content-Type": "application/json",
    };
    const createDocRes = await fetch(`${baseUrl}/api/mega/bot/v1/docs`, {
      method: "POST",
      headers: botHeaders,
      body: JSON.stringify({
        title: "Bot14 E2E Attributed Doc",
        body: makeDocBody("Initial content from Bot"),
      }),
    });
    expect(createDocRes.status).toBe(201);
    const docId = ((await createDocRes.json()) as { data: { id: string } }).data.id;

    const editDocRes = await fetch(`${baseUrl}/api/mega/bot/v1/docs/${docId}`, {
      method: "PUT",
      headers: botHeaders,
      body: JSON.stringify({
        body: makeDocBody("Updated content from Bot"),
        expectedBodyRevision: 1,
      }),
    });
    expect(editDocRes.status).toBe(200);
    const editJson = (await editDocRes.json()) as {
      data: { botWriteEpoch: number; bodyRevision: number };
    };
    expect(editJson.data.botWriteEpoch).toBe(2);

    // 4. Open doc page in real Chromium as human delegator
    const urlObj = new URL(baseUrl);
    await page.context().addCookies([
      {
        name: cookieName,
        value: cookieValue,
        domain: urlObj.hostname,
        path: "/",
      },
    ]);

    await page.goto(`${baseUrl}/en/workspace/docs/${docId}`, { waitUntil: "networkidle" });

    const currentBadge = page.locator(
      '[data-mega-docs="current-bot-attribution"] [data-testid="bot-attribution-badge"]',
    );
    await expect(currentBadge).toBeVisible({ timeout: 15_000 });
    await expect(currentBadge).toContainText("Doc Helper Bot");
    await expect(currentBadge).toContainText("Alice Bot14");

    const versionBadges = page.locator(
      '[data-mega-docs="version-bot-attribution"] [data-testid="bot-attribution-badge"]',
    );
    await expect(versionBadges).toHaveCount(2);
    await expect(versionBadges.first()).toContainText("Doc Helper Bot");

    // 5. Human edits the doc with expectedBotWriteEpoch=2 -> resets mega_docs.actor_bot_id = NULL, creates v3 human version
    const humanSaveRes = await fetch(`${baseUrl}/api/mega/docs/${docId}/save`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: cookieHeader,
        origin: baseUrl,
      },
      body: JSON.stringify({
        body: makeDocBody("Human follow-up edit"),
        summary: "Human follow-up",
        expectedBotWriteEpoch: 2,
      }),
    });
    expect(humanSaveRes.status).toBe(200);

    // 6. Reload doc page -> current doc Bot badge is hidden, historical Bot versions (v1 & v2) remain visible!
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.locator('[data-mega-docs="sidebar"]')).toBeVisible({ timeout: 15_000 });
    await expect(page.locator('[data-mega-docs="current-bot-attribution"]')).toHaveCount(0);
    await expect(versionBadges).toHaveCount(2);
    await expect(page.locator('[data-mega-docs="version-bot-attribution"][data-version="2"]')).toBeVisible();
    await expect(page.locator('[data-mega-docs="version-bot-attribution"][data-version="1"]')).toBeVisible();
    await expect(page.locator('[data-mega-docs="version-bot-attribution"][data-version="3"]')).toHaveCount(0);
  });
});
