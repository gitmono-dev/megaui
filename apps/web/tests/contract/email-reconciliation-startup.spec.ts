import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { access } from "node:fs/promises";
import { createServer } from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { expect, it, vi } from "vitest";

import { getPool, closeDatabaseClient } from "@megaui/database";
import { register } from "@/instrumentation";
import { stopEmailReconciliation } from "@/lib/internal/idempotency-store";
import { createIsolatedPostgres } from "@megaui/database/test-support";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../../..");
const entry = "apps/web/.next/standalone/apps/web/server.js";
const host = "127.0.0.1";

async function freePort(): Promise<number> {
  const server = createServer().listen(0, host);
  await once(server, "listening");
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("No TCP port assigned");
    return address.port;
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
  }
}

async function boot(databaseUrl: string, name: string, pool: ReturnType<typeof getPool>, key: string) {
  const port = await freePort();
  const origin = `http://${host}:${port}`;
  const child = spawn(process.execPath, [entry], {
    cwd: root, stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH, NODE_ENV: "production", HOSTNAME: host, PORT: String(port),
      NEXT_TELEMETRY_DISABLED: "1", MEGAUI_APP_NAME: name, APP_BASE_URL: origin,
      BETTER_AUTH_URL: origin, BETTER_AUTH_TRUSTED_ORIGINS: origin,
      BETTER_AUTH_SECRET: randomBytes(32).toString("hex"), AUTH_MODE: "legacy", DATABASE_URL: databaseUrl,
    },
  });
  let logs = "";
  child.stdout.on("data", chunk => { logs += chunk; });
  child.stderr.on("data", chunk => { logs += chunk; });
  const exited = once(child, "exit");
  try {
    await vi.waitFor(async () => {
      expect(child.exitCode).toBeNull();
      const row = await pool.query("SELECT state FROM internal_email_idempotency WHERE idempotency_key=$1", [key]);
      expect(row.rows[0].state).toBe("blocked_reconciliation");
    }, { timeout: 45_000, interval: 100 });
    // The transition above precedes even the first health request.
    const response = await fetch(origin + "/api/livez", { signal: AbortSignal.timeout(10_000) });
    expect(response.status).toBe(200);
    expect(logs.match(/internal email reconciliation/g)).toHaveLength(1);
    expect(logs).not.toContain(key);
    expect(logs).not.toContain(databaseUrl);
  } catch (cause) {
    const unavailable = logs.includes("reconciliation unavailable");
    const scanned = logs.includes("internal email reconciliation");
    throw new Error(`Reconciliation startup failed (scanned=${scanned}, unavailable=${unavailable})`, { cause });
  } finally {
    if (child.exitCode === null && child.signalCode === null) child.kill("SIGTERM");
    try {
      await vi.waitFor(() => expect(child.exitCode ?? child.signalCode).not.toBeNull(), { timeout: 12_000 });
    } finally {
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await exited;
    }
  }
}

it("reconciles without requests or provider configuration on both production boots and deduplicates registration", async () => {
  await access(path.join(root, entry));
  const db = await createIsolatedPostgres();
  const info = vi.spyOn(console, "info").mockImplementation(() => {});
  try {
    await db.migrate();
    vi.stubEnv("DATABASE_URL", db.databaseUrl);
    vi.stubEnv("AUTH_MODE", "legacy");
    vi.stubEnv("AUTH_PROVIDER", undefined);
    vi.stubEnv("MEGAUI_SYSTEM_ADMIN_EMAILS", undefined);
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("NEXT_PHASE", "phase-production-build");
    const pool = getPool();
    for (const provider of ["resend", "smtp"]) {
      const key = randomBytes(24).toString("hex");
      await pool.query(`INSERT INTO internal_email_idempotency
        (idempotency_key, state, request_fingerprint, provider, attempt_count, first_submitted_at, lease_expires_at)
        VALUES ($1, $2, 'fp', $3, 1, now()-interval '24 hours', now()-interval '1 minute')`,
      [key, provider === "smtp" ? "in_progress" : "failed", provider]);
      await boot(db.databaseUrl, db.runId, pool, key);
    }
    const pages = () => info.mock.calls.filter(call => call[0] === "internal email reconciliation");
    await register();
    vi.stubEnv("NEXT_PHASE", undefined);
    vi.stubEnv("NEXT_RUNTIME", "edge");
    await register();
    vi.stubEnv("NEXT_RUNTIME", "nodejs");
    vi.stubEnv("AUTH_MODE", "maintenance");
    await expect(register()).rejects.toMatchObject({ code: "INVALID_AUTH_PROVIDER" });
    vi.stubEnv("AUTH_MODE", "legacy");
    expect(pages()).toHaveLength(0);
    await Promise.all([register(), register()]);
    await vi.waitFor(() => expect(pages()).toHaveLength(1), { timeout: 5_000 });
    await register();
    await stopEmailReconciliation();
    expect(pages()).toHaveLength(1);
  } finally {
    await stopEmailReconciliation();
    info.mockRestore();
    await closeDatabaseClient();
    vi.unstubAllEnvs();
    await db.destroy();
  }
}, 180_000);
