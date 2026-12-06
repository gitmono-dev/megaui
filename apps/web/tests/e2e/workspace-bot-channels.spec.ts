// BOT-39: Real Next standalone + isolated tmpfs PG + real Chromium E2E for Channels dual-principal Bot attribution & non-collapsing grouping.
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

test.describe("BOT-39 Channels dual-principal Bot attribution & non-collapsing grouping E2E", () => {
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

    pgContainerName = `megaui-e2e-bot39-${randomUUID().slice(0, 8)}`;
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
        BETTER_AUTH_SECRET: "bot39-e2e-secret-at-least-32-characters-long",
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

    const signUpRes = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "Content-Type": "application/json", origin: baseUrl },
      body: JSON.stringify({
        email: "alice-bot39@example.com",
        password: "Bot39Password!123",
        name: "Alice Bot39",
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
          `SELECT id FROM "user" WHERE email = 'alice-bot39@example.com'`,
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

  test("renders dual-principal BotAttributionBadge and prevents collapsing when Bot posts right after its human delegator", async ({
    page,
  }) => {
    // 1. Create Bot + Token + Grant with channels:write
    const createBotRes = await fetch(`${baseUrl}/api/mega/system-admin/bots`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: cookieHeader,
        origin: baseUrl,
      },
      body: JSON.stringify({
        slug: "channel-ops-bot",
        displayName: "Channel Ops Bot",
        allowedScopes: ["channels:write"],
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

    const grantRes = await fetch(`${baseUrl}/api/mega/bot-grants`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: cookieHeader,
        origin: baseUrl,
      },
      body: JSON.stringify({
        botId,
        scopes: ["channels:write"],
        pathPrefixes: [],
        ttlSeconds: 1800,
      }),
    });
    expect(grantRes.ok).toBe(true);
    const grantToken = ((await grantRes.json()) as { data: { plaintextGrant: string } }).data
      .plaintextGrant;

    const botHeaders = {
      Authorization: `Bearer ${botToken}`,
      "X-Mega-Bot-Grant": grantToken,
      "Content-Type": "application/json",
    };

    // 2. Bot creates a new public channel
    const createChRes = await fetch(`${baseUrl}/api/mega/bot/v1/channels`, {
      method: "POST",
      headers: botHeaders,
      body: JSON.stringify({ name: "bot39-live-room", type: "public" }),
    });
    expect(createChRes.status).toBe(201);
    const channelId = ((await createChRes.json()) as { data: { id: string } }).data.id;

    // 3. Human sends a direct message in that channel
    const humanMsgRes = await fetch(`${baseUrl}/api/mega/channels/${channelId}/messages`, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        cookie: cookieHeader,
        origin: baseUrl,
      },
      body: JSON.stringify({ body: "Human delegator announcement" }),
    });
    expect(humanMsgRes.ok).toBe(true);
    const humanMsgId = ((await humanMsgRes.json()) as { data: { id: string } }).data.id;

    // 4. Bot immediately posts right after its delegator
    const botMsgRes = await fetch(`${baseUrl}/api/mega/bot/v1/channels/${channelId}/messages`, {
      method: "POST",
      headers: botHeaders,
      body: JSON.stringify({ text: "Automated follow-up from Channel Ops Bot" }),
    });
    expect(botMsgRes.status).toBe(201);
    const botMsgId = ((await botMsgRes.json()) as { data: { id: string } }).data.id;

    // 5. Open channel page in real Chromium
    const urlObj = new URL(baseUrl);
    await page.context().addCookies([
      {
        name: cookieName,
        value: cookieValue,
        domain: urlObj.hostname,
        path: "/",
      },
    ]);

    await page.goto(`${baseUrl}/en/workspace/channels/${encodeURIComponent(channelId)}`, {
      waitUntil: "networkidle",
    });

    const humanCard = page.locator(`[data-slot="chat-message"][data-message-id="${humanMsgId}"]`);
    const botCard = page.locator(`[data-slot="chat-message"][data-message-id="${botMsgId}"]`);

    await expect(humanCard).toBeVisible({ timeout: 15_000 });
    await expect(botCard).toBeVisible({ timeout: 15_000 });

    // Human message: ungrouped, zero Bot badge
    await expect(humanCard).toHaveAttribute("data-message-grouped", "false");
    await expect(humanCard.locator('[data-testid="bot-attribution-badge"]')).toHaveCount(0);

    // Bot message right after same delegator: NOT collapsed (grouped="false") AND displays full dual-principal badge!
    await expect(botCard).toHaveAttribute("data-message-grouped", "false");
    const badge = botCard.locator('[data-testid="bot-attribution-badge"]');
    await expect(badge).toBeVisible();
    await expect(badge).toContainText("Channel Ops Bot");
    await expect(badge).toContainText("Alice Bot39");
  });
});
