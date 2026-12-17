import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer, type Socket } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";

import { Client } from "pg";
import { afterAll, afterEach, beforeAll, expect, it } from "vitest";

import { createIsolatedPostgres, readJournalTags, type IsolatedPostgres } from "./test-support/isolated-pg";

const root = fileURLToPath(new URL("../", import.meta.url));
const entry = join(root, "src/migrate-locked.ts");
const children = new Set<ReturnType<typeof launch>>();
const directories = new Set<string>();
let fixture: IsolatedPostgres;

beforeAll(async () => {
  fixture = await createIsolatedPostgres();
});

afterEach(async () => {
  for (const child of children) child.process.kill("SIGKILL");
  await Promise.all([...children].map((child) => child.done));
  for (const dir of directories) rmSync(dir, { recursive: true, force: true });
  directories.clear();
});

afterAll(async () => {
  await fixture?.destroy();
});

function launch(url: string | undefined, env: Record<string, string> = {}, script = entry) {
  const child = spawn(process.execPath, ["--import", "tsx", script], {
    cwd: root,
    stdio: ["ignore", "pipe", "pipe"],
    env: { PATH: process.env.PATH, DATABASE_URL: url, ...env },
    timeout: 60_000,
    killSignal: "SIGKILL",
  });
  let stdout = "";
  let stderr = "";
  child.stdout.on("data", (data) => { stdout += data; });
  child.stderr.on("data", (data) => { stderr += data; });
  const done = new Promise<{ code: number | null; signal: string | null; stdout: string; stderr: string }>((resolve, reject) => {
    child.once("error", reject);
    child.once("close", (code, signal) => resolve({ code, signal, stdout, stderr }));
  });
  const running = { process: child, done };
  children.add(running);
  done.then(() => children.delete(running), () => children.delete(running));
  return running;
}

function variant(needle: string, replacement: string) {
  const dir = mkdtempSync(join(tmpdir(), "megaui-migration-"));
  directories.add(dir);
  symlinkSync(join(root, "node_modules"), join(dir, "node_modules"), "dir");
  symlinkSync(join(root, "drizzle"), join(dir, "drizzle"), "dir");
  const script = join(dir, "src", "migrate-locked.ts");
  const source = readFileSync(entry, "utf8");
  expect(source.split(needle)).toHaveLength(2);
  writeFileSync(join(dir, "package.json"), '{"type":"module"}');
  mkdirSync(join(dir, "src"));
  writeFileSync(script, source.replace(needle, replacement));
  return script;
}

async function session(url: string, run: (client: Client) => Promise<void>) {
  const client = new Client({ connectionString: url });
  try {
    await client.connect();
    await run(client);
  } finally {
    await client.end();
  }
}

function target(name: string, app: string) {
  const url = new URL(fixture.databaseUrl);
  url.pathname = "/" + encodeURIComponent(name);
  url.searchParams.set("application_name", app);
  return url.href;
}

async function waitLocks(db: Client, name: string, apps: string[], granted: boolean) {
  await expect.poll(async () => {
    const locks = await db.query(
      `SELECT a.application_name FROM pg_locks l JOIN pg_stat_activity a ON l.pid = a.pid
       WHERE l.locktype = 'advisory' AND l.classid = 730194 AND l.objsubid = 2
         AND l.objid = (hashtext($1) & 2147483647)::oid AND a.datname = current_database()
         AND a.application_name = ANY($2) AND l.granted = $3 ORDER BY 1`,
      [name, apps, granted],
    );
    return locks.rows.map((row) => row.application_name);
  }, { interval: 100, timeout: 15_000 }).toEqual(apps);
}

const success = { code: 0, signal: null, stdout: "", stderr: "" };
const failed = { code: 1, signal: null, stdout: "", stderr: "migration_failed\n" };
const lock = "SELECT pg_advisory_lock(730194, hashtext($1) & 2147483647)";

it("queues two full cold starts on the maintenance lock and migrates a quoted database once", async () => {
  const name = 'megaui-kui03-"q"';
  await session(fixture.adminUrl, async (db) => {
    await db.query(lock, [name]);
    const a = launch(target(name, "cold-a"));
    const b = launch(target(name, "cold-b"), { DATABASE_ADMIN_URL: fixture.adminUrl });
    await waitLocks(db, name, ["cold-a", "cold-b"], false);
    await db.query("SELECT pg_advisory_unlock_all()");
    expect(await a.done).toEqual(success);
    expect(await b.done).toEqual(success);
    await session(target(name, "verify"), async (targetDb) => {
      const result = await targetDb.query("SELECT count(*)::int AS n FROM drizzle.__drizzle_migrations");
      expect(result.rows[0].n).toBe(readJournalTags().length);
    });
  });
}, 60_000);

it("requires explicit admin connectivity even for an existing target and detects skipping it", async () => {
  const admin = { DATABASE_ADMIN_URL: "postgres://synthetic:never-print@127.0.0.1:1/postgres" };
  const expected = { ...failed, stderr: "migration_admin_connect_failed\n" };
  expect(await launch(fixture.databaseUrl, admin).done).toEqual(expected);
  expect(await launch(fixture.databaseUrl, {
    DATABASE_ADMIN_URL: admin.DATABASE_ADMIN_URL + "?sslmode=require",
  }).done).toEqual(expected);
  const bypass = variant("if (adminUrl !== undefined)", "if (false)");
  const result = await launch(fixture.databaseUrl, admin, bypass).done;
  expect(result).toEqual(success);
  expect(result).not.toEqual(expected);
}, 30_000);

it("bounds an unresponsive maintenance connection to ten seconds", async () => {
  const sockets = new Set<Socket>();
  const server = createServer((socket) => sockets.add(socket));
  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", resolve);
  });
  try {
    const address = server.address();
    if (!address || typeof address === "string") throw new Error("Expected a loopback TCP port");
    const started = Date.now();
    const result = await launch(fixture.databaseUrl, {
      DATABASE_ADMIN_URL: `postgres://synthetic:never-print@127.0.0.1:${address.port}/postgres`,
    }).done;
    expect(sockets.size).toBe(1);
    expect(result).toEqual({ ...failed, stderr: "migration_admin_connect_failed\n" });
    expect(Date.now() - started).toBeGreaterThanOrEqual(10_000);
    expect(Date.now() - started).toBeLessThan(20_000);
  } finally {
    for (const socket of sockets) socket.destroy();
    await new Promise<void>((resolve) => server.close(() => resolve()));
  }
}, 30_000);

it.each(["42P04", "23505", "42501"])("only tolerates safe CREATE races (%s) and checks connectivity", async (code) => {
  const create = "await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);";
  const script = variant(create, create + ` throw Object.assign(new Error("simulated race"), { code: "${code}" });`);
  const env = { DATABASE_ADMIN_URL: fixture.adminUrl };
  expect(await launch(target("race-" + code, "race"), env, script).done).toEqual(code === "42501" ? failed : success);
  if (code === "42P04") {
    const missing = variant(create, 'throw Object.assign(new Error("no database"), { code: "42P04" });');
    expect(await launch(target("missing-race", "missing"), env, missing).done).toEqual(failed);
  }
}, 30_000);

it("resets the timeout on both pinned sessions before catalog lookup and Drizzle DDL", async () => {
  const reset = 'await client.query("RESET lock_timeout");';
  const script = variant(reset, reset + `
    if ((await client.query("SHOW lock_timeout")).rows[0].lock_timeout !== "0") throw new Error("not reset");`);
  expect(await launch(target("reset-check", "reset"), { DATABASE_ADMIN_URL: fixture.adminUrl }, script).done).toEqual(success);
  const source = readFileSync(entry, "utf8");
  expect(source).toContain(lock);
  expect(source).toContain("SELECT 1 FROM pg_database WHERE datname = $1");
  expect(source).toMatch(/pg_advisory_lock[^;]+;\s*try \{\s*await client.query\("RESET lock_timeout"\);\s*await work\(\)/);
}, 30_000);

it("recovers the target lock after killing the pinned migration process", async () => {
  await fixture.migrate();
  await session(fixture.databaseUrl, async (db) => {
    await db.query("BEGIN");
    await db.query("LOCK TABLE drizzle.__drizzle_migrations IN ACCESS EXCLUSIVE MODE");
    const a = launch(fixture.databaseUrl, { PGAPPNAME: "holder" });
    await session(fixture.databaseUrl, async (observer) => {
      await waitLocks(observer, fixture.databaseName, ["holder"], true);
      const b = launch(target(fixture.databaseName, "next"));
      await waitLocks(observer, fixture.databaseName, ["next"], false);
      a.process.kill("SIGKILL");
      expect((await a.done).signal).toBe("SIGKILL");
      await db.query("ROLLBACK");
      expect(await b.done).toEqual(success);
    });
  });
}, 60_000);

it("bounds signal cleanup and waits for the configured 30-second lock timeout", async () => {
  await session(fixture.databaseUrl, async (db) => {
    await db.query(lock, [fixture.databaseName]);
    const start = Date.now();
    const waiter = launch(target(fixture.databaseName, "timeout"), { MEGAUI_MIGRATE_LOCK_TIMEOUT_MS: "30000" });
    const cancel = launch(target(fixture.databaseName, "cancel"));
    await waitLocks(db, fixture.databaseName, ["cancel", "timeout"], false);
    cancel.process.kill("SIGTERM");
    expect((await cancel.done).code).toBe(143);
    expect(Date.now() - start).toBeLessThan(20_000);
    expect(await waiter.done).toEqual(failed);
    expect(Date.now() - start).toBeGreaterThanOrEqual(30_000);
  });
}, 55_000);

it("fails with a fixed diagnostic if the waiting database session is terminated", async () => {
  await session(fixture.databaseUrl, async (db) => {
    await db.query(lock, [fixture.databaseName]);
    const waiter = launch(target(fixture.databaseName, "disconnect"));
    await waitLocks(db, fixture.databaseName, ["disconnect"], false);
    const result = await db.query(
      "SELECT pg_terminate_backend(pid) AS stopped FROM pg_stat_activity WHERE datname = current_database() AND application_name = $1",
      ["disconnect"],
    );
    expect(result.rows).toEqual([{ stopped: true }]);
    expect(await waiter.done).toEqual(failed);
  });
}, 30_000);

it("rejects missing and invalid inputs without printing connection details", async () => {
  const admin = { DATABASE_ADMIN_URL: "postgres://synthetic:never-print@127.0.0.1:1/postgres" };
  for (const url of [
    undefined, " ", "not-a-dsn", target("", "x"), target("a\0b", "x"), target("界".repeat(22), "x"),
    target("a/b", "x"), target("a#b", "x"),
  ]) {
    expect(await launch(url, admin).done).toEqual(failed);
  }
  for (const timeout of ["29999", "-1", "3e4", "2147483648"]) {
    expect(await launch(fixture.databaseUrl, { ...admin, MEGAUI_MIGRATE_LOCK_TIMEOUT_MS: timeout }).done).toEqual(failed);
  }
}, 30_000);
