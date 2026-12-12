import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createDatabaseClient,
  megaContentBlocks,
  megaContentBlockVariants,
  megaContentContainerTypes,
  type Database,
} from "@megaui/database";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  createBlocksRepo,
  deleteBlocksForDoc,
  extractBlocksFromEditorState,
  listBlockAncestorPaths,
  listBlocksForDoc,
  rebuildDocBlocks,
  type BlockAncestorPathKey,
} from "./blocks";

describe("extractBlocksFromEditorState (EG-03, pure)", () => {
  it("returns an empty list for a document with no indexable blocks", () => {
    expect(extractBlocksFromEditorState('{"root":{"children":[]}}')).toEqual([]);
  });

  it("returns an empty list for invalid JSON", () => {
    expect(extractBlocksFromEditorState("not json")).toEqual([]);
  });

  it("extracts a nested mega-block tree with depth and parentBlockId", () => {
    const body = JSON.stringify({
      root: {
        children: [
          {
            type: "mega-block",
            blockId: "blk_a_______",
            variant: "h1",
            children: [{ type: "text", text: "Heading" }],
          },
          {
            type: "mega-block",
            blockId: "blk_b_______",
            variant: "text",
            listKind: "bullet",
            children: [
              { type: "text", text: "Child bullet" },
              {
                type: "mega-block",
                blockId: "blk_c_______",
                variant: "todo",
                todoChecked: true,
                children: [{ type: "text", text: "Nested todo" }],
              },
            ],
          },
        ],
      },
    });
    const blocks = extractBlocksFromEditorState(body);
    expect(blocks).toHaveLength(3);
    const byId = new Map(blocks.map((block) => [block.blockId, block]));
    expect(byId.get("blk_a_______")).toMatchObject({ depth: 0, parentBlockId: null, variant: "heading", textSummary: "Heading" });
    expect(byId.get("blk_b_______")).toMatchObject({ depth: 0, parentBlockId: null, variant: "bullet" });
    expect(byId.get("blk_c_______")).toMatchObject({ depth: 1, parentBlockId: "blk_b_______", variant: "todo" });
  });

  it("keeps inline content in ancestor labels without absorbing child rows or code", () => {
    const blocks = extractBlocksFromEditorState(JSON.stringify({
      root: { children: [{
        type: "mega-block", blockId: "parent", children: [
          { type: "text", text: "Parent " },
          { type: "link", children: [{ type: "text", text: "link" }] },
          { type: "mega-block", blockId: "child", children: [{ type: "text", text: "Child" }] },
          { type: "mega-code-block", blockId: "code", children: [{ type: "text", text: "raw" }] },
          { type: "mega-outline-table", children: [{ type: "text", text: "cell" }] },
        ],
      }] },
    }));
    expect(blocks.map(({ textSummary, pathParts }) => [textSummary, pathParts])).toEqual([
      ["Parent link", []], ["Child", ["Parent link"]], ["raw", ["Parent link"]],
    ]);
  });

  it("maps code/table/hr leaf containers and truncates long text summaries", () => {
    const longText = "x".repeat(500);
    const body = JSON.stringify({
      root: {
        children: [
          { type: "mega-code-block", blockId: "blk_code____", children: [{ type: "text", text: longText }] },
          { type: "mega-table-block", blockId: "blk_table___", children: [] },
          { type: "mega-hr-block", blockId: "blk_hr______", children: [] },
        ],
      },
    });
    const blocks = extractBlocksFromEditorState(body);
    const byId = new Map(blocks.map((block) => [block.blockId, block]));
    expect(byId.get("blk_code____")?.variant).toBe("code");
    expect(byId.get("blk_code____")?.textSummary.length).toBeLessThanOrEqual(120);
    expect(byId.get("blk_table___")?.variant).toBe("paragraph");
    expect(byId.get("blk_hr______")?.variant).toBe("paragraph");
  });

  it("skips non-indexable wrapper nodes but still descends into their children", () => {
    const body = JSON.stringify({
      root: {
        children: [
          {
            type: "some-wrapper",
            children: [{ type: "mega-block", blockId: "blk_deep____", variant: "text", children: [] }],
          },
        ],
      },
    });
    const blocks = extractBlocksFromEditorState(body);
    expect(blocks.map((b) => b.blockId)).toEqual(["blk_deep____"]);
    expect(blocks[0]?.depth).toBe(0);
    expect(blocks[0]?.parentBlockId).toBeNull();
  });
});

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] docs/blocks.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] docs/blocks.test.ts: DATABASE_URL is unset — skipping PG blocks suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

describe.skipIf(!adminDatabaseUrl)("createBlocksRepo (EG-03, throwaway PG)", () => {
  const testDbName = `megaui_test_blocks_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  let adminPool: import("pg").Pool;
  let connectionString: string;

  beforeAll(async () => {
    const { Pool } = await import("pg");
    adminPool = new Pool({ connectionString: adminDatabaseUrl });
    await adminPool.query(`CREATE DATABASE "${testDbName}"`);
    connectionString = oneShotDatabaseUrl(adminDatabaseUrl!, testDbName);
    const migratePool = new Pool({ connectionString });
    try {
      await migrate(
        (await import("drizzle-orm/node-postgres")).drizzle(migratePool),
        { migrationsFolder },
      );
    } finally {
      await migratePool.end();
    }
  });

  afterAll(async () => {
    await adminPool.query(
      `SELECT pg_terminate_backend(pid) FROM pg_stat_activity WHERE datname = $1 AND pid <> pg_backend_pid()`,
      [testDbName],
    );
    await adminPool.query(`DROP DATABASE IF EXISTS "${testDbName}"`);
    await adminPool.end();
  });

  it("rebuilds, lists, and full-replaces the block index for a source, then deletes it", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const repo = createBlocksRepo(client.db);
      const docId = "doc_blocks_1";

      const bodyV1 = JSON.stringify({
        root: {
          children: [{ type: "mega-block", blockId: "blk_1_______", variant: "text", children: [{ type: "text", text: "First" }] }],
        },
      });
      const extractedV1 = await rebuildDocBlocks(repo, docId, bodyV1);
      expect(extractedV1).toHaveLength(1);

      const listed = await listBlocksForDoc(repo, docId);
      expect(listed).toHaveLength(1);
      expect(listed[0]).toMatchObject({ blockId: "blk_1_______", textSummary: "First" });

      // Full replace: rebuilding with a different body drops the stale block row.
      const bodyV2 = JSON.stringify({
        root: {
          children: [{ type: "mega-block", blockId: "blk_2_______", variant: "quote", children: [{ type: "text", text: "Second" }] }],
        },
      });
      await rebuildDocBlocks(repo, docId, bodyV2);
      const relisted = await listBlocksForDoc(repo, docId);
      expect(relisted.map((row) => row.blockId)).toEqual(["blk_2_______"]);

      await deleteBlocksForDoc(repo, docId);
      expect(await listBlocksForDoc(repo, docId)).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it("scopes rebuild/list/delete by (sourceType, sourceId) independently", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const repo = createBlocksRepo(client.db);
      const body = JSON.stringify({
        root: { children: [{ type: "mega-block", blockId: "blk_shared__", variant: "text", children: [] }] },
      });
      await repo.rebuildForSource(megaContentContainerTypes.DOC, "doc_a", body);
      await repo.rebuildForSource(megaContentContainerTypes.DOC, "doc_b", body);

      expect(await listBlocksForDoc(repo, "doc_a")).toHaveLength(1);
      expect(await listBlocksForDoc(repo, "doc_b")).toHaveLength(1);

      await deleteBlocksForDoc(repo, "doc_a");
      expect(await listBlocksForDoc(repo, "doc_a")).toEqual([]);
      expect(await listBlocksForDoc(repo, "doc_b")).toHaveLength(1);
    } finally {
      await client.close();
    }
  });

  it("RN-33-14 indexes inline-format blocks as their plain text", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const repo = createBlocksRepo(client.db);
      const body = readFileSync(new URL("../../../../content/src/nodes/__fixtures__/inline-format-doc.json", import.meta.url), "utf8");
      await rebuildDocBlocks(repo, "doc_inline_fmt", body);
      const listed = await listBlocksForDoc(repo, "doc_inline_fmt");
      const summary = new Map(listed.map((row) => [row.blockId, row.textSummary]));
      expect(["boldblock001", "italblock001", "highblock001", "strikblock01", "codeblock001", "bothblock001"].map((id) => summary.get(id))).toEqual([
        "粗体",
        "斜体",
        "高亮",
        "删除线",
        "__init__",
        "粗斜",
      ]);
    } finally {
      await client.close();
    }
  });

  type RecordedQuery = {
    sqlText: string;
    serializedRowsLength: number;
  };

  function createInstrumentedDb(url: string) {
    const pool = new Pool({ connectionString: url });
    const queries: RecordedQuery[] = [];
    let recording = false;

    const extractSqlText = (firstArg: unknown): string => {
      if (typeof firstArg === "string") return firstArg;
      if (firstArg && typeof firstArg === "object" && "text" in firstArg) {
        return String((firstArg as { text?: unknown }).text ?? "");
      }
      return "";
    };

    const wrapQueryFn = <T extends (...args: unknown[]) => unknown>(target: object, fn: T): T =>
      (function wrappedQuery(this: unknown, ...args: unknown[]) {
        const result = Reflect.apply(fn, target, args);
        if (!recording) return result;
        const sqlText = extractSqlText(args[0]);
        if (result && typeof (result as PromiseLike<unknown>).then === "function") {
          return (result as Promise<{ rows?: unknown[] }>).then((resolved) => {
            queries.push({
              sqlText,
              serializedRowsLength: JSON.stringify(resolved?.rows ?? []).length,
            });
            return resolved;
          });
        }
        return result;
      }) as unknown as T;

    const wrapClient = (client: PoolClient): PoolClient =>
      new Proxy(client, {
        get(target, prop, receiver) {
          const value = Reflect.get(target, prop, receiver);
          if (prop === "query" && typeof value === "function") {
            return wrapQueryFn(target, value);
          }
          return typeof value === "function" ? value.bind(target) : value;
        },
      });

    const proxiedPool = new Proxy(pool, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver);
        if (prop === "query" && typeof value === "function") {
          return wrapQueryFn(target, value);
        }
        if (prop === "connect" && typeof value === "function") {
          return async (...args: unknown[]) => {
            const client = (await Reflect.apply(value, target, args)) as PoolClient;
            return wrapClient(client);
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

    const db = drizzle(proxiedPool) as unknown as Database;
    return {
      db,
      queries,
      startRecording() {
        queries.length = 0;
        recording = true;
      },
      stopRecording() {
        recording = false;
      },
      async close() {
        await pool.end();
      },
    };
  }

  type SeedBlockInput = {
    sourceType: string;
    sourceId: string;
    blockId: string;
    parentBlockId: string | null;
    depth: number;
    textSummary: string | null;
  };

  async function seedBlocks(db: Database, rows: readonly SeedBlockInput[]) {
    if (rows.length === 0) return;
    const now = new Date();
    const BATCH = 200;
    for (let i = 0; i < rows.length; i += BATCH) {
      const slice = rows.slice(i, i + BATCH);
      await db.insert(megaContentBlocks).values(
        slice.map((row) => ({
          id: `rn08_${row.sourceType}_${row.sourceId}_${row.blockId}`,
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          blockId: row.blockId,
          parentBlockId: row.parentBlockId,
          depth: row.depth,
          variant: megaContentBlockVariants.PARAGRAPH,
          textSummary: row.textSummary,
          createdAt: now,
          updatedAt: now,
        })),
      );
    }
  }

  function makeChainRows(
    sourceType: string,
    sourceId: string,
    prefix: string,
    ancestorCount: number,
  ): { rows: SeedBlockInput[]; leafBlockId: string; expectedPath: string[] } {
    const rows: SeedBlockInput[] = [];
    const expectedPath: string[] = [];
    let parentId: string | null = null;
    for (let i = 0; i < ancestorCount; i += 1) {
      const blockId = `${prefix}_a_${String(i).padStart(2, "0")}`;
      const summary = `${prefix} level ${i}`;
      rows.push({
        sourceType,
        sourceId,
        blockId,
        parentBlockId: parentId,
        depth: i,
        textSummary: summary,
      });
      expectedPath.push(summary);
      parentId = blockId;
    }
    const leafBlockId = `${prefix}_leaf`;
    rows.push({
      sourceType,
      sourceId,
      blockId: leafBlockId,
      parentBlockId: parentId,
      depth: ancestorCount,
      textSummary: `${prefix} leaf`,
    });
    return { rows, leafBlockId, expectedPath };
  }

  it("RN-08-01: returns all non-empty ancestor summaries outer-to-inner for a nested block", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const sourceId = "rn08_01_doc";
      await seedBlocks(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_01_r", parentBlockId: null, depth: 0, textSummary: "Root" },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_01_m", parentBlockId: "rn08_01_r", depth: 1, textSummary: "Middle" },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_01_l", parentBlockId: "rn08_01_m", depth: 2, textSummary: "Leaf" },
      ]);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_01_l" },
      ]);
      expect(paths).toEqual([["Root", "Middle"]]);
    } finally {
      await client.close();
    }
  });

  it("RN-08-02: root block with no parent is locatable with an empty ancestor path", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const sourceId = "rn08_02_doc";
      await seedBlocks(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_02_r", parentBlockId: null, depth: 0, textSummary: "Only Root" },
      ]);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_02_r" },
      ]);
      expect(paths).toEqual([[]]);
    } finally {
      await client.close();
    }
  });

  it("RN-08-03: skips an ancestor with NULL summary while keeping remaining ancestors in order", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const sourceId = "rn08_03_doc";
      await seedBlocks(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_03_a", parentBlockId: null, depth: 0, textSummary: "Outer" },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_03_b", parentBlockId: "rn08_03_a", depth: 1, textSummary: null },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_03_c", parentBlockId: "rn08_03_b", depth: 2, textSummary: "Inner" },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_03_d", parentBlockId: "rn08_03_c", depth: 3, textSummary: "Target" },
      ]);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_03_d" },
      ]);
      expect(paths).toEqual([["Outer", "Inner"]]);
    } finally {
      await client.close();
    }
  });

  it("RN-08-04: non-root block whose ancestors all have NULL summaries is locatable with empty path", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const sourceId = "rn08_04_doc";
      await seedBlocks(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_04_a", parentBlockId: null, depth: 0, textSummary: null },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_04_b", parentBlockId: "rn08_04_a", depth: 1, textSummary: null },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_04_c", parentBlockId: "rn08_04_b", depth: 2, textSummary: "Leaf" },
      ]);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "rn08_04_c" },
      ]);
      expect(paths).toEqual([[]]);
    } finally {
      await client.close();
    }
  });

  it("RN-08-05: scopes identically named block and parent IDs strictly by source_id", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      await seedBlocks(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_05_docA", blockId: "shared_root", parentBlockId: null, depth: 0, textSummary: "Doc A Root" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_05_docA", blockId: "shared_leaf", parentBlockId: "shared_root", depth: 1, textSummary: "Doc A Leaf" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_05_docB", blockId: "shared_root", parentBlockId: null, depth: 0, textSummary: "Doc B Root" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_05_docB", blockId: "shared_leaf", parentBlockId: "shared_root", depth: 1, textSummary: "Doc B Leaf" },
      ]);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_05_docA", blockId: "shared_leaf" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_05_docB", blockId: "shared_leaf" },
      ]);
      expect(paths[0]).toEqual(["Doc A Root"]);
      expect(paths[1]).toEqual(["Doc B Root"]);
    } finally {
      await client.close();
    }
  });

  it("RN-08-06: scopes identically named source_id, block_id, and parent_block_id strictly by source_type", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const sharedSourceId = "rn08_06_shared";
      await seedBlocks(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: sharedSourceId, blockId: "same_root", parentBlockId: null, depth: 0, textSummary: "Doc Ancestor" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: sharedSourceId, blockId: "same_leaf", parentBlockId: "same_root", depth: 1, textSummary: "Doc Leaf" },
        { sourceType: megaContentContainerTypes.CL, sourceId: sharedSourceId, blockId: "same_root", parentBlockId: null, depth: 0, textSummary: "CL Ancestor" },
        { sourceType: megaContentContainerTypes.CL, sourceId: sharedSourceId, blockId: "same_leaf", parentBlockId: "same_root", depth: 1, textSummary: "CL Leaf" },
      ]);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: sharedSourceId, blockId: "same_leaf" },
        { sourceType: megaContentContainerTypes.CL, sourceId: sharedSourceId, blockId: "same_leaf" },
      ]);
      expect(paths[0]).toEqual(["Doc Ancestor"]);
      expect(paths[1]).toEqual(["CL Ancestor"]);
    } finally {
      await client.close();
    }
  });

  it("RN-08-07: serialized query result size does not grow when 500 unrelated sibling blocks are present", async () => {
    const instrumented = createInstrumentedDb(connectionString);
    try {
      const sourceId = "rn08_07_siblings";
      const baseRows: SeedBlockInput[] = [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "sib_root", parentBlockId: null, depth: 0, textSummary: "Parent" },
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: "sib_target", parentBlockId: "sib_root", depth: 1, textSummary: "Target" },
      ];
      const key: BlockAncestorPathKey = {
        sourceType: megaContentContainerTypes.DOC,
        sourceId,
        blockId: "sib_target",
      };

      // Fixture 1: only target and its ancestor
      await instrumented.db.delete(megaContentBlocks);
      await seedBlocks(instrumented.db, baseRows);
      instrumented.startRecording();
      const firstResult = await listBlockAncestorPaths(instrumented.db, [key]);
      instrumented.stopRecording();
      const firstQueries = instrumented.queries.slice();
      expect(firstResult).toEqual([["Parent"]]);
      expect(firstQueries.length).toBeGreaterThanOrEqual(1);
      expect(firstQueries.some((q) => /^\s*(begin|commit|rollback)\b/i.test(q.sqlText))).toBe(false);
      const firstTotalBytes = firstQueries.reduce((acc, q) => acc + q.serializedRowsLength, 0);

      // Fixture 2: clear blocks, re-insert exact same target+ancestor plus 500 unrelated siblings
      await instrumented.db.delete(megaContentBlocks);
      const siblingRows: SeedBlockInput[] = Array.from({ length: 500 }, (_, i) => ({
        sourceType: megaContentContainerTypes.DOC,
        sourceId,
        blockId: `sib_extra_${String(i).padStart(3, "0")}`,
        parentBlockId: "sib_root",
        depth: 1,
        textSummary: `Unrelated sibling ${i} with extra payload text`,
      }));
      await seedBlocks(instrumented.db, [...baseRows, ...siblingRows]);
      instrumented.startRecording();
      const secondResult = await listBlockAncestorPaths(instrumented.db, [key]);
      instrumented.stopRecording();
      const secondQueries = instrumented.queries.slice();
      expect(secondResult).toEqual([["Parent"]]);
      expect(secondQueries.some((q) => /^\s*(begin|commit|rollback)\b/i.test(q.sqlText))).toBe(false);
      const secondTotalBytes = secondQueries.reduce((acc, q) => acc + q.serializedRowsLength, 0);

      expect(secondTotalBytes).toBe(firstTotalBytes);
    } finally {
      await instrumented.close();
    }
  });

  it("RN-08-08: four call shapes each return expected paths in 1 or 2 SQL statements with no explicit transaction", async () => {
    const instrumented = createInstrumentedDb(connectionString);
    try {
      await instrumented.db.delete(megaContentBlocks);

      // 1) Single root block
      const rootSource = "rn08_08_root";
      await seedBlocks(instrumented.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: rootSource, blockId: "r0", parentBlockId: null, depth: 0, textSummary: "R0" },
      ]);
      instrumented.startRecording();
      const resRoot = await listBlockAncestorPaths(instrumented.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: rootSource, blockId: "r0" },
      ]);
      instrumented.stopRecording();
      expect(resRoot).toEqual([[]]);
      expect(instrumented.queries.length).toBeGreaterThanOrEqual(1);
      expect(instrumented.queries.length).toBeLessThanOrEqual(2);
      expect(instrumented.queries.some((q) => /^\s*(begin|commit|rollback)\b/i.test(q.sqlText))).toBe(false);

      // 2) Single 64-ancestor block
      const deepSource = "rn08_08_deep64";
      const deep64 = makeChainRows(megaContentContainerTypes.DOC, deepSource, "d64", 64);
      await seedBlocks(instrumented.db, deep64.rows);
      instrumented.startRecording();
      const resDeep64 = await listBlockAncestorPaths(instrumented.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: deepSource, blockId: deep64.leafBlockId },
      ]);
      instrumented.stopRecording();
      expect(resDeep64).toEqual([deep64.expectedPath]);
      expect(instrumented.queries.length).toBeGreaterThanOrEqual(1);
      expect(instrumented.queries.length).toBeLessThanOrEqual(2);
      expect(instrumented.queries.some((q) => /^\s*(begin|commit|rollback)\b/i.test(q.sqlText))).toBe(false);

      // 3) 200 keys in 1 source (containing both root blocks and a 64-ancestor block)
      const singleSource = "rn08_08_single200";
      const singleDeep = makeChainRows(megaContentContainerTypes.DOC, singleSource, "s200d", 64);
      const singleRoots: SeedBlockInput[] = Array.from({ length: 199 }, (_, i) => ({
        sourceType: megaContentContainerTypes.DOC,
        sourceId: singleSource,
        blockId: `s200r_${i}`,
        parentBlockId: null,
        depth: 0,
        textSummary: `Single Root ${i}`,
      }));
      await seedBlocks(instrumented.db, [...singleDeep.rows, ...singleRoots]);
      const single200Keys: BlockAncestorPathKey[] = [
        { sourceType: megaContentContainerTypes.DOC, sourceId: singleSource, blockId: singleDeep.leafBlockId },
        ...singleRoots.map((row) => ({
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          blockId: row.blockId,
        })),
      ];
      instrumented.startRecording();
      const resSingle200 = await listBlockAncestorPaths(instrumented.db, single200Keys);
      instrumented.stopRecording();
      expect(resSingle200).toEqual([singleDeep.expectedPath, ...Array.from({ length: 199 }, () => [])]);
      expect(instrumented.queries.length).toBeGreaterThanOrEqual(1);
      expect(instrumented.queries.length).toBeLessThanOrEqual(2);
      expect(instrumented.queries.some((q) => /^\s*(begin|commit|rollback)\b/i.test(q.sqlText))).toBe(false);

      // 4) 200 keys across multiple sources (containing both root blocks and a 64-ancestor block)
      const multiDeepSource = "rn08_08_multi_deep";
      const multiDeep = makeChainRows(megaContentContainerTypes.DOC, multiDeepSource, "m200d", 64);
      const multiRoots: SeedBlockInput[] = Array.from({ length: 199 }, (_, i) => ({
        sourceType: megaContentContainerTypes.DOC,
        sourceId: `rn08_08_multi_src_${i % 10}`,
        blockId: `m200r_${i}`,
        parentBlockId: null,
        depth: 0,
        textSummary: `Multi Root ${i}`,
      }));
      await seedBlocks(instrumented.db, [...multiDeep.rows, ...multiRoots]);
      const multi200Keys: BlockAncestorPathKey[] = [
        { sourceType: megaContentContainerTypes.DOC, sourceId: multiDeepSource, blockId: multiDeep.leafBlockId },
        ...multiRoots.map((row) => ({
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          blockId: row.blockId,
        })),
      ];
      instrumented.startRecording();
      const resMulti200 = await listBlockAncestorPaths(instrumented.db, multi200Keys);
      instrumented.stopRecording();
      expect(resMulti200).toEqual([multiDeep.expectedPath, ...Array.from({ length: 199 }, () => [])]);
      expect(instrumented.queries.length).toBeGreaterThanOrEqual(1);
      expect(instrumented.queries.length).toBeLessThanOrEqual(2);
      expect(instrumented.queries.some((q) => /^\s*(begin|commit|rollback)\b/i.test(q.sqlText))).toBe(false);
    } finally {
      await instrumented.close();
    }
  });

  it("RN-08-09: throws RangeError when passed 201 keys", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const keys: BlockAncestorPathKey[] = Array.from({ length: 201 }, (_, i) => ({
        sourceType: megaContentContainerTypes.DOC,
        sourceId: "rn08_09_doc",
        blockId: `k_${i}`,
      }));
      await expect(listBlockAncestorPaths(client.db, keys)).rejects.toThrow(RangeError);
    } finally {
      await client.close();
    }
  });

  it("RN-08-10: block with exactly 64 ancestors is locatable with 64 path segments", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const sourceId = "rn08_10_doc";
      const chain = makeChainRows(megaContentContainerTypes.DOC, sourceId, "c64", 64);
      await seedBlocks(client.db, chain.rows);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: chain.leafBlockId },
      ]);
      expect(paths).toEqual([chain.expectedPath]);
      expect(paths[0]).toHaveLength(64);
    } finally {
      await client.close();
    }
  });

  it("RN-08-11: block with 65 ancestors exceeds read budget and returns null", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const sourceId = "rn08_11_doc";
      const chain = makeChainRows(megaContentContainerTypes.DOC, sourceId, "c65", 65);
      await seedBlocks(client.db, chain.rows);
      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId, blockId: chain.leafBlockId },
      ]);
      expect(paths).toEqual([null]);
    } finally {
      await client.close();
    }
  });

  it("RN-08-12: isolates locatable, missing, broken-chain (with cross-source_id and cross-source_type decoys), and cyclic keys in one batch", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      await seedBlocks(client.db, [
        // 1. Locatable key
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_ok", blockId: "ok_root", parentBlockId: null, depth: 0, textSummary: "OK Root" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_ok", blockId: "ok_leaf", parentBlockId: "ok_root", depth: 1, textSummary: "OK Leaf" },

        // 3. Broken doc chain A + decoy with same blockId in another source_id
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_brokenA", blockId: "brokenA_leaf", parentBlockId: "missing_parent_A", depth: 1, textSummary: "Broken A" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_decoyA", blockId: "missing_parent_A", parentBlockId: null, depth: 0, textSummary: "DECOY_CROSS_SOURCE_ID" },

        // 4. Broken doc chain B + decoy with same source_id and blockId in CL source_type
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_brokenB", blockId: "brokenB_leaf", parentBlockId: "missing_parent_B", depth: 1, textSummary: "Broken B" },
        { sourceType: megaContentContainerTypes.CL, sourceId: "rn08_12_brokenB", blockId: "missing_parent_B", parentBlockId: null, depth: 0, textSummary: "DECOY_CROSS_SOURCE_TYPE" },

        // 5. Cycle between two blocks
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_cycle", blockId: "cyc_1", parentBlockId: "cyc_2", depth: 1, textSummary: "Cycle 1" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_cycle", blockId: "cyc_2", parentBlockId: "cyc_1", depth: 1, textSummary: "Cycle 2" },
      ]);

      const paths = await listBlockAncestorPaths(client.db, [
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_ok", blockId: "ok_leaf" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_ok", blockId: "does_not_exist" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_brokenA", blockId: "brokenA_leaf" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_brokenB", blockId: "brokenB_leaf" },
        { sourceType: megaContentContainerTypes.DOC, sourceId: "rn08_12_cycle", blockId: "cyc_1" },
      ]);

      expect(paths[0]).toEqual(["OK Root"]);
      expect(paths[1]).toBeNull();
      expect(paths[2]).toBeNull();
      expect(paths[3]).toBeNull();
      expect(paths[4]).toBeNull();
    } finally {
      await client.close();
    }
  });
});
