// FS-57：迁移一致性由本 run 的隔离器证明。
//
// The suite no longer runs against the environment's DATABASE_URL: the
// isolator creates a container of its own, derives the connection string
// from it, applies the migration set to a one-shot database and drops only
// what it created. The table check uses the explicit schema manifest, and
// the journal check reads the generated journal, so a new migration never
// needs a hand-written snapshot of either.
//
// The suite needs a docker daemon. Without one it is skipped locally with a
// warning, and in CI it is a hard failure.
import { createHash, randomBytes } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { isBlockId } from "@megaui/core";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate as drizzleMigrate } from "drizzle-orm/node-postgres/migrator";
import { Pool } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";

import { checkRuntimeRoleScope } from "./role-scope";
import { rateLimit } from "./schema/auth";
import { userPresence } from "./schema/mega";
import {
  megaContentLinks,
  type MegaContentLink,
  type NewMegaContentLink,
} from "./index";
import {
  createIsolatedPostgres,
  isDockerAvailable,
  missingTables,
  readJournalTags,
  readPublicTables,
  resolveMigrationsFolder,
  type IsolatedPostgres,
} from "./test-support/isolated-pg";

/**
 * The explicit schema manifest (ADR-FS-01).
 *
 * Every schema card updates this list in its own change, so a migration that
 * stops creating a table is detected instead of being hidden behind a count.
 */
const EXPECTED_PUBLIC_TABLES = [
  "account",
  "feishu_identities",
  "feishu_login_codes",
  "feishu_login_key_check",
  "feishu_login_sessions",
  "internal_email_idempotency",
  "mega_agent_threads",
  "mega_block_boards",
  "mega_block_history",
  "mega_block_reactions",
  "mega_bot_grant_resources",
  "mega_bot_grants",
  "mega_bot_tokens",
  "mega_bots",
  "mega_channel_members",
  "mega_channels",
  "mega_cl_comments",
  "mega_cl_links",
  "mega_cl_public_ids",
  "mega_cls",
  "mega_content",
  "mega_content_blocks",
  "mega_content_links",
  "mega_doc_collaborators",
  "mega_doc_comments",
  "mega_doc_desk",
  "mega_doc_stars",
  "mega_doc_versions",
  "mega_docs",
  "mega_inline_comments",
  "mega_issue_comments",
  "mega_issue_labels",
  "mega_issue_milestones",
  "mega_issue_priorities",
  "mega_issue_projects",
  "mega_issue_types",
  "mega_issues",
  "mega_messages",
  "mega_notifications",
  "mega_releases",
  "mega_site_settings",
  "rate_limit",
  "session",
  "system_admin_audit",
  "system_admin_bootstrap",
  "system_admin_bootstrap_seal",
  "system_admin_email_token",
  "system_admin_login_proof",
  "system_admin_operation",
  "system_admin_session",
  "user",
  "user_presence",
  "verification",
] as const;

/** The columns of `session` after FSL-168, sorted. */
const SESSION_COLUMNS = [
  "created_at",
  "expires_at",
  "id",
  "impersonated_by",
  "ip_address",
  "token",
  "updated_at",
  "user_agent",
  "user_id",
];

const dockerAvailable = await isDockerAvailable();

if (!dockerAvailable && process.env.CI === "true") {
  throw new Error(
    "[@megaui/database] migrate.test.ts: a docker daemon is required in CI (the fixture owns its own Postgres).",
  );
}

if (!dockerAvailable) {
  console.warn(
    "[@megaui/database] migrate.test.ts: no docker daemon — skipping the migration consistency suite.",
  );
}

describe.skipIf(!dockerAvailable)(
  "migration consistency on an isolated Postgres of this run (FS-57)",
  () => {
    let isolated: IsolatedPostgres;
    let pool: Pool;

    beforeAll(async () => {
      isolated = await createIsolatedPostgres();
      await isolated.migrate();
      pool = new Pool({ connectionString: isolated.databaseUrl });
      pool.on("error", () => {});
    }, 120_000);

    afterAll(async () => {
      const errors: unknown[] = [];
      try { await pool?.end(); } catch (error) { errors.push(error); }
      try { await isolated?.destroy(); } catch (error) { errors.push(error); }
      if (errors.length) throw new AggregateError(errors, "migration fixture cleanup failed");
    }, 120_000);

    it("KUI-07: recovers the 0038 to 0039 upgrade, enforces unique keys and indexes expiry scans", async () => {
      await withPriorDatabase("0039_rate_limit", "0038_doc_workspace", async (ctx) => {
        const { pool, dir } = ctx;
        await migrateAfterInterruption(ctx, async () => {
          expect((await pool.query("select to_regclass('public.rate_limit') as name")).rows).toEqual([{ name: null }]);
        });

        const before = JSON.parse(readFileSync(join(dir, "meta/0038_snapshot.json"), "utf8"));
        const after = JSON.parse(readFileSync(join(dir, "meta/0039_snapshot.json"), "utf8"));
        expect(after.prevId).toBe(before.id);
        const { "public.rate_limit": table, ...unchanged } = after.tables;
        expect(unchanged).toEqual(before.tables);
        const name = "rate_limit_last_request_idx";
        expect(table.indexes[name]).toMatchObject({
          name, method: "btree", isUnique: false, columns: [{ expression: "last_request", asc: true }],
        });
        const index = await pool.query(
          "select indexdef from pg_indexes where schemaname='public' and tablename='rate_limit' and indexname=$1",
          [name],
        );
        expect(index.rows).toEqual([{ indexdef: `CREATE INDEX ${name} ON public.rate_limit USING btree (last_request)` }]);

        const now = 1_800_000_000_000;
        const db = drizzle(pool);
        const sample = { id: "expired", key: "shared", count: 1, lastRequest: now - 120_000 };
        expect(await db.insert(rateLimit).values(sample).returning()).toEqual([sample]);
        await expect(pool.query(
          "insert into rate_limit (id, key, count, last_request) values ('another', 'shared', 1, $1)", [now],
        )).rejects.toMatchObject({ code: "23505", constraint: "rate_limit_key_unique" });
        await pool.query(
          `insert into rate_limit (id, key, count, last_request)
           select n::text, n::text, 1, $1::bigint + n from generate_series(1, 30000) n`,
          [now],
        );
        await pool.query("analyze rate_limit");
        const page = "select id from rate_limit where last_request < $1 order by last_request limit 100";
        const cutoff = [now - 60_000];
        expect((await pool.query(page, cutoff)).rows).toEqual([{ id: sample.id }]);
        const plan = await pool.query("explain (format json) " + page, cutoff);
        expect(JSON.stringify(plan.rows)).toContain(`"Index Name":"${name}"`);
      });
    }, 120_000);

    it("KUI-21: upgrades 0039 to 0040 and shares presence across accounts until user deletion", async () => {
      await withPriorDatabase("0040_user_presence", "0039_rate_limit", async (ctx) => {
        const { pool, dir, originalSql } = ctx;
        const db = drizzle(pool);
        await pool.query(`insert into "user" (id, name, email, email_verified)
          values ('person', 'Alice', 'alice@example.test', true)`);
        await pool.query(`insert into account (id, account_id, provider_id, user_id)
          values ('acct-a', 'alice-a', 'provider-a', 'person'), ('acct-b', 'alice-b', 'provider-b', 'person')`);
        await migrateAfterInterruption(ctx, async () => {
          expect((await pool.query("select to_regclass('public.user_presence') as name")).rows).toEqual([{ name: null }]);
        });

        const prior = JSON.parse(readFileSync(join(dir, "meta/0039_snapshot.json"), "utf8"));
        const next = JSON.parse(readFileSync(join(dir, "meta/0040_snapshot.json"), "utf8"));
        expect(next.prevId).toBe(prior.id);
        const { "public.user_presence": table, ...unchanged } = next.tables;
        expect(unchanged).toEqual(prior.tables);
        expect(table.columns.user_id).toMatchObject({ type: "text", primaryKey: true, notNull: true });
        expect(table.columns.last_seen_at).toMatchObject({ type: "timestamp with time zone", notNull: true });
        expect(Object.values(table.foreignKeys)).toMatchObject([{
          columnsFrom: ["user_id"], tableTo: "user", columnsTo: ["id"], onDelete: "cascade",
        }]);
        expect(Object.values(table.indexes)).toMatchObject([{
          name: "user_presence_last_seen_at_idx", method: "btree", columns: [{ expression: "last_seen_at" }],
        }]);
        expect(originalSql).toContain('"user_id" text PRIMARY KEY NOT NULL');
        expect(originalSql).toContain('REFERENCES "public"."user"("id") ON DELETE cascade');
        const columns = await pool.query(`select column_name, data_type, is_nullable from information_schema.columns
          where table_schema = 'public' and table_name = 'user_presence' order by ordinal_position`);
        expect(columns.rows).toEqual([
          { column_name: "user_id", data_type: "text", is_nullable: "NO" },
          { column_name: "last_seen_at", data_type: "timestamp with time zone", is_nullable: "NO" },
        ]);
        const constraints = await pool.query(`select pg_get_constraintdef(oid) as def from pg_constraint
          where conrelid = 'public.user_presence'::regclass and contype in ('p', 'f') order by contype`);
        expect(constraints.rows).toEqual([
          { def: 'FOREIGN KEY (user_id) REFERENCES "user"(id) ON DELETE CASCADE' },
          { def: "PRIMARY KEY (user_id)" },
        ]);
        const index = await pool.query(`select indexdef from pg_indexes where schemaname = 'public'
          and tablename = 'user_presence' and indexname = 'user_presence_last_seen_at_idx'`);
        expect(index.rows).toEqual([{
          indexdef: "CREATE INDEX user_presence_last_seen_at_idx ON public.user_presence USING btree (last_seen_at)",
        }]);

        const accounts = await pool.query<{ user_id: string; provider_id: string }>(
          "select user_id, provider_id from account where user_id = 'person' order by provider_id",
        );
        expect(accounts.rows.map(row => row.provider_id)).toEqual(["provider-a", "provider-b"]);
        const presence = () => db.select().from(userPresence);
        for (const [i, account] of accounts.rows.entries()) {
          const lastSeenAt = new Date(1_800_000_000_000 + i * 1000);
          await db.insert(userPresence).values({ userId: account.user_id, lastSeenAt })
            .onConflictDoUpdate({ target: userPresence.userId, set: { lastSeenAt } });
          expect(await presence()).toEqual([{ userId: "person", lastSeenAt }]);
        }
        await expect(pool.query("insert into user_presence values ('acct-a', now())")).rejects.toMatchObject({ code: "23503" });
        expect((await pool.query("delete from account where id='acct-a'")).rowCount).toBe(1);
        expect(await presence()).toHaveLength(1);
        expect((await pool.query('delete from "user" where id=$1', ["person"])).rowCount).toBe(1);
        expect(await presence()).toEqual([]);
      });
    }, 120_000);

    it("KUI-22: upgrades 0040 to 0041 with one required state per email idempotency key", async () => {
      await withPriorDatabase("0041_internal_email_idempotency", "0040_user_presence", async (ctx) => {
        const { pool, dir } = ctx;
        await migrateAfterInterruption(ctx, async () => {
          const tables = await readPublicTables(pool);
          expect(tables).toContain("user_presence");
          expect(tables).not.toContain("internal_email_idempotency");
        });

        const prior = JSON.parse(readFileSync(join(dir, "meta/0040_snapshot.json"), "utf8"));
        const next = JSON.parse(readFileSync(join(dir, "meta/0041_snapshot.json"), "utf8"));
        expect(next.prevId).toBe(prior.id);
        const { "public.internal_email_idempotency": table, ...unchanged } = next.tables;
        expect(unchanged).toEqual(prior.tables);
        expect(Object.keys(table.columns)).toEqual(["idempotency_key", "state"]);
        expect(table.columns.idempotency_key).toMatchObject({ type: "text", primaryKey: true, notNull: true });
        expect(table.columns.state).toMatchObject({ type: "text", primaryKey: false, notNull: true });

        const columns = await pool.query(`select column_name, data_type, is_nullable from information_schema.columns
          where table_schema = 'public' and table_name = 'internal_email_idempotency' order by ordinal_position`);
        expect(columns.rows).toEqual([
          { column_name: "idempotency_key", data_type: "text", is_nullable: "NO" },
          { column_name: "state", data_type: "text", is_nullable: "NO" },
        ]);
        const pk = await pool.query(`select pg_get_constraintdef(oid) as definition from pg_constraint
          where conrelid = 'public.internal_email_idempotency'::regclass and contype = 'p'`);
        expect(pk.rows).toEqual([{ definition: "PRIMARY KEY (idempotency_key)" }]);
        const insert = (key: string | null, state: string | null) => pool.query(
          "insert into internal_email_idempotency (idempotency_key, state) values ($1, $2)", [key, state],
        );
        await insert("first", "in_progress");
        await insert("second", "in_progress");
        await expect(insert("first", "succeeded")).rejects.toMatchObject({ code: "23505" });
        await expect(insert("third", null)).rejects.toMatchObject({ code: "23502", column: "state" });
        await expect(insert(null, "failed")).rejects.toMatchObject({ code: "23502", column: "idempotency_key" });
      });
    }, 120_000);

    it("KUI-31: preserves 0041 keys across interrupted 0042 and requires explicit attempt data", async () => {
      await withPriorDatabase("0042_email_attempt", "0041_internal_email_idempotency", async (ctx) => {
        const { pool, dir } = ctx;
        await pool.query("insert into internal_email_idempotency values ('old', 'succeeded')");
        await migrateAfterInterruption(ctx, async () => {
          expect((await pool.query("select * from internal_email_idempotency")).rows).toEqual([
            { idempotency_key: "old", state: "succeeded" },
          ]);
        });

        const prior = JSON.parse(readFileSync(join(dir, "meta/0041_snapshot.json"), "utf8"));
        const next = JSON.parse(readFileSync(join(dir, "meta/0042_snapshot.json"), "utf8"));
        expect(next.prevId).toBe(prior.id);
        const table = "public.internal_email_idempotency";
        expect(next.tables).toEqual({
          ...prior.tables,
          [table]: {
            ...prior.tables[table],
            columns: {
              ...prior.tables[table].columns,
              request_fingerprint: { name: "request_fingerprint", type: "text", primaryKey: false, notNull: true },
              provider: { name: "provider", type: "text", primaryKey: false, notNull: true },
              attempt_count: { name: "attempt_count", type: "integer", primaryKey: false, notNull: true },
            },
          },
        });
        expect((await pool.query("select * from internal_email_idempotency")).rows).toEqual([{
          idempotency_key: "old", state: "succeeded", request_fingerprint: "unknown", provider: "unknown", attempt_count: 0,
        }]);
        const columns = await pool.query(`select column_name, data_type, is_nullable, column_default
          from information_schema.columns where table_schema = 'public' and table_name = 'internal_email_idempotency'
          and ordinal_position > 2 order by ordinal_position`);
        expect(columns.rows).toEqual([
          { column_name: "request_fingerprint", data_type: "text", is_nullable: "NO", column_default: null },
          { column_name: "provider", data_type: "text", is_nullable: "NO", column_default: null },
          { column_name: "attempt_count", data_type: "integer", is_nullable: "NO", column_default: null },
        ]);

        const fields = ["request_fingerprint", "provider", "attempt_count"];
        const values = ["a".repeat(64), "smtp", 1];
        const insert = (data: unknown[]) => pool.query(`insert into internal_email_idempotency
          (idempotency_key, state, request_fingerprint, provider, attempt_count)
          values ('new', 'in_progress', $1, $2, $3)`, data);
        for (const [index, column] of fields.entries()) {
          await expect(insert(values.map((value, i) => i === index ? null : value)))
            .rejects.toMatchObject({ code: "23502", column });
        }
        expect((await insert(values)).rowCount).toBe(1);
      });
    }, 120_000);

    it("KUI-26: upgrades 0042 to 0043 without claiming existing mail and timestamps new claims", async () => {
      await withPriorDatabase("0043_email_lease", "0042_email_attempt", async (ctx) => {
        const { pool, dir } = ctx;
        const old = {
          idempotency_key: "old", state: "succeeded", request_fingerprint: "a".repeat(64), provider: "smtp", attempt_count: 1,
        };
        await pool.query("insert into internal_email_idempotency values ($1, $2, $3, $4, $5)", Object.values(old));
        await migrateAfterInterruption(ctx, async () => {
          expect((await pool.query("select * from internal_email_idempotency")).rows).toEqual([old]);
        });

        const prior = JSON.parse(readFileSync(join(dir, "meta/0042_snapshot.json"), "utf8"));
        const next = JSON.parse(readFileSync(join(dir, "meta/0043_snapshot.json"), "utf8"));
        expect(next.prevId).toBe(prior.id);
        const table = "public.internal_email_idempotency";
        const timestamp = { type: "timestamp with time zone", primaryKey: false };
        expect(next.tables).toEqual({
          ...prior.tables,
          [table]: {
            ...prior.tables[table],
            columns: {
              ...prior.tables[table].columns,
              owner_id: { name: "owner_id", type: "text", primaryKey: false, notNull: false },
              lease_expires_at: { ...timestamp, name: "lease_expires_at", notNull: false },
              created_at: { ...timestamp, name: "created_at", notNull: true, default: "now()" },
            },
          },
        });
        expect((await pool.query("select * from internal_email_idempotency")).rows).toEqual([
          { ...old, owner_id: null, lease_expires_at: null, created_at: expect.any(Date) },
        ]);
        const columns = await pool.query(`select column_name, data_type, is_nullable, column_default
          from information_schema.columns where table_schema = 'public' and table_name = 'internal_email_idempotency'
          and ordinal_position > 5 order by ordinal_position`);
        expect(columns.rows).toEqual([
          { column_name: "owner_id", data_type: "text", is_nullable: "YES", column_default: null },
          { column_name: "lease_expires_at", data_type: "timestamp with time zone", is_nullable: "YES", column_default: null },
          { column_name: "created_at", data_type: "timestamp with time zone", is_nullable: "NO", column_default: "now()" },
        ]);
        const result = await pool.query(`insert into internal_email_idempotency
          (idempotency_key, state, request_fingerprint, provider, attempt_count, owner_id, lease_expires_at)
          values ('new', 'in_progress', $1, 'smtp', 1, 'worker', now() + interval '1 minute')
          returning owner_id, created_at = now() as stamped, lease_expires_at > created_at as active`, ["b".repeat(64)]);
        expect(result.rows).toEqual([{ owner_id: "worker", stamped: true, active: true }]);
        await expect(pool.query("update internal_email_idempotency set created_at=null where idempotency_key='new'"))
          .rejects.toMatchObject({ code: "23502", column: "created_at" });
      });
    }, 120_000);

    it("KUI-24: adds 0044 expiry only for terminal rows and recovers an interrupted upgrade", async () => {
      await withPriorDatabase("0044_email_expiry", "0043_email_lease", async (ctx) => {
        const { pool, dir } = ctx;
        const name = "internal_email_idempotency_sweep_idx";
        await pool.query(`insert into internal_email_idempotency
          (idempotency_key, state, request_fingerprint, provider, attempt_count)
          values ('old', 'succeeded', $1, 'smtp', 1)`, ["a".repeat(64)]);
        const read = async () => (await pool.query("select * from internal_email_idempotency")).rows;
        const [old] = await read();
        await migrateAfterInterruption(ctx, async () => {
          expect(await read()).toEqual([old]);
          expect((await pool.query("select to_regclass($1) as idx", [name])).rows).toEqual([{ idx: null }]);
        });
        expect(await read()).toEqual([{ ...old, first_submitted_at: null, expires_at: null }]);

        const prior = JSON.parse(readFileSync(join(dir, "meta/0043_snapshot.json"), "utf8"));
        const next = JSON.parse(readFileSync(join(dir, "meta/0044_snapshot.json"), "utf8"));
        expect(next.prevId).toBe(prior.id);
        const table = next.tables["public.internal_email_idempotency"];
        const timestamp = { type: "timestamp with time zone", primaryKey: false, notNull: false };
        expect(table.columns).toEqual({
          ...prior.tables["public.internal_email_idempotency"].columns,
          first_submitted_at: { ...timestamp, name: "first_submitted_at" },
          expires_at: { ...timestamp, name: "expires_at" },
        });
        expect(table.indexes[name]).toMatchObject({
          method: "btree", columns: [{ expression: "expires_at" }],
          where: `"internal_email_idempotency"."state" IN ('succeeded', 'failed') AND "internal_email_idempotency"."expires_at" IS NOT NULL`,
        });
        const columns = await pool.query(`select column_name, data_type, is_nullable, column_default
          from information_schema.columns where table_schema = 'public' and table_name = 'internal_email_idempotency'
          and ordinal_position > 8 order by ordinal_position`);
        expect(columns.rows).toEqual(["first_submitted_at", "expires_at"].map(column_name => ({
          column_name, data_type: "timestamp with time zone", is_nullable: "YES", column_default: null,
        })));
        const index = await pool.query(`select pg_get_indexdef(indexrelid, 1, true) as column_name,
          pg_get_expr(indpred, indrelid) as predicate from pg_index
          where indrelid = 'public.internal_email_idempotency'::regclass and indexrelid = $1::regclass and indisvalid`, [name]);
        expect(index.rows).toEqual([{
          column_name: "expires_at",
          predicate: "((state = ANY (ARRAY['succeeded'::text, 'failed'::text])) AND (expires_at IS NOT NULL))",
        }]);
        await pool.query(`insert into internal_email_idempotency
          (idempotency_key, state, request_fingerprint, provider, attempt_count, first_submitted_at, expires_at)
          select s, s, $1, 'smtp', 1, now() - interval '2 days', now() - interval '1 day'
          from unnest(array['failed','succeeded','in_progress','blocked_reconciliation']) as s`, ["b".repeat(64)]);
        const expired = await pool.query(`select idempotency_key from internal_email_idempotency
          where state in ('succeeded','failed') and expires_at is not null and expires_at < now()
          order by idempotency_key`);
        expect(expired.rows).toEqual([{ idempotency_key: "failed" }, { idempotency_key: "succeeded" }]);
      });
    }, 120_000);

    it("KUI-19: a non-owner login can only perform row DML on the three runtime tables", async () => {
      const login = new URL(isolated.databaseUrl);
      login.username = "kui_runtime";
      login.password = randomBytes(16).toString("hex");
      await pool.query(`create role kui_runtime login password '${login.password}'`);
      await pool.query("grant usage on schema public to kui_runtime");
      const runtime = new Pool({ connectionString: login.toString(), max: 1 });
      runtime.on("error", () => {});
      try {
        const tables = ["rate_limit", "user_presence", "internal_email_idempotency"];
        const owners = await runtime.query(`select current_user as login, tableowner = current_user as owned
          from pg_catalog.pg_tables where schemaname = 'public' and tablename = any($1)`, [tables]);
        expect(owners.rows).toEqual(tables.map(() => ({ login: "kui_runtime", owned: false })));
        await pool.query(`insert into "user" (id, name, email, email_verified)
          values ('kui19', 'Test', 'kui19@example.test', true)`);
        await pool.query(`alter default privileges in schema public
          grant select, insert, update, delete on tables to kui_runtime`);
        for (const table of tables) {
          await expect(runtime.query(`select 1 from public.${table} limit 0`)).rejects.toMatchObject({ code: "42501" });
        }
        await pool.query(`grant select, insert, update, delete on public.rate_limit, public.user_presence,
          public.internal_email_idempotency to kui_runtime`);
        await expect(checkRuntimeRoleScope(runtime, { nodeEnv: "production" })).resolves.toEqual([]);
        for (const table of tables) {
          await expect(runtime.query(`alter table public.${table} add column forbidden int`))
            .rejects.toMatchObject({ code: "42501" });
          await expect(runtime.query(`truncate public.${table}`)).rejects.toMatchObject({ code: "42501" });
        }

        await runtime.query(`insert into rate_limit (id, key, count, last_request) values ('kui19', 'test', 1, 123)`);
        expect((await runtime.query("update rate_limit set count = count + 1 where id = 'kui19'")).rowCount).toBe(1);
        expect((await runtime.query("select count from rate_limit where id = 'kui19'")).rows).toEqual([{ count: 2 }]);
        expect((await runtime.query("delete from rate_limit where id = 'kui19'")).rowCount).toBe(1);

        await runtime.query(`insert into user_presence (user_id, last_seen_at) values ('kui19', to_timestamp(10))`);
        expect((await runtime.query(`update user_presence set last_seen_at = to_timestamp(20)
          where user_id = 'kui19'`)).rowCount).toBe(1);
        expect((await runtime.query(`select last_seen_at from user_presence where user_id = 'kui19'`)).rows)
          .toEqual([{ last_seen_at: new Date(20_000) }]);
        expect((await runtime.query("delete from user_presence where user_id = 'kui19'")).rowCount).toBe(1);

        await runtime.query(`insert into internal_email_idempotency
          (idempotency_key, state, request_fingerprint, provider, attempt_count)
          values ('kui19', 'in_progress', $1, 'smtp', 1)`, ["f".repeat(64)]);
        expect((await runtime.query(`update internal_email_idempotency set state = 'succeeded'
          where idempotency_key = 'kui19'`)).rowCount).toBe(1);
        expect((await runtime.query(`select state from internal_email_idempotency
          where idempotency_key = 'kui19'`)).rows).toEqual([{ state: "succeeded" }]);
        expect((await runtime.query(`delete from internal_email_idempotency
          where idempotency_key = 'kui19'`)).rowCount).toBe(1);
      } finally {
        await runtime.end();
        await pool.query(`delete from "user" where id = 'kui19'`);
        await pool.query(`alter default privileges in schema public
          revoke select, insert, update, delete on tables from kui_runtime`);
        await pool.query("drop owned by kui_runtime");
        await pool.query("drop role kui_runtime");
      }
    });

    it("creates every table of the explicit manifest", async () => {
      const tables = await readPublicTables(pool);
      expect(missingTables(EXPECTED_PUBLIC_TABLES, tables)).toEqual([]);
      expect(tables).toEqual([...tables].sort());
    });

    it("creates no table outside the explicit manifest (FSL-168: the enterprise tables are dropped)", async () => {
      expect(await readPublicTables(pool)).toEqual([...EXPECTED_PUBLIC_TABLES]);
    });

    it("ADM-01: the five system-admin tables keep their constraints", async () => {
      const checks = await pool.query<{ name: string }>(
        `select con.conname as name
           from pg_constraint con
           join pg_class rel on rel.oid = con.conrelid
           join pg_namespace nsp on nsp.oid = rel.relnamespace
          where nsp.nspname = 'public'
            and rel.relname in ('system_admin_login_proof', 'system_admin_bootstrap_seal')
            and con.contype = 'c'
          order by con.conname`,
      );
      expect(checks.rows.map(row => row.name)).toEqual([
        "system_admin_bootstrap_seal_id_check",
        "system_admin_login_proof_method_check",
      ]);
      const indexes = await pool.query<{ name: string }>(
        `select indexname as name from pg_indexes
          where schemaname = 'public'
            and indexname in ('system_admin_login_proof_email_user_idx', 'system_admin_email_token_email_user_idx')
          order by indexname`,
      );
      expect(indexes.rows.map(row => row.name)).toEqual([
        "system_admin_email_token_email_user_idx",
        "system_admin_login_proof_email_user_idx",
      ]);
      const rejected = await pool.query(
        `insert into system_admin_bootstrap_seal (id) values (2)`,
      ).then(() => "inserted", () => "rejected");
      expect(rejected).toBe("rejected");
    });

    it("backfills local and live CLs, preserves unaffected codes, and retains colliding old spellings", async () => {
      const migration = await readFile(join(resolveMigrationsFolder(), "0024_mega_cl_public_ids.sql"), "utf8");
      const removeHyphens = await readFile(join(resolveMigrationsFolder(), "0025_hyphen_free_cl_ids.sql"), "utf8");
      const removeUnderscores = await readFile(join(resolveMigrationsFolder(), "0026_alphanumeric_cl_ids.sql"), "utf8");
      const client = await pool.connect();
      try {
        await client.query("BEGIN");
        await client.query("CREATE SCHEMA cl_upgrade");
        await client.query("SET LOCAL search_path = cl_upgrade");
        await client.query("CREATE TABLE mega_cls (number integer)");
        await client.query("CREATE TABLE mega_cl_links (number integer)");
        await client.query("INSERT INTO mega_cls VALUES (1), (2)");
        await client.query("INSERT INTO mega_cl_links VALUES (2), (3)");
        await client.query(migration);
        const { rows } = await client.query<{ number: number; public_id: string }>(
          "SELECT number, public_id FROM mega_cl_public_ids ORDER BY number",
        );
        expect(rows.map(row => row.number)).toEqual([1, 2, 3]);
        expect(rows.every(row => isBlockId(row.public_id))).toBe(true);
        expect(new Set(rows.map(row => row.public_id)).size).toBe(3);
        await client.query(`UPDATE mega_cl_public_ids SET public_id = CASE number
          WHEN 1 THEN 'Abcd012345_1' WHEN 2 THEN 'Abcd012345-1' ELSE 'a--d012345_2' END`);
        await client.query(removeHyphens);
        const upgraded = await client.query(
          "SELECT number, public_id, legacy_public_id FROM mega_cl_public_ids ORDER BY number",
        );
        expect(upgraded.rows).toEqual([
          { number: 1, public_id: "Abcd012345_1", legacy_public_id: null },
          { number: 2, public_id: expect.stringMatching(/^[A-Za-z0-9_]{12}$/), legacy_public_id: "Abcd012345-1" },
          { number: 3, public_id: "a__d012345_2", legacy_public_id: "a--d012345_2" },
        ]);
        expect(new Set(upgraded.rows.map(row => row.public_id)).size).toBe(3);
        // Cover an already-compliant code with a first-generation alias, and
        // an already-issued code that occupies another CL's preferred spelling.
        await client.query("UPDATE mega_cl_public_ids SET public_id = 'HasOnlyA1234' WHERE number = 2");
        await client.query("INSERT INTO mega_cl_public_ids (number, public_id) VALUES (4, 'Abcd01234501')");
        await client.query(removeUnderscores);
        const final = await client.query(
          "SELECT number, public_id, legacy_public_id, underscore_public_id FROM mega_cl_public_ids ORDER BY number",
        );
        expect(final.rows).toEqual([
          { number: 1, public_id: expect.stringMatching(/^[A-Za-z0-9]{12}$/), legacy_public_id: null, underscore_public_id: "Abcd012345_1" },
          { number: 2, public_id: "HasOnlyA1234", legacy_public_id: "Abcd012345-1", underscore_public_id: null },
          { number: 3, public_id: "a00d01234502", legacy_public_id: "a--d012345_2", underscore_public_id: "a__d012345_2" },
          { number: 4, public_id: "Abcd01234501", legacy_public_id: null, underscore_public_id: null },
        ]);
        expect(new Set(final.rows.map(row => row.public_id)).size).toBe(4);
      } finally {
        await client.query("ROLLBACK");
        client.release();
      }
    });

    it("enforces case-sensitive alphanumeric codes and disjoint historical aliases", async () => {
      const insert = (number: number, code: string, legacy: string | null = null, underscore: string | null = null) =>
        pool.query("INSERT INTO mega_cl_public_ids (number, public_id, legacy_public_id, underscore_public_id) VALUES ($1, $2, $3, $4)", [number, code, legacy, underscore]);
      await insert(1, "Abcd01234501", "Abcd012345-1", "Abcd012345_1");
      await insert(2, "abcd01234501", "abcd012345-1", "abcd012345_1");
      await expect(insert(1, "Different123")).rejects.toMatchObject({ code: "23505" });
      await expect(insert(3, "Abcd01234501")).rejects.toMatchObject({ code: "23505" });
      await expect(insert(3, "Abcd012345_1")).rejects.toMatchObject({ code: "23514" });
      await expect(insert(3, "Different123", null, "Abcd012345_1")).rejects.toMatchObject({ code: "23505" });
      await expect(insert(3, "Different123", null, "Abcd012345-1")).rejects.toMatchObject({ code: "23514" });
      await expect(insert(3, "Different123", null, "Abcd01234501")).rejects.toMatchObject({ code: "23514" });
      await expect(insert(3, "Different123", "abcd012345-1")).rejects.toMatchObject({ code: "23505" });
      await expect(insert(3, "Different123", "abcd012345_1")).rejects.toMatchObject({ code: "23514" });
      await expect(insert(3, "Different123", "bad-")).rejects.toMatchObject({ code: "23514" });
      await expect(insert(3, "Abcd012345_-")).rejects.toMatchObject({ code: "23514" });
      await expect(insert(3, "too.short")).rejects.toMatchObject({ code: "23514" });
      await expect(insert(3, "é12345678901")).rejects.toMatchObject({ code: "23514" });
    });

    it("preserves a legacy session row on re-migration; session has no enterprise columns (FSL-168)", async () => {
      await pool.query(
        `insert into "user" (id, name, email, email_verified)
         values ('fs32-legacy-user', 'FS32 Legacy', 'fs32-legacy@example.test', false)
         on conflict (id) do nothing`,
      );
      await pool.query(
        `insert into session (id, expires_at, token, user_id)
         values ('fs32-legacy-session', '2030-01-01T00:00:00Z', 'fs32-legacy-token', 'fs32-legacy-user')
         on conflict (id) do nothing`,
      );
      const before = (await pool.query(`select * from session where id='fs32-legacy-session'`)).rows;
      expect(before).toHaveLength(1);
      await isolated.migrate();
      const after = (await pool.query(`select * from session where id='fs32-legacy-session'`)).rows;
      expect(after).toEqual(before);
      // The row carries exactly the better-auth and admin-plugin columns: the four enterprise
      // columns were dropped by FSL-168.
      expect(Object.keys(after[0] as object).sort()).toEqual(SESSION_COLUMNS);
      const columns = await pool.query<{ column_name: string }>(
        `select column_name from information_schema.columns
          where table_schema = 'public' and table_name = 'session' order by column_name`,
      );
      expect(columns.rows.map((row) => row.column_name)).toEqual(SESSION_COLUMNS);
    });

    it("detects a table the manifest expects but the database lacks", async () => {
      const tables = await readPublicTables(pool);
      expect(missingTables(EXPECTED_PUBLIC_TABLES, tables)).toEqual([]);
      expect(missingTables([...EXPECTED_PUBLIC_TABLES, "mega_missing_table"], tables)).toEqual([
        "mega_missing_table",
      ]);
    });

    it("applies the generated journal and re-applying is a no-op", async () => {
      const journalTags = readJournalTags(resolveMigrationsFolder());
      expect(journalTags.length).toBeGreaterThan(0);

      const first = await pool.query(`select hash from drizzle.__drizzle_migrations order by id`);
      expect(first.rows).toHaveLength(journalTags.length);

      await isolated.migrate();

      const second = await pool.query(`select hash from drizzle.__drizzle_migrations order by id`);
      expect(second.rows).toEqual(first.rows);
    });

    it("creates the generated text_search column + GIN index on mega_content_blocks (EG-10, ADR-FS-01)", async () => {
      const columnRows = await pool.query<{
        column_name: string;
        data_type: string;
        is_generated: string;
        generation_expression: string;
      }>(
        `select column_name, data_type, is_generated, generation_expression
           from information_schema.columns
           where table_schema = 'public' and table_name = 'mega_content_blocks' and column_name = 'text_search'`,
      );
      expect(columnRows.rows).toHaveLength(1);
      const column = columnRows.rows[0];
      if (!column) throw new Error("unreachable: length asserted above");
      expect(column.data_type).toBe("tsvector");
      expect(column.is_generated).toBe("ALWAYS");
      expect(column.generation_expression).toContain("to_tsvector");
      expect(column.generation_expression).toContain("'english'");

      const indexRows = await pool.query<{ indexdef: string }>(
        `select indexdef from pg_indexes
           where schemaname = 'public' and tablename = 'mega_content_blocks' and indexname = 'mega_content_blocks_fts_idx'`,
      );
      expect(indexRows.rows).toHaveLength(1);
      const index = indexRows.rows[0];
      if (!index) throw new Error("unreachable: length asserted above");
      expect(index.indexdef).toContain("USING gin");
      expect(index.indexdef).toContain("text_search");
    });

    it("creates the four Feishu login code indexes (FSL-163)", async () => {
      const indexes = await pool.query<{ indexname: string; indexdef: string }>(
        `select indexname,indexdef from pg_indexes where schemaname='public' and tablename='feishu_login_codes'
          and indexname <> 'feishu_login_codes_pkey' order by indexname`,
      );
      expect(indexes.rows).toEqual([
        { indexname: "feishu_login_codes_created_at_idx", indexdef: "CREATE INDEX feishu_login_codes_created_at_idx ON public.feishu_login_codes USING btree (created_at)" },
        { indexname: "feishu_login_codes_email_created_at_idx", indexdef: "CREATE INDEX feishu_login_codes_email_created_at_idx ON public.feishu_login_codes USING btree (email_hmac, created_at)" },
        { indexname: "feishu_login_codes_email_seq_uidx", indexdef: "CREATE UNIQUE INDEX feishu_login_codes_email_seq_uidx ON public.feishu_login_codes USING btree (email_hmac, email_seq)" },
        { indexname: "feishu_login_codes_flow_seq_uidx", indexdef: "CREATE UNIQUE INDEX feishu_login_codes_flow_seq_uidx ON public.feishu_login_codes USING btree (flow_hash, flow_seq)" },
      ]);
    });

    it("creates the Feishu identity binding constraints (FSL-120)", async () => {
      const constraints = await pool.query<{ conname: string; definition: string }>(
        `select conname, pg_get_constraintdef(oid) as definition from pg_constraint
          where conrelid = 'public.feishu_identities'::regclass order by conname`,
      );
      expect(constraints.rows).toEqual([
        { conname: "feishu_identities_app_open_id_hmac_unique", definition: "UNIQUE (app_id, open_id_hmac)" },
        { conname: "feishu_identities_open_id_hmac_check", definition: "CHECK ((open_id_hmac ~ '^[0-9a-f]{64}$'::text))" },
        { conname: "feishu_identities_user_app_unique", definition: "UNIQUE (user_id, app_id)" },
        { conname: "feishu_identities_user_id_user_id_fk", definition: "FOREIGN KEY (user_id) REFERENCES \"user\"(id) ON DELETE CASCADE" },
      ]);
    });

    it("creates the Feishu session source table constraints (FSL-147)", async () => {
      const constraints = await pool.query<{ conname: string; definition: string }>(
        `select conname, pg_get_constraintdef(oid) as definition from pg_constraint
          where conrelid = 'public.feishu_login_sessions'::regclass order by conname`,
      );
      expect(constraints.rows).toEqual([
        { conname: "feishu_login_sessions_pkey", definition: "PRIMARY KEY (session_id)" },
        { conname: "feishu_login_sessions_session_id_session_id_fk", definition: "FOREIGN KEY (session_id) REFERENCES session(id) ON DELETE CASCADE" },
      ]);
    });

    it("creates the Feishu login key fingerprint table constraints (FSL-159)", async () => {
      const constraints = await pool.query<{ conname: string; definition: string }>(
        `select conname, pg_get_constraintdef(oid) as definition from pg_constraint
          where conrelid = 'public.feishu_login_key_check'::regclass order by conname`,
      );
      expect(constraints.rows).toEqual([
        { conname: "feishu_login_key_check_key_check_check", definition: "CHECK ((key_check ~ '^[0-9a-f]{64}$'::text))" },
        { conname: "feishu_login_key_check_pkey", definition: "PRIMARY KEY (id)" },
        { conname: "feishu_login_key_check_single_row_check", definition: "CHECK ((id = 1))" },
      ]);
    });

    it("has no down-migration files (GC-08/ADR-ARCH-02: forward-only)", async () => {
      const fs = await import("node:fs/promises");
      const entries = await fs.readdir(resolveMigrationsFolder());
      const sqlFiles = entries.filter((entry) => entry.endsWith(".sql"));
      expect(sqlFiles.length).toBeGreaterThan(0);
      for (const file of sqlFiles) {
        expect(file).not.toMatch(/down/i);
      }
    });

    it("RN-07-01: mega_content_links.source_block_id is text, nullable, without default", async () => {
      const result = await pool.query<{
        data_type: string;
        is_nullable: string;
        column_default: string | null;
      }>(
        `select data_type, is_nullable, column_default
           from information_schema.columns
          where table_schema = 'public'
            and table_name = 'mega_content_links'
            and column_name = 'source_block_id'`,
      );
      expect(result.rows).toHaveLength(1);
      const column = result.rows[0]!;
      expect(column.data_type).toBe("text");
      expect(column.is_nullable).toBe("YES");
      expect(column.column_default).toBeNull();
    });

    it("RN-07-06: migrating forward from 0031 preserves existing link rows and initializes source_block_id to NULL", async () => {
      await withPriorRn07Database(async ({ pool: priorPool, dir, journal, position }) => {
        await priorPool.query(
          `insert into mega_content_links
             (id, source_type, source_id, target_kind, target_id, context_summary, created_at)
           values
             ('rn07-link-1', 'doc', 'doc-src-1', 'doc', 'doc-tgt-1', 'Alpha context', '2026-11-30T00:00:00.000Z'),
             ('rn07-link-2', 'issue', 'issue-42', 'block', 'doc-tgt-1:blk123456789', null, '2026-11-30T00:01:00.000Z')`,
        );

        const before = (
          await priorPool.query<{
            id: string;
            source_type: string;
            source_id: string;
            target_kind: string;
            target_id: string;
            context_summary: string | null;
            created_at: Date;
          }>(
            `select id, source_type, source_id, target_kind, target_id, context_summary, created_at
               from mega_content_links
              order by id`,
          )
        ).rows;
        expect(before).toHaveLength(2);

        writeFileSync(
          join(dir, "meta/_journal.json"),
          JSON.stringify({ ...journal, entries: journal.entries.slice(0, position + 1) }),
        );
        await drizzleMigrate(drizzle(priorPool), { migrationsFolder: dir });

        const after = (
          await priorPool.query<{
            id: string;
            source_type: string;
            source_id: string;
            source_block_id: string | null;
            target_kind: string;
            target_id: string;
            context_summary: string | null;
            created_at: Date;
          }>(
            `select id, source_type, source_id, source_block_id, target_kind, target_id, context_summary, created_at
               from mega_content_links
              order by id`,
          )
        ).rows;
        expect(after).toHaveLength(before.length);
        expect(
          after.map(({ source_block_id: _sourceBlockId, ...rest }) => rest),
        ).toEqual(before);
        expect(after.map((row) => row.source_block_id)).toEqual([null, null]);
      });
    }, 120_000);

    it("RN-07-07: re-running the migrator after 0032 is a no-op for ledger hashes and source_block_id definition", async () => {
      const readColumnDef = async () =>
        (
          await pool.query<{
            data_type: string;
            is_nullable: string;
            column_default: string | null;
          }>(
            `select data_type, is_nullable, column_default
               from information_schema.columns
              where table_schema = 'public'
                and table_name = 'mega_content_links'
                and column_name = 'source_block_id'`,
          )
        ).rows;

      const hashesBefore = (
        await pool.query<{ hash: string }>(
          `select hash from drizzle.__drizzle_migrations order by id`,
        )
      ).rows;
      const columnBefore = await readColumnDef();

      await isolated.migrate();

      const hashesAfter = (
        await pool.query<{ hash: string }>(
          `select hash from drizzle.__drizzle_migrations order by id`,
        )
      ).rows;
      const columnAfter = await readColumnDef();

      expect(hashesAfter).toEqual(hashesBefore);
      expect(columnAfter).toEqual(columnBefore);
    });

    it("RN-07-08: injected fault after ADD COLUMN fails with SQLSTATE 22012 and rolls back column and ledger", async () => {
      await withPriorRn07Database(
        async ({ pool: priorPool, dir, journal, position, migrationTag, originalSql }) => {
          await priorPool.query(
            `insert into mega_content_links
               (id, source_type, source_id, target_kind, target_id, context_summary)
             values
               ('rn07-fault-row', 'doc', 'doc-fault-1', 'doc', 'doc-fault-2', 'Fault test')`,
          );
          const ledgerBefore = (
            await priorPool.query<{ hash: string }>(
              `select hash from drizzle.__drizzle_migrations order by id`,
            )
          ).rows;

          writeFileSync(
            join(dir, "meta/_journal.json"),
            JSON.stringify({ ...journal, entries: journal.entries.slice(0, position + 1) }),
          );
          writeFileSync(
            join(dir, `${migrationTag}.sql`),
            `${originalSql}\n--> statement-breakpoint\nSELECT 1 / 0;`,
          );

          const fault = await drizzleMigrate(drizzle(priorPool), { migrationsFolder: dir }).then(
            () => undefined,
            (error: unknown) => error,
          );
          const codes = collectErrorCodes(fault);
          expect(codes).toContain("22012");

          const columnsAfter = await priorPool.query(
            `select column_name
               from information_schema.columns
              where table_schema = 'public'
                and table_name = 'mega_content_links'
                and column_name = 'source_block_id'`,
          );
          expect(columnsAfter.rows).toHaveLength(0);

          const ledgerAfter = (
            await priorPool.query<{ hash: string }>(
              `select hash from drizzle.__drizzle_migrations order by id`,
            )
          ).rows;
          expect(ledgerAfter).toEqual(ledgerBefore);
        },
      );
    }, 120_000);

    it("RN-07-09: recovering after 22012 fault rollback yields exact three-column diagnostic text/YES/true|1|1", async () => {
      await withPriorRn07Database(
        async ({
          pool: priorPool,
          dir,
          journal,
          position,
          migrationTag,
          originalSql,
          migrationHash,
          migrationWhen,
        }) => {
          await priorPool.query(
            `insert into mega_content_links
               (id, source_type, source_id, target_kind, target_id, context_summary)
             values
               ('rn07-recover-row', 'doc', 'doc-rec-1', 'doc', 'doc-rec-2', 'Recover test')`,
          );

          // Step 1: replay the same 22012 fault injection and verify rollback
          writeFileSync(
            join(dir, "meta/_journal.json"),
            JSON.stringify({ ...journal, entries: journal.entries.slice(0, position + 1) }),
          );
          writeFileSync(
            join(dir, `${migrationTag}.sql`),
            `${originalSql}\n--> statement-breakpoint\nSELECT 1 / 0;`,
          );
          const fault = await drizzleMigrate(drizzle(priorPool), { migrationsFolder: dir }).then(
            () => undefined,
            (error: unknown) => error,
          );
          expect(collectErrorCodes(fault)).toContain("22012");

          // Step 2: restore unmodified SQL and re-run migrator on the same instance
          writeFileSync(join(dir, `${migrationTag}.sql`), originalSql);
          await drizzleMigrate(drizzle(priorPool), { migrationsFolder: dir });

          // Step 3: run the exact three-column recovery diagnostic query
          const diagnostic = await priorPool.query<{
            col_def: string;
            hash_count: string;
            matched_count: string;
          }>(
            `select
               coalesce(
                 (select data_type||'/'||is_nullable||'/'||(column_default is null)
                    from information_schema.columns
                   where table_schema='public'
                     and table_name='mega_content_links'
                     and column_name='source_block_id'),
                 'absent'
               ) as col_def,
               (select count(*) from drizzle.__drizzle_migrations where hash=$1) as hash_count,
               (select count(*) from drizzle.__drizzle_migrations where hash=$1 and created_at=$2) as matched_count`,
            [migrationHash, migrationWhen],
          );
          expect(diagnostic.rows).toHaveLength(1);
          const row = diagnostic.rows[0]!;
          expect(row.col_def).toBe("text/YES/true");
          expect(row.hash_count).toBe("1");
          expect(row.matched_count).toBe("1");
          expect([row.col_def, row.hash_count, row.matched_count].join("|")).toBe(
            "text/YES/true|1|1",
          );
        },
      );
    }, 120_000);

    it("RN-07-10: legacy insert omitting source_block_id succeeds with NULL", async () => {
      await pool.query(
        `insert into mega_content_links
           (id, source_type, source_id, target_kind, target_id, context_summary)
         values
           ('rn07-legacy-insert', 'doc', 'doc-legacy-src', 'doc', 'doc-legacy-tgt', 'Legacy writer')`,
      );
      const inserted = await pool.query<{ id: string; source_block_id: string | null }>(
        `select id, source_block_id from mega_content_links where id = 'rn07-legacy-insert'`,
      );
      expect(inserted.rows).toHaveLength(1);
      expect(inserted.rows[0]!.source_block_id).toBeNull();
    });

    it("RN-07-11: pg_indexes on mega_content_links is unchanged before and after 0032", async () => {
      await withPriorRn07Database(async ({ pool: priorPool, dir, journal, position }) => {
        const readIndexes = async () =>
          (
            await priorPool.query<{ indexname: string; indexdef: string }>(
              `select indexname, indexdef
                 from pg_indexes
                where schemaname = 'public'
                  and tablename = 'mega_content_links'
                order by indexname`,
            )
          ).rows;

        const before = await readIndexes();
        expect(before.length).toBeGreaterThan(0);

        writeFileSync(
          join(dir, "meta/_journal.json"),
          JSON.stringify({ ...journal, entries: journal.entries.slice(0, position + 1) }),
        );
        await drizzleMigrate(drizzle(priorPool), { migrationsFolder: dir });

        const after = await readIndexes();
        expect(after).toEqual(before);
      });
    }, 120_000);
  },
);

type MigrationJournal = {
  entries: { idx: number; version: string; when: number; tag: string; breakpoints: boolean }[];
};

const RN07_MIGRATION_TAG = "0032_content_link_source_block";
const RN07_PRIOR_TAG = "0031_system_admin_audit";

function collectErrorCodes(error: unknown): unknown[] {
  const codes: unknown[] = [];
  for (
    let cause: unknown = error;
    cause && typeof cause === "object";
    cause = (cause as { cause?: unknown }).cause
  ) {
    codes.push((cause as { code?: unknown }).code);
  }
  return codes;
}

type MigrationFixture = {
  pool: Pool;
  dir: string;
  journal: MigrationJournal;
  position: number;
  migrationTag: string;
  originalSql: string;
  migrationHash: string;
  migrationWhen: number;
};

function withPriorRn07Database<T>(run: (ctx: MigrationFixture) => Promise<T>) {
  return withPriorDatabase(RN07_MIGRATION_TAG, RN07_PRIOR_TAG, run);
}

async function migrateAfterInterruption(ctx: MigrationFixture, verifyPrior: () => Promise<void>) {
  const { pool, dir, journal, position, migrationTag, originalSql, migrationHash, migrationWhen } = ctx;
  const migration = join(dir, migrationTag + ".sql");
  const migrate = () => drizzleMigrate(drizzle(pool), { migrationsFolder: dir });
  const ledger = async () => (await pool.query(
    "select hash, created_at from drizzle.__drizzle_migrations order by id",
  )).rows;
  const before = await ledger();
  expect(before).toHaveLength(position);
  await verifyPrior();
  expect(originalSql).not.toMatch(/\b(?:create\s+extension|grant)\b/i);
  writeFileSync(join(dir, "meta/_journal.json"), JSON.stringify({
    ...journal, entries: journal.entries.slice(0, position + 1),
  }));
  writeFileSync(migration, originalSql + "\n--> statement-breakpoint\nSELECT 1 / 0;");
  const failure = await migrate().then(() => [], collectErrorCodes);
  expect(failure).toContain("22012");
  expect(await ledger()).toEqual(before);
  await verifyPrior();

  writeFileSync(migration, originalSql);
  await migrate();
  const expected = [...before, { hash: migrationHash, created_at: String(migrationWhen) }];
  expect(await ledger()).toEqual(expected);
  await migrate();
  expect(await ledger()).toEqual(expected);
}

async function withPriorDatabase<T>(
  migrationTag: string,
  previousTag: string,
  run: (ctx: MigrationFixture) => Promise<T>,
): Promise<T> {
  const source = resolveMigrationsFolder();
  const journal = JSON.parse(readFileSync(join(source, "meta/_journal.json"), "utf8")) as MigrationJournal;
  const position = journal.entries.findIndex((entry) => entry.tag === migrationTag);
  expect(position).toBeGreaterThan(0);
  const entry = journal.entries[position]!;
  expect(journal.entries[position - 1]!.tag).toBe(previousTag);
  const originalSql = readFileSync(join(source, `${entry.tag}.sql`), "utf8");
  const migrationHash = createHash("sha256").update(originalSql).digest("hex");

  const dir = mkdtempSync(join(tmpdir(), "megaui-migrations-"));
  let isolated: IsolatedPostgres | undefined;
  let priorPool: Pool | undefined;
  let result!: T;
  let runError: unknown;
  let hasRunError = false;
  const cleanupErrors: unknown[] = [];

  try {
    cpSync(source, dir, { recursive: true });
    writeFileSync(
      join(dir, "meta/_journal.json"),
      JSON.stringify({ ...journal, entries: journal.entries.slice(0, position) }),
    );
    isolated = await createIsolatedPostgres();
    priorPool = new Pool({ connectionString: isolated.databaseUrl });
    priorPool.on("error", () => {});
    await drizzleMigrate(drizzle(priorPool), { migrationsFolder: dir });
    result = await run({
      pool: priorPool,
      dir,
      journal,
      position,
      migrationTag: entry.tag,
      originalSql,
      migrationHash,
      migrationWhen: entry.when,
    });
  } catch (error) {
    hasRunError = true;
    runError = error;
  } finally {
    try { await priorPool?.end(); } catch (error) { cleanupErrors.push(error); }
    try { await isolated?.destroy(); } catch (error) { cleanupErrors.push(error); }
    try { rmSync(dir, { recursive: true, force: true }); } catch (error) { cleanupErrors.push(error); }
  }

  if (hasRunError) {
    if (cleanupErrors.length > 0) {
      throw new AggregateError(
        [runError, ...cleanupErrors],
        "Migration test failed and isolated fixture cleanup also failed",
      );
    }
    throw runError;
  }
  if (cleanupErrors.length > 0) {
    throw new AggregateError(cleanupErrors, "Isolated migration fixture cleanup failed");
  }
  return result;
}

// Compile-time type helpers verified by `tsc --noEmit` (CMD-01)
type Equal<A, B> = (<T>() => T extends A ? 1 : 2) extends <T>() => T extends B ? 1 : 2
  ? true
  : false;
type Expect<T extends true> = T;

describe("RN-07: source_block_id migration files, schema metadata, and exported types", () => {
  it("RN-07-02: migrations directory has 0032_content_link_source_block.sql and no down files", async () => {
    const fs = await import("node:fs/promises");
    const entries = await fs.readdir(resolveMigrationsFolder());
    const sqlFiles = entries.filter((entry) => entry.endsWith(".sql"));
    expect(sqlFiles).toContain(`${RN07_MIGRATION_TAG}.sql`);
    expect(entries.filter((file) => /down/i.test(file))).toEqual([]);
  });

  it("RN-07-03: Drizzle megaContentLinks.sourceBlockId metadata matches text, nullable, no default", () => {
    const column = megaContentLinks.sourceBlockId;
    expect(column.name).toBe("source_block_id");
    expect(column.getSQLType()).toBe("text");
    expect(column.notNull).toBe(false);
    expect(column.hasDefault).toBe(false);
  });

  it("RN-07-04: 0032_snapshot.json prevId equals 0031_snapshot.json id", () => {
    const folder = resolveMigrationsFolder();
    const prev = JSON.parse(readFileSync(join(folder, "meta/0031_snapshot.json"), "utf8")) as {
      id: string;
    };
    const curr = JSON.parse(readFileSync(join(folder, "meta/0032_snapshot.json"), "utf8")) as {
      prevId: string;
    };
    expect(curr.prevId).toBe(prev.id);
  });

  it("RN-07-05: 0032_snapshot.json differs from 0031_snapshot.json solely by source_block_id column (plus id/prevId)", () => {
    const folder = resolveMigrationsFolder();
    const prev = JSON.parse(readFileSync(join(folder, "meta/0031_snapshot.json"), "utf8")) as {
      id: string;
      prevId: string;
      tables: Record<string, { columns: Record<string, unknown> }>;
    };
    const curr = JSON.parse(readFileSync(join(folder, "meta/0032_snapshot.json"), "utf8")) as {
      id: string;
      prevId: string;
      tables: Record<string, { columns: Record<string, unknown> }>;
    };
    prev.tables["public.mega_content_links"]!.columns.source_block_id = {
      name: "source_block_id",
      type: "text",
      primaryKey: false,
      notNull: false,
    };
    expect(curr).toEqual({ ...prev, id: curr.id, prevId: prev.id });
  });

  it("RN-07-12: legacy select row without sourceBlockId is assignable to exported MegaContentLink", () => {
    const legacyRow: MegaContentLink = {
      id: "link-legacy-1",
      sourceType: "doc",
      sourceId: "doc-1",
      targetKind: "doc",
      targetId: "doc-2",
      contextSummary: "legacy summary",
      createdAt: new Date("2026-11-30T00:00:00.000Z"),
    };
    expect(legacyRow.sourceBlockId).toBeUndefined();
  });

  it("RN-07-13: legacy insert row without sourceBlockId is assignable to exported NewMegaContentLink", () => {
    const legacyInsert: NewMegaContentLink = {
      id: "link-legacy-insert-1",
      sourceType: "doc",
      sourceId: "doc-1",
      targetKind: "doc",
      targetId: "doc-2",
      contextSummary: null,
    };
    expect(legacyInsert.sourceBlockId).toBeUndefined();
  });

  it("RN-07-14: MegaContentLink['sourceBlockId'] is strictly string | null | undefined", () => {
    type SourceBlockIdTypeCheck = Expect<
      Equal<MegaContentLink["sourceBlockId"], string | null | undefined>
    >;
    const typeCheck: SourceBlockIdTypeCheck = true;
    expect(typeCheck).toBe(true);
  });
});

describe("BOT-01: 0033_bot_tables_and_doc_epochs migration files and snapshot chain", () => {
  it("0033_snapshot.json chains directly from 0032_snapshot.json and has no down file", async () => {
    const fs = await import("node:fs/promises");
    const folder = resolveMigrationsFolder();
    const entries = await fs.readdir(folder);
    expect(entries).toContain("0033_bot_tables_and_doc_epochs.sql");
    expect(entries.filter((file) => /down/i.test(file))).toEqual([]);

    const prev = JSON.parse(readFileSync(join(folder, "meta/0032_snapshot.json"), "utf8")) as {
      id: string;
    };
    const curr = JSON.parse(readFileSync(join(folder, "meta/0033_snapshot.json"), "utf8")) as {
      prevId: string;
    };
    expect(curr.prevId).toBe(prev.id);
  });
});

describe.skipIf(!dockerAvailable)(
  "BOT-01: 0033 migration PG metadata, FK policies, idempotency, and interrupted recovery",
  () => {
    let isolated: IsolatedPostgres;
    let pool: Pool;

    beforeAll(async () => {
      isolated = await createIsolatedPostgres();
      await isolated.migrate();
      pool = new Pool({ connectionString: isolated.databaseUrl });
      pool.on("error", () => {});
    }, 120_000);

    afterAll(async () => {
      const errors: unknown[] = [];
      try { await pool?.end(); } catch (error) { errors.push(error); }
      try { await isolated?.destroy(); } catch (error) { errors.push(error); }
      if (errors.length) throw new AggregateError(errors, "BOT-01 migration fixture cleanup failed");
    }, 120_000);

    it("verifies column defaults, nullability, and all 9 ADR-BOT-01 foreign key delete policies in PG", async () => {
      const colRows = await pool.query<{
        table_name: string;
        column_name: string;
        is_nullable: string;
        column_default: string | null;
      }>(
        `select table_name, column_name, is_nullable, column_default
           from information_schema.columns
          where table_schema = 'public'
            and (
              (table_name = 'mega_docs' and column_name in ('actor_bot_id', 'bot_write_epoch', 'body_revision'))
              or (table_name = 'mega_doc_versions' and column_name = 'actor_bot_id')
              or (table_name = 'mega_messages' and column_name = 'actor_bot_id')
            )
          order by table_name, column_name`,
      );
      expect(colRows.rows).toEqual([
        { table_name: "mega_doc_versions", column_name: "actor_bot_id", is_nullable: "YES", column_default: null },
        { table_name: "mega_docs", column_name: "actor_bot_id", is_nullable: "YES", column_default: null },
        { table_name: "mega_docs", column_name: "body_revision", is_nullable: "NO", column_default: "1" },
        { table_name: "mega_docs", column_name: "bot_write_epoch", is_nullable: "NO", column_default: "1" },
        { table_name: "mega_messages", column_name: "actor_bot_id", is_nullable: "YES", column_default: null },
      ]);

      // confdeltype: r = RESTRICT, c = CASCADE, n = SET NULL
      const fkRows = await pool.query<{
        table_name: string;
        column_name: string;
        ref_table: string;
        del_type: string;
      }>(
        `select src.relname as table_name,
                att.attname as column_name,
                ref.relname as ref_table,
                con.confdeltype::text as del_type
           from pg_constraint con
           join pg_class src on src.oid = con.conrelid
           join pg_class ref on ref.oid = con.confrelid
           join pg_namespace nsp on nsp.oid = src.relnamespace
           join pg_attribute att on att.attrelid = src.oid and att.attnum = con.conkey[1]
          where nsp.nspname = 'public'
            and con.contype = 'f'
            and (
              src.relname in ('mega_bots', 'mega_bot_tokens', 'mega_bot_grants', 'mega_bot_grant_resources')
              or att.attname = 'actor_bot_id'
            )
          order by src.relname, att.attname`,
      );
      expect(fkRows.rows).toEqual([
        { table_name: "mega_bot_grant_resources", column_name: "grant_id", ref_table: "mega_bot_grants", del_type: "c" },
        { table_name: "mega_bot_grants", column_name: "bot_id", ref_table: "mega_bots", del_type: "r" },
        { table_name: "mega_bot_grants", column_name: "user_id", ref_table: "user", del_type: "r" },
        { table_name: "mega_bot_tokens", column_name: "bot_id", ref_table: "mega_bots", del_type: "r" },
        { table_name: "mega_bot_tokens", column_name: "created_by", ref_table: "user", del_type: "r" },
        { table_name: "mega_bots", column_name: "created_by", ref_table: "user", del_type: "r" },
        { table_name: "mega_doc_versions", column_name: "actor_bot_id", ref_table: "mega_bots", del_type: "n" },
        { table_name: "mega_docs", column_name: "actor_bot_id", ref_table: "mega_bots", del_type: "n" },
        { table_name: "mega_messages", column_name: "actor_bot_id", ref_table: "mega_bots", del_type: "n" },
      ]);
    });

    it("is idempotent on repeated drizzleMigrate runs and leaves zero partial residue after an interrupted 0033 attempt", async () => {
      // Idempotent re-run on already-migrated DB
      const db = drizzle(pool);
      await drizzleMigrate(db, { migrationsFolder: resolveMigrationsFolder() });
      expect(await readPublicTables(pool)).toEqual([...EXPECTED_PUBLIC_TABLES]);

      // Interrupted-recovery proof: migrate up to 0032 on a fresh isolated DB,
      // abort a synthetic failing 0033 transaction, verify zero partial tables/columns,
      // then run the real full migration folder cleanly.
      const recoveryPg = await createIsolatedPostgres();
      const recPool = new Pool({ connectionString: recoveryPg.databaseUrl });
      recPool.on("error", () => {});
      const tempDir = mkdtempSync(join(tmpdir(), "megaui-bot01-recovery-"));
      try {
        cpSync(resolveMigrationsFolder(), tempDir, { recursive: true });
        const journalPath = join(tempDir, "meta/_journal.json");
        const journal = JSON.parse(readFileSync(journalPath, "utf8")) as {
          entries: Array<{ idx: number; tag: string }>;
        };
        const upTo32 = {
          ...journal,
          entries: journal.entries.filter((e) => e.idx <= 32),
        };
        writeFileSync(journalPath, JSON.stringify(upTo32, null, 2));

        const recDb = drizzle(recPool);
        await drizzleMigrate(recDb, { migrationsFolder: tempDir });
        const tablesBefore = await readPublicTables(recPool);
        expect(tablesBefore).not.toContain("mega_bots");

        // Simulate an interrupted 0033 run via a rolled-back transaction
        const client = await recPool.connect();
        try {
          await client.query("BEGIN");
          const sql33 = readFileSync(
            join(resolveMigrationsFolder(), "0033_bot_tables_and_doc_epochs.sql"),
            "utf8",
          );
          await client.query(sql33);
          await client.query("ROLLBACK");
        } finally {
          client.release();
        }
        // Zero partial residue after rollback
        const tablesAfterAbort = await readPublicTables(recPool);
        expect(tablesAfterAbort).not.toContain("mega_bots");
        expect(tablesAfterAbort).not.toContain("mega_bot_tokens");
        expect(tablesAfterAbort).not.toContain("mega_bot_grants");
        expect(tablesAfterAbort).not.toContain("mega_bot_grant_resources");

        // Recovery via real full migrations succeeds cleanly
        await drizzleMigrate(recDb, { migrationsFolder: resolveMigrationsFolder() });
        expect(await readPublicTables(recPool)).toEqual([...EXPECTED_PUBLIC_TABLES]);
      } finally {
        rmSync(tempDir, { recursive: true, force: true });
        await recPool.end().catch(() => {});
        await recoveryPg.destroy();
      }
    }, 120_000);

    it("BOT-31: 0034_bot_delete_triggers forbids DELETE/TRUNCATE on bot tables without hardcoding roles", async () => {
      const sql34 = readFileSync(
        join(resolveMigrationsFolder(), "0034_bot_delete_triggers.sql"),
        "utf8",
      );
      expect(sql34).not.toMatch(/(?:^|\n)\s*(?:CREATE\s+ROLE|GRANT\s+|REVOKE\s+)/i);
      expect(sql34).not.toMatch(/\b(megaui_app|megaui_admin)\b/i);

      // Idempotent re-run
      await drizzleMigrate(drizzle(pool), { migrationsFolder: resolveMigrationsFolder() });

      // Seed user -> bot -> token -> grant -> grant_resource inside rolled-back verification or isolated rows
      await pool.query(
        `insert into "user" (id, name, email, email_verified, created_at, updated_at)
         values ('bot31-u1', 'Bot31 User', 'bot31@example.com', true, now(), now())
         on conflict (id) do nothing`,
      );
      await pool.query(
        `insert into mega_bots (id, slug, display_name, created_by)
         values ('bot31-b1', 'bot31-slug', 'Bot 31', 'bot31-u1')
         on conflict (id) do nothing`,
      );
      await pool.query(
        `insert into mega_bot_tokens (id, bot_id, token_prefix, token_hash, created_by)
         values ('bot31-t1', 'bot31-b1', 'mbot_test', repeat('a', 64), 'bot31-u1')
         on conflict (id) do nothing`,
      );
      await pool.query(
        `insert into mega_bot_grants (id, bot_id, user_id, grant_prefix, grant_hash, expires_at)
         values ('bot31-g1', 'bot31-b1', 'bot31-u1', 'mgrant_test', repeat('b', 64), now() + interval '30 minutes')
         on conflict (id) do nothing`,
      );
      await pool.query(
        `insert into mega_bot_grant_resources (id, grant_id, resource_type, resource_id)
         values ('bot31-r1', 'bot31-g1', 'doc', 'doc-1')
         on conflict (id) do nothing`,
      );

      for (const stmt of [
        "delete from mega_bots where id = 'bot31-b1'",
        "truncate mega_bots cascade",
        "delete from mega_bot_tokens where id = 'bot31-t1'",
        "truncate mega_bot_tokens",
        "delete from mega_bot_grants where id = 'bot31-g1'",
        "truncate mega_bot_grants cascade",
        "truncate mega_bot_grant_resources",
      ]) {
        await expect(pool.query(stmt)).rejects.toThrow(/forbidden \(soft-revoke only\)/);
      }
    });
  },
);
