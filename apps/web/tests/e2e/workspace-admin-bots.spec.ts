// BOT-34 (DEFER-ADM-02): Real Next standalone + isolated tmpfs PG + real Chromium E2E for /workspace/admin/bots.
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

test.describe("BOT-34 /workspace/admin/bots lifecycle, 2-slot rotation & one-time dialog", () => {
  test.describe.configure({ mode: "serial" });

  let pgContainerName = "";
  let databaseUrl = "";
  let serverProc: ChildProcess | undefined;
  let baseUrl = "";
  let adminCookieValue = "";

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
    const standalonePublic = path.join(standaloneDir, "public");
    if (existsSync(path.join(webDir, "public")) && !existsSync(standalonePublic)) {
      await cp(path.join(webDir, "public"), standalonePublic, { recursive: true });
    }

    pgContainerName = `megaui-e2e-bot34-${randomUUID().replace(/-/g, "").slice(0, 10)}`;
    databaseUrl = await startIsolatedPg(pgContainerName);

    const port = await findFreePort();
    baseUrl = `http://127.0.0.1:${port}`;

    serverProc = spawn(process.execPath, [standaloneServer], {
      cwd: standaloneDir,
      stdio: ["ignore", "pipe", "pipe"],
      env: {
        ...process.env,
        NODE_ENV: "production",
        PORT: String(port),
        HOSTNAME: "127.0.0.1",
        AUTH_MODE: "legacy",
        DATABASE_URL: databaseUrl,
        BETTER_AUTH_SECRET: "bot34-e2e-secret-at-least-32-characters-long",
        BETTER_AUTH_URL: baseUrl,
        APP_BASE_URL: baseUrl,
        BETTER_AUTH_TRUSTED_ORIGINS: baseUrl,
        EMAIL_PROVIDER: "test",
        EMAIL_DEFAULT_FROM: "noreply@example.com",
        MEGAUI_APP_NAME: "megaui",
      },
    });

    await waitForHttpReady(`${baseUrl}/en/signin`);

    // Sign up admin user and grant system_admin role + session credential
    const signUpRes = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl },
      body: JSON.stringify({
        email: "admin-bot34@example.com",
        password: "bot34-admin-password-long",
        name: "Admin Bot34",
      }),
    });
    if (signUpRes.status !== 200) {
      throw new Error(`Admin sign-up failed: ${signUpRes.status}`);
    }
    const setCookie = signUpRes.headers
      .getSetCookie()
      .find((c) => c.startsWith("better-auth.session_token="));
    if (!setCookie) throw new Error("Missing session cookie from sign-up");
    adminCookieValue = setCookie.split(";", 1)[0]!.split("=").slice(1).join("=");

    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const userId = (
        await pool.query<{ id: string }>(
          `select id from "user" where email = 'admin-bot34@example.com'`,
        )
      ).rows[0]!.id;
      const sessionId = (
        await pool.query<{ id: string }>(
          `select id from "session" where user_id = $1 order by created_at desc limit 1`,
          [userId],
        )
      ).rows[0]!.id;
      await pool.query(`update "user" set role = 'system_admin' where id = $1`, [userId]);
      await pool.query(
        `insert into system_admin_session (session_id, user_id) values ($1, $2)`,
        [sessionId, userId],
      );
    } finally {
      await pool.end();
    }
  }, 120_000);

  test.afterAll(async () => {
    if (serverProc && serverProc.exitCode === null) {
      serverProc.kill("SIGTERM");
      await new Promise((r) => setTimeout(r, 500));
      if (serverProc.exitCode === null) serverProc.kill("SIGKILL");
    }
    if (pgContainerName) {
      try {
        execFileSync("docker", ["rm", "-f", pgContainerName], { stdio: "pipe" });
      } catch {
        // best-effort cleanup
      }
    }
  }, 60_000);

  test("creates bot, rotates 2-slot tokens with one-time dialog clearing, and cascades deactivation", async ({
    page,
    context,
  }) => {
    const parsedUrl = new URL(baseUrl);
    await context.addCookies([
      {
        name: "better-auth.session_token",
        value: adminCookieValue,
        domain: parsedUrl.hostname,
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);

    // 1. Navigate to /en/workspace/admin and follow nav link to /en/workspace/admin/bots
    await page.goto(`${baseUrl}/en/workspace/admin`);
    await page.getByTestId("admin-nav-bots").click();
    await expect(page).toHaveURL(`${baseUrl}/en/workspace/admin/bots`);
    await expect(page.getByTestId("admin-bots-page")).toBeVisible();

    // 2. Create bot
    await page.fill('input[name="slug"]', "e2e-orion-bot");
    await page.fill('input[name="displayName"]', "E2E Orion Bot");
    await page.fill('input[name="allowedPathPrefixes"]', "/apps/web");
    await page.getByRole("button", { name: "Create bot" }).click();

    const botCard = page.locator('[data-bot-slug="e2e-orion-bot"]');
    await expect(botCard).toBeVisible();
    const botId = (await botCard.getAttribute("data-bot-id"))!;
    expect(botId).toMatch(/^bot_/);

    // 3. Open tokens panel and issue slot 1
    await page.getByTestId(`manage-tokens-btn-${botId}`).click();
    await expect(page.getByTestId(`bot-tokens-panel-${botId}`)).toBeVisible();
    await expect(page.getByTestId(`bot-token-slots-${botId}`)).toHaveText("(0/2)");

    await page.getByTestId(`issue-token-btn-${botId}`).click();
    const dialog = page.getByTestId("bot-token-once-dialog");
    await expect(dialog).toBeVisible();
    const secret1 = (await page.getByTestId("bot-token-plaintext").textContent())!.trim();
    expect(secret1.startsWith("mbot_")).toBe(true);

    // Zero persistence in localStorage, sessionStorage, or URL
    const storageCheck = await page.evaluate((tok) => {
      return {
        inLocal: JSON.stringify(window.localStorage).includes(tok),
        inSession: JSON.stringify(window.sessionStorage).includes(tok),
        inHref: window.location.href.includes(tok),
      };
    }, secret1);
    expect(storageCheck).toEqual({ inLocal: false, inSession: false, inHref: false });

    // Close dialog clears plaintext from DOM
    await page.getByTestId("bot-token-once-close-btn").click();
    await expect(dialog).toBeHidden();
    await expect(page.locator("body")).not.toContainText(secret1);
    await expect(page.getByTestId(`bot-token-slots-${botId}`)).toHaveText("(1/2)");

    // 4. Issue slot 2 -> reaches 2/2 limit and disables issue button
    await page.getByTestId(`issue-token-btn-${botId}`).click();
    await expect(dialog).toBeVisible();
    await page.getByTestId("bot-token-once-close-btn").click();
    await expect(dialog).toBeHidden();

    await expect(page.getByTestId(`bot-token-slots-${botId}`)).toHaveText("(2/2)");
    await expect(page.getByTestId(`issue-token-btn-${botId}`)).toBeDisabled();
    await expect(page.getByTestId(`slots-full-hint-${botId}`)).toBeVisible();

    // Reloading never reveals previous plaintext token
    await page.reload();
    await page.getByTestId(`manage-tokens-btn-${botId}`).click();
    await expect(page.locator("body")).not.toContainText(secret1);
    await expect(page.getByTestId(`bot-token-slots-${botId}`)).toHaveText("(2/2)");

    // 5. Revoke one slot -> frees slot to (1/2) and re-enables issue button
    const firstRevokeBtn = botCard.locator('[data-testid^="revoke-token-btn-"]').first();
    const firstTokenId = (await firstRevokeBtn.getAttribute("data-testid"))!.replace(
      "revoke-token-btn-",
      "",
    );
    await firstRevokeBtn.click();
    await page.getByTestId(`confirm-revoke-token-${firstTokenId}`).click();
    await expect(page.getByTestId(`bot-token-slots-${botId}`)).toHaveText("(1/2)");
    await expect(page.getByTestId(`issue-token-btn-${botId}`)).toBeEnabled();

    // 6. Deactivate bot with confirmation -> status becomes Disabled and active token cascades to 0/2
    await botCard.getByRole("button", { name: "Deactivate" }).click();
    await expect(page.getByTestId(`deactivate-confirm-${botId}`)).toBeVisible();
    await botCard.getByRole("button", { name: "Confirm deactivate" }).click();

    await expect(page.getByTestId(`bot-status-${botId}`)).toHaveText("Disabled");
    await expect(page.getByTestId(`bot-token-slots-${botId}`)).toHaveText("(0/2)");
    await expect(page.getByTestId(`issue-token-btn-${botId}`)).toBeDisabled();
  });
});
