// BOT-35: Real Next standalone + isolated tmpfs PG + real Chromium E2E for /workspace/settings?section=bot-grants.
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

test.describe("BOT-35 /workspace/settings?section=bot-grants sync grant issuance & revocation", () => {
  test.describe.configure({ mode: "serial" });

  let pgContainerName = "";
  let databaseUrl = "";
  let serverProc: ChildProcess | undefined;
  let baseUrl = "";
  let userCookieValue = "";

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

    pgContainerName = `megaui-e2e-bot35-${randomUUID().replace(/-/g, "").slice(0, 10)}`;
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
        BETTER_AUTH_SECRET: "bot35-e2e-secret-at-least-32-characters-long",
        BETTER_AUTH_URL: baseUrl,
        APP_BASE_URL: baseUrl,
        BETTER_AUTH_TRUSTED_ORIGINS: baseUrl,
        EMAIL_PROVIDER: "test",
        EMAIL_DEFAULT_FROM: "noreply@example.com",
        MEGAUI_APP_NAME: "megaui",
      },
    });

    await waitForHttpReady(`${baseUrl}/en/signin`);

    // Sign up regular user (no admin role needed!)
    const signUpRes = await fetch(`${baseUrl}/api/auth/sign-up/email`, {
      method: "POST",
      headers: { "content-type": "application/json", origin: baseUrl },
      body: JSON.stringify({
        email: "user-bot35@example.com",
        password: "bot35-user-password-long",
        name: "User Bot35",
      }),
    });
    if (signUpRes.status !== 200) {
      throw new Error(`User sign-up failed: ${signUpRes.status}`);
    }
    const setCookie = signUpRes.headers
      .getSetCookie()
      .find((c) => c.startsWith("better-auth.session_token="));
    if (!setCookie) throw new Error("Missing session cookie");
    userCookieValue = setCookie.split(";", 1)[0]!.split("=").slice(1).join("=");

    // Seed one active bot directly in isolated PG
    const pool = new Pool({ connectionString: databaseUrl });
    try {
      const userId = (
        await pool.query<{ id: string }>(
          `select id from "user" where email = 'user-bot35@example.com'`,
        )
      ).rows[0]!.id;
      await pool.query(
        `insert into mega_bots (id, slug, display_name, description, status, allowed_scopes, allowed_path_prefixes, created_by)
         values ($1, $2, $3, $4, 'active', $5::jsonb, $6::jsonb, $7)`,
        [
          "bot_e2e_grant_target",
          "e2e-grant-bot",
          "E2E Grant Bot",
          "Bot for grant E2E",
          JSON.stringify(["code:read", "docs:write"]),
          JSON.stringify(["/apps/web"]),
          userId,
        ],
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

  test("issues short-lived grant with one-time secret + countdown, hides bot tokens, clears on close, and revokes in one click", async ({
    page,
    context,
  }) => {
    const parsedUrl = new URL(baseUrl);
    await context.addCookies([
      {
        name: "better-auth.session_token",
        value: userCookieValue,
        domain: parsedUrl.hostname,
        path: "/",
        httpOnly: true,
        sameSite: "Lax",
      },
    ]);

    await page.goto(`${baseUrl}/en/workspace/settings?section=bot-grants`);
    await expect(page.getByTestId("bot-grants-section")).toBeVisible();

    // Open grant issuance dialog
    await page.getByTestId("open-issue-grant-btn").click();
    await expect(page.getByTestId("bot-grant-dialog")).toBeVisible();
    await expect(page.locator('input[name="ttlSeconds"]')).toHaveValue("1800");

    await page.fill('input[name="grantLabel"]', "E2E review session");
    await page.getByTestId("bot-grant-submit-btn").click();

    // One-time secret + countdown shown; zero mbot_ exposure
    await expect(page.getByTestId("bot-grant-once-view")).toBeVisible();
    const secret = (await page.getByTestId("bot-grant-plaintext").textContent())!.trim();
    expect(secret.startsWith("mgrant_")).toBe(true);
    await expect(page.getByTestId("bot-grant-countdown")).toContainText(/\d{2}:\d{2}:\d{2}/);
    await expect(page.locator("body")).not.toContainText("mbot_");

    // Close clears secret from DOM
    await page.getByTestId("bot-grant-close-btn").click();
    await expect(page.getByTestId("bot-grant-dialog")).toBeHidden();
    await expect(page.locator("body")).not.toContainText(secret);

    // Grant appears in list as Active; reload never reveals plaintext
    const listItem = page.locator('[data-testid="bot-grants-list"] li').first();
    await expect(listItem).toBeVisible();
    const grantId = (await listItem.getAttribute("data-grant-id"))!;
    await expect(page.getByTestId(`grant-status-${grantId}`)).toHaveText("Active");

    await page.reload();
    await expect(page.getByTestId("bot-grants-section")).toBeVisible();
    await expect(page.locator("body")).not.toContainText(secret);

    // One-click revoke transitions status to Revoked
    await page.getByTestId(`revoke-grant-btn-${grantId}`).click();
    await expect(page.getByTestId(`grant-status-${grantId}`)).toHaveText("Revoked");
  });
});
