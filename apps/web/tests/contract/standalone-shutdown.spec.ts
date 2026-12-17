import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { once } from "node:events";
import { access } from "node:fs/promises";
import { connect, createServer } from "node:net";
import path from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { fileURLToPath } from "node:url";
import { expect, it } from "vitest";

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

async function databaseRefused(port: number): Promise<void> {
  const socket = connect({ host, port });
  try {
    await expect(once(socket, "connect", { signal: AbortSignal.timeout(5_000) }))
      .rejects.toMatchObject({ code: "ECONNREFUSED" });
  } finally {
    socket.destroy();
  }
}

function signalGroup(pid: number, signal: 0 | "SIGKILL"): boolean {
  try {
    process.kill(-pid, signal);
    return true;
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ESRCH") return false;
    throw error;
  }
}

it("keeps standalone live during a PostgreSQL outage and drains on SIGTERM", async () => {
  await access(path.join(root, entry));
  const db = await createIsolatedPostgres();
  let cleanup: Promise<void> | undefined;
  try {
    await db.migrate();
    const port = await freePort();
    const origin = `http://${host}:${port}`;
    const child = spawn(process.execPath, [entry], {
      cwd: root,
      detached: true,
      stdio: "ignore",
      env: {
        PATH: process.env.PATH,
        HOSTNAME: host,
        PORT: String(port),
        NODE_ENV: "production",
        NEXT_TELEMETRY_DISABLED: "1",
        MEGAUI_APP_NAME: db.runId,
        APP_BASE_URL: origin,
        BETTER_AUTH_URL: origin,
        BETTER_AUTH_TRUSTED_ORIGINS: origin,
        BETTER_AUTH_SECRET: randomBytes(32).toString("hex"),
        AUTH_MODE: "legacy",
        DATABASE_URL: db.databaseUrl,
      },
    });
    const exit = once(child, "exit").then(([code, signal]) => ({ code, signal, at: performance.now() }));
    const pid = child.pid;
    if (!pid) throw new Error("No standalone PID", { cause: await exit });
    let groupGone = false;
    const probe = (route: "health" | "livez", method: "GET" | "HEAD") =>
      fetch(origin + "/api/" + route, { method, redirect: "error", signal: AbortSignal.timeout(10_000) });
    try {
      expect(path.basename(child.spawnfile)).toBe("node");
      expect(child.spawnargs).toEqual([process.execPath, entry]);
      process.stdout.write("V03 node " + entry + " PID " + pid + "\n");

      const deadline = performance.now() + 60_000;
      for (;;) {
        if (child.exitCode !== null || child.signalCode !== null) throw new Error("Standalone exited during startup");
        if (performance.now() >= deadline) throw new Error("Standalone did not start");
        const ready = await probe("livez", "GET").catch(() => undefined);
        if (ready) {
          expect(ready.status).toBe(200);
          expect(await ready.json()).toMatchObject({ application: db.runId, status: "alive" });
          break;
        }
        await delay(100);
      }

      const online = await probe("health", "GET");
      expect(online.status).toBe(200);
      expect(await online.json()).toMatchObject({ application: db.runId, status: "healthy" });
      expect((await probe("health", "HEAD")).status).toBe(200);

      cleanup = db.destroy();
      await cleanup;
      await databaseRefused(Number(new URL(db.databaseUrl).port));
      for (let round = 0; round < 3; round++) {
        const failed = await probe("health", "GET");
        expect(failed.status).toBe(503);
        expect(await failed.json()).toMatchObject({ application: db.runId, status: "unhealthy" });
        expect((await probe("health", "HEAD")).status).toBe(503);
        const alive = await probe("livez", "GET");
        expect(alive.status).toBe(200);
        expect(await alive.json()).toMatchObject({ application: db.runId, status: "alive" });
        expect((await probe("livez", "HEAD")).status).toBe(200);
        await delay(150);
      }

      const start = performance.now();
      expect(child.kill("SIGTERM")).toBe(true);
      const result = await Promise.race([exit, delay(10_000, null, { ref: false })]);
      if (!result) throw new Error("Standalone exceeded the 10s shutdown budget");
      const { at, ...status } = result;
      expect(at - start).toBeLessThan(10_000);
      expect(status).toEqual({ code: 143, signal: null });
      expect(signalGroup(pid, 0)).toBe(false);
      groupGone = true;
      process.stdout.write("V04 ESRCH for PGID " + pid + " after exit 143 in " + Math.ceil(at - start) + "ms\n");
    } finally {
      if (!groupGone && signalGroup(pid, "SIGKILL")) {
        await exit;
        await expect.poll(() => signalGroup(pid, 0), { timeout: 5_000 }).toBe(false);
      }
    }
  } finally {
    await (cleanup ?? db.destroy());
  }
}, 300_000);
