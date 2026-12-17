import { fileURLToPath } from "node:url";

import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Client } from "pg";

const connections = new Set<Client>();
let stopping = false;

async function close(client: Client) {
  if (connections.delete(client)) await client.end();
}

function stop(code: number) {
  if (stopping) return;
  stopping = true;
  process.exitCode = code;
  setTimeout(() => process.exit(code), 5000).unref();
  void Promise.allSettled([...connections].map(close)).then(() => process.exit(code));
}

function hasCode(error: unknown, ...codes: string[]) {
  return error instanceof Error && "code" in error && typeof error.code === "string" && codes.includes(error.code);
}

async function connect(url: URL) {
  if (stopping) throw new Error("stopping");
  // pg treats these modes as verify-full unless libpq compatibility was requested.
  const mode = url.searchParams.getAll("sslmode").at(-1);
  if (mode && ["prefer", "require", "verify-ca"].includes(mode) &&
      url.searchParams.getAll("uselibpqcompat").at(-1) !== "true") {
    url.searchParams.set("sslmode", "verify-full");
  }
  const client = new Client({ connectionString: url.href, connectionTimeoutMillis: 10_000 });
  if (client.database !== decodeURIComponent(url.pathname.slice(1))) throw new Error("database name mismatch");
  connections.add(client);
  client.on("error", () => {
    if (!stopping) process.stderr.write("migration_failed\n");
    stop(1);
  });
  try {
    await client.connect();
    return client;
  } catch (error) {
    await close(client);
    throw error;
  }
}

async function releaseLock(client: Client, name: string) {
  const result = await client.query(
    "SELECT pg_advisory_unlock(730194, hashtext($1) & 2147483647) AS released",
    [name],
  );
  if (result.rows[0]?.released !== true) throw new Error("migration lock lost");
}

async function withLock(client: Client, name: string, timeout: number, work: () => Promise<void>) {
  await client.query(`SET lock_timeout = '${timeout}ms'`);
  await client.query("SELECT pg_advisory_lock(730194, hashtext($1) & 2147483647)", [name]);
  try {
    await client.query("RESET lock_timeout");
    await work();
  } finally {
    await releaseLock(client, name);
  }
}

class AdminConnectFailed extends Error {}

async function prepareDatabase(target: URL, name: string, timeout: number, adminUrl?: string) {
  let admin: Client;
  try {
    const url = new URL(adminUrl ?? target.href);
    url.pathname = "/postgres";
    url.searchParams.delete("database");
    const identity = url.searchParams.get("application_name")
      || target.searchParams.get("application_name")
      || process.env.PGAPPNAME;
    if (identity) url.searchParams.set("application_name", identity);
    admin = await connect(url);
  } catch {
    throw new AdminConnectFailed();
  }

  try {
    await withLock(admin, name, timeout, async () => {
      const existing = await admin.query("SELECT 1 FROM pg_database WHERE datname = $1", [name]);
      if (!existing.rowCount) {
        try {
          await admin.query(`CREATE DATABASE ${admin.escapeIdentifier(name)}`);
        } catch (error) {
          if (!hasCode(error, "42P04", "23505")) throw error;
        }
      }
      // A concurrent creator may have won. Verify access with the target role before unlocking.
      const probe = await connect(target);
      await close(probe);
    });
  } finally {
    await close(admin);
  }
}

async function main() {
  const dsn = process.env.DATABASE_URL?.trim();
  if (!dsn) throw new Error("missing database URL");
  const target = new URL(dsn);
  const name = decodeURIComponent(target.pathname.slice(1));
  if (
    !["postgres:", "postgresql:"].includes(target.protocol) ||
    !name.trim() || name.includes("\0") || Buffer.byteLength(name) > 63 ||
    target.searchParams.has("database") || decodeURI(target.pathname.slice(1)) !== name
  ) {
    throw new Error("invalid target database");
  }
  const raw = process.env.MEGAUI_MIGRATE_LOCK_TIMEOUT_MS ?? "60000";
  const timeout = Number(raw);
  if (!/^\d+$/.test(raw) || timeout < 30_000 || timeout > 2_147_483_647) throw new Error("invalid lock timeout");
  const adminUrl = process.env.DATABASE_ADMIN_URL;
  let client: Client | undefined;
  if (adminUrl !== undefined) {
    await prepareDatabase(target, name, timeout, adminUrl);
  } else {
    try {
      client = await connect(target);
    } catch (error) {
      if (!hasCode(error, "3D000")) throw error;
      await prepareDatabase(target, name, timeout);
    }
  }

  const pinned = client ?? await connect(target);
  try {
    await withLock(pinned, name, timeout, () =>
      migrate(drizzle(pinned), { migrationsFolder: fileURLToPath(new URL("../drizzle", import.meta.url)) }),
    );
  } finally {
    await close(pinned);
  }
}

process.once("SIGTERM", () => stop(143));
process.once("SIGINT", () => stop(130));
main().catch((error: unknown) => {
  if (stopping) return;
  const diagnostic = error instanceof AdminConnectFailed ? "migration_admin_connect_failed" : "migration_failed";
  process.stderr.write(diagnostic + "\n");
  process.exitCode = 1;
});
