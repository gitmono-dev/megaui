import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createDatabaseClient,
  megaClComments,
  megaClLinks,
  megaCls,
  megaClPublicIds,
  megaClCiStatuses,
  megaClMergeStates,
  megaClStates,
  megaContentBlocks,
  megaContentBlockVariants,
  megaContentContainerTypes,
  megaContentLinks,
  megaDocCollaborators,
  megaDocComments,
  megaDocs,
  megaDocStatus,
  megaIssueComments,
  megaIssuePriorities,
  megaIssues,
  megaIssueStates,
  type Database,
} from "@megaui/database";
import { drizzle } from "drizzle-orm/node-postgres";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { and, eq, sql } from "drizzle-orm";
import { Pool, type PoolClient } from "pg";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";
import { MegaNotFoundError, MegaUnauthorizedError } from "../../errors";
import type { BacklinkItem as RootBacklinkItem, LinksRepo as RootLinksRepo } from "../../index";
import { seedMegaDatabase } from "../../seed";
import { SAMPLE_DOC, USERS } from "../../testing/fixtures";
import { createAclService } from "../acl";
import { createBlocksRepo, listBlockAncestorPaths } from "./blocks";
import {
  createLinksRepo,
  countReadableBlockReferences,
  documentCLReferences,
  encodeBlockTargetId,
  extractRefsFromEditorState,
  getTitleIndex,
  listBacklinks,
  listDocBacklinks,
  listDocUnlinked,
  rebuildDocLinks,
  resolveOrCreateDoc,
  selectDocumentCLs,
  type LinksRepo,
} from "./links";
import { createDocsService } from "./docs";

vi.mock("./blocks", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./blocks")>();
  return {
    ...actual,
    listBlockAncestorPaths: vi.fn(actual.listBlockAncestorPaths),
  };
});

type TypeEqual<A, B> =
  (<T>() => T extends A ? 1 : 2) extends (<T>() => T extends B ? 1 : 2) ? true : false;
type AssertTrue<T extends true> = T;

const LINKS_SELECT_RE = /\bselect\b[\s\S]*\bmega_content_links\b/i;

function extractSqlText(queryArg: unknown): string {
  if (typeof queryArg === "string") return queryArg;
  if (queryArg && typeof queryArg === "object" && "text" in queryArg) {
    const text = (queryArg as { text?: unknown }).text;
    if (typeof text === "string") return text;
  }
  return "";
}

function createInstrumentedDb(connectionString: string): {
  db: Database;
  queries: string[];
  linksSelectQueries: () => string[];
  clearQueries: () => void;
  close: () => Promise<void>;
} {
  const queries: string[] = [];
  const rawPool = new Pool({ connectionString });

  const wrapClient = (client: PoolClient): PoolClient =>
    new Proxy(client, {
      get(target, prop, receiver) {
        const value = Reflect.get(target, prop, receiver) as unknown;
        if (prop === "query" && typeof value === "function") {
          return (...args: unknown[]) => {
            const sqlText = extractSqlText(args[0]);
            if (sqlText) queries.push(sqlText);
            return Reflect.apply(value, target, args);
          };
        }
        return typeof value === "function" ? value.bind(target) : value;
      },
    });

  const proxiedPool = new Proxy(rawPool, {
    get(target, prop, receiver) {
      const value = Reflect.get(target, prop, receiver) as unknown;
      if (prop === "query" && typeof value === "function") {
        return (...args: unknown[]) => {
          const sqlText = extractSqlText(args[0]);
          if (sqlText) queries.push(sqlText);
          // Bind to raw `target` so Pool.prototype.query's internal `this.connect()`
          // does not pass through the proxy and double-count the same SQL statement.
          return Reflect.apply(value, target, args);
        };
      }
      if (prop === "connect" && typeof value === "function") {
        return (...args: unknown[]) => {
          if (args.length > 0 && typeof args[0] === "function") {
            const cb = args[0] as (err: Error | undefined, client: PoolClient | undefined, done: (release?: unknown) => void) => void;
            return Reflect.apply(value, target, [
              (err: Error | undefined, client: PoolClient | undefined, done: (release?: unknown) => void) => {
                cb(err, client ? wrapClient(client) : client, done);
              },
            ]);
          }
          const promise = Reflect.apply(value, target, args) as Promise<PoolClient>;
          return promise.then((client) => wrapClient(client));
        };
      }
      return typeof value === "function" ? value.bind(target) : value;
    },
  });

  const db = drizzle(proxiedPool) as unknown as Database;
  return {
    db,
    queries,
    linksSelectQueries: () => queries.filter((q) => LINKS_SELECT_RE.test(q)),
    clearQueries: () => {
      queries.length = 0;
    },
    close: async () => {
      await rawPool.end();
    },
  };
}

describe("extractRefsFromEditorState (EG-03, pure)", () => {
  it("returns an empty list without resolved refs", () => {
    const body = JSON.stringify({
      root: { children: [{ type: "mega-ref", ref: { kind: "doc", targetTitle: "Unresolved" } }] },
    });
    expect(extractRefsFromEditorState(body)).toEqual([]);
  });

  it("extracts a resolved mega-ref with the surrounding block's summary as context", () => {
    const body = JSON.stringify({
      root: {
        children: [
          {
            type: "mega-block",
            blockId: "blk_1_______",
            variant: "text",
            children: [
              { type: "text", text: "See " },
              { type: "mega-ref", ref: { kind: "doc", targetTitle: "Other doc", targetId: "doc_x" } },
            ],
          },
        ],
      },
    });
    const links = extractRefsFromEditorState(body);
    expect(links).toEqual([{ targetKind: "doc", targetId: "doc_x", contextSummary: "See Other doc" }]);
  });

  it("extracts a resolved mega-block-ref only when status is ok or absent", () => {
    const ok = JSON.stringify({
      root: {
        children: [
          { type: "mega-block-ref", blockRef: { targetDocId: "doc_x", targetBlockId: "blk_y_______", label: "Ref label" } },
        ],
      },
    });
    expect(extractRefsFromEditorState(ok)).toEqual([
      { targetKind: "block", targetId: encodeBlockTargetId("doc_x", "blk_y_______"), contextSummary: "Ref label" },
    ]);

    const unresolved = JSON.stringify({
      root: {
        children: [
          {
            type: "mega-block-ref",
            blockRef: { targetDocId: "doc_x", targetBlockId: "blk_y_______", label: "x", status: "unresolved" },
          },
        ],
      },
    });
    expect(extractRefsFromEditorState(unresolved)).toEqual([]);
  });

  it("indexes each block embed as one block reference", () => {
    const body = JSON.stringify({ root: { children: [
      { type: "mega-block", blockId: "host________", children: [
        { type: "mega-embed", embed: { targetDocId: "doc_x", targetBlockId: "blk_y_______" } },
        { type: "mega-embed", embed: { targetDocId: "doc_x", targetBlockId: "blk_y_______" } },
        { type: "mega-embed", embed: { targetDocId: "doc_x" } },
      ] },
    ] } });
    expect(extractRefsFromEditorState(body)).toEqual([
      { targetKind: "block", targetId: encodeBlockTargetId("doc_x", "blk_y_______"), contextSummary: "blk_y_______" },
      { targetKind: "block", targetId: encodeBlockTargetId("doc_x", "blk_y_______"), contextSummary: "blk_y_______" },
    ]);
  });

  it("skips refs with an unlinkable kind (e.g. user)", () => {
    const body = JSON.stringify({
      root: {
        children: [{ type: "mega-ref", ref: { kind: "user", targetTitle: "someone", targetId: "usr_x" } }],
      },
    });
    expect(extractRefsFromEditorState(body)).toEqual([]);
  });

  it("returns an empty list for invalid JSON", () => {
    expect(extractRefsFromEditorState("not json")).toEqual([]);
  });

  it("extracts resolved CL and issue mega-ref nodes", () => {
    const body = JSON.stringify({
      root: {
        children: [
          {
            type: "mega-block",
            blockId: "blk_cl_ref_1",
            variant: "text",
            children: [
              { type: "text", text: "Fixes " },
              { type: "mega-ref", ref: { kind: "issue", targetTitle: "Bug", targetId: "7" } },
              { type: "text", text: " in " },
              { type: "mega-ref", ref: { kind: "cl", targetTitle: "Add libra", targetId: "xOtAzdrbtNuP" } },
            ],
          },
        ],
      },
    });
    expect(extractRefsFromEditorState(body)).toEqual([
      { targetKind: "cl", targetId: "xOtAzdrbtNuP", contextSummary: "Fixes Bug in Add libra" },
      { targetKind: "issue", targetId: "7", contextSummary: "Fixes Bug in Add libra" },
    ]);
  });

  it("includes live link and cl_m2_ aliases in documentCLReferences", () => {
    expect(
      documentCLReferences({
        id: "cl_m2_TCVYVMMP",
        number: 1,
        link: "TCVYVMMP",
        publicId: "xOtAzdrbtNuP",
        legacyPublicId: "xOtAzdrbtN-P",
        underscorePublicId: "xOtAzdrbtN_P",
      }),
    ).toEqual([
      "xOtAzdrbtNuP",
      "1",
      "cl_m2_TCVYVMMP",
      "TCVYVMMP",
      "xOtAzdrbtN-P",
      "xOtAzdrbtN_P",
    ]);
  });
});

describe("live CL & issue backlinks/title-index (pure DB mock)", () => {
  type MockStore = {
    docs: Array<{ id: string; title: string; deletedAt: Date | null }>;
    issues: Array<{ id: string; number: number; publicId: string; title: string }>;
    cls: Array<{ id: string; number: number; link: string | null; title: string }>;
    clLinks: Array<{ link: string; number: number }>;
    clPublicIds: Array<{
      number: number;
      publicId: string;
      legacyPublicId: string | null;
      underscorePublicId: string | null;
    }>;
    clComments: Array<{ id: string; clNumber: number }>;
    users: Array<{ id: string }>;
  };

  function collectBoundLiterals(expr: unknown, out: unknown[] = []): unknown[] {
    if (!expr || typeof expr !== "object") return out;
    if ("value" in expr && !Array.isArray((expr as { value: unknown }).value)) {
      out.push((expr as { value: unknown }).value);
    }
    const chunks = (expr as { queryChunks?: unknown[] }).queryChunks;
    if (Array.isArray(chunks)) {
      for (const chunk of chunks) collectBoundLiterals(chunk, out);
    }
    return out;
  }

  function createMockLinksDb(store: MockStore): Database {
    function buildJoinedClRows() {
      const clsByNumber = new Map(store.cls.map((row) => [row.number, row]));
      const linksByNumber = new Map(store.clLinks.map((row) => [row.number, row]));
      return store.clPublicIds
        .map((pid) => {
          const local = clsByNumber.get(pid.number);
          const live = linksByNumber.get(pid.number);
          if (!local && !live) return null;
          return {
            localId: local?.id ?? null,
            number: pid.number,
            localTitle: local?.title ?? null,
            localLink: local?.link ?? null,
            liveLink: live?.link ?? null,
            publicId: pid.publicId,
            legacyPublicId: pid.legacyPublicId,
            underscorePublicId: pid.underscorePublicId,
          };
        })
        .filter((row): row is NonNullable<typeof row> => row !== null);
    }

    const executor = {
      select(_fields: Record<string, unknown>) {
        return {
          from(table: unknown) {
            let whereExpr: unknown;
            let rowLimit: number | undefined;
            const query = {
              leftJoin() {
                return query;
              },
              innerJoin() {
                return query;
              },
              where(expr: unknown) {
                whereExpr = expr;
                return query;
              },
              limit(n: number) {
                rowLimit = n;
                return query;
              },
              then(
                resolve: (value: unknown[]) => unknown,
                reject?: (reason: unknown) => unknown,
              ) {
                return resolveRows().then(resolve, reject);
              },
            };

            async function resolveRows(): Promise<unknown[]> {
              const literals = collectBoundLiterals(whereExpr);
              let rows: unknown[];
              if (table === megaClPublicIds) {
                const joined = buildJoinedClRows();
                if (literals.length === 0) {
                  rows = joined;
                } else {
                  rows = joined.filter((row) =>
                    literals.some((lit) => {
                      if (typeof lit === "number") return row.number === lit;
                      if (typeof lit !== "string") return false;
                      return (
                        row.publicId === lit ||
                        row.legacyPublicId === lit ||
                        row.underscorePublicId === lit ||
                        row.localId === lit ||
                        row.localLink === lit ||
                        row.liveLink === lit
                      );
                    }),
                  );
                }
              } else if (table === megaDocs) {
                rows = store.docs
                  .filter((doc) => doc.deletedAt === null)
                  .filter((doc) => literals.length === 0 || literals.includes(doc.id))
                  .map((doc) => ({ id: doc.id, title: doc.title }));
              } else if (table === megaIssues) {
                rows = store.issues.filter(
                  (issue) =>
                    literals.length === 0 ||
                    literals.some(
                      (lit) =>
                        issue.id === lit || issue.publicId === lit || issue.number === lit,
                    ),
                );
              } else if (table === megaClComments) {
                rows = store.clComments.filter((c) => literals.includes(c.id));
              } else {
                rows = [];
              }
              return rowLimit !== undefined ? rows.slice(0, rowLimit) : rows;
            }

            return query;
          },
        };
      },
    };
    return executor as unknown as Database;
  }

  it("surfaces megaClLinks CLs in selectDocumentCLs, getTitleIndex, and listBacklinks across link/publicId/number and composite cl_comment sources", async () => {
    const store: MockStore = {
      docs: [{ id: "doc_arch", title: "Architecture", deletedAt: null }],
      issues: [{ id: "iss_1", number: 7, publicId: "IssPubId0007", title: "Libra bug" }],
      cls: [],
      clLinks: [{ link: "TCVYVMMP", number: 1 }],
      clPublicIds: [
        {
          number: 1,
          publicId: "xOtAzdrbtNuP",
          legacyPublicId: "xOtAzdrbtN-P",
          underscorePublicId: null,
        },
      ],
      clComments: [],
      users: [],
    };
    const db = createMockLinksDb(store);
    const acl = {
      canRead: async () => ({ allow: true }),
      assert: async () => {},
    } as unknown as ReturnType<typeof createAclService>;
    const blocksRepo = createBlocksRepo(db);
    const ts = new Date("2026-12-12T10:00:00.000Z");
    const linksRepo: LinksRepo = {
      rebuildForSource: async () => [],
      listBySource: async () => [],
      deleteForSource: async () => {},
      async listByTarget(targetKind, targetId) {
        if (targetKind === "cl" && targetId === "xOtAzdrbtNuP") {
          return [
            {
              sourceType: megaContentContainerTypes.DOC,
              sourceId: "doc_arch",
              contextSummary: "See !xOtAzdrbtNuP",
              createdAt: ts,
            },
          ];
        }
        if (targetKind === "cl" && targetId === "TCVYVMMP") {
          return [
            {
              sourceType: megaContentContainerTypes.CL_COMMENT,
              sourceId: "1:m2_conv_45",
              contextSummary: "Follow-up on !TCVYVMMP",
              createdAt: ts,
            },
          ];
        }
        if (targetKind === "issue" && targetId === "7") {
          return [
            {
              sourceType: megaContentContainerTypes.CL_COMMENT,
              sourceId: "1:m2_conv_45",
              contextSummary: "Fixes #7",
              createdAt: ts,
            },
          ];
        }
        return [];
      },
    };

    const clRows = await selectDocumentCLs(db);
    expect(clRows).toEqual([
      {
        id: "cl_m2_TCVYVMMP",
        number: 1,
        title: "!TCVYVMMP",
        link: "TCVYVMMP",
        publicId: "xOtAzdrbtNuP",
        legacyPublicId: "xOtAzdrbtN-P",
        underscorePublicId: null,
      },
    ]);

    const liveTitleIndex = await getTitleIndex(db, acl, "user_1", {
      liveCls: [
        { publicId: "xOtAzdrbtNuP", title: "Add libra support", number: 1, link: "TCVYVMMP" },
      ],
    });
    expect(liveTitleIndex).toContainEqual({
      kind: "cl",
      targetTitle: "Add libra support",
      targetId: "xOtAzdrbtNuP",
      detail: "xOtAzdrbtNuP",
      aliases: ["1", "!1", "TCVYVMMP", "xOtAzdrbtN-P"],
    });

    const expectedClItems = [
      expect.objectContaining({
        sourceType: megaContentContainerTypes.DOC,
        sourceId: "doc_arch",
        sourceTitle: "Architecture",
        href: "/docs/doc_arch",
      }),
      expect.objectContaining({
        sourceType: megaContentContainerTypes.CL_COMMENT,
        sourceId: "1:m2_conv_45",
        sourceTitle: "!TCVYVMMP",
        href: "/cls/xOtAzdrbtNuP#comment-m2_conv_45",
      }),
    ];
    for (const ref of ["xOtAzdrbtNuP", "TCVYVMMP", "!TCVYVMMP", "1", "cl_m2_TCVYVMMP", "xOtAzdrbtN-P"]) {
      const res = await listBacklinks(db, linksRepo, blocksRepo, acl, "cl", ref, "user_1");
      expect(res.items).toEqual(expectedClItems);
    }

    const issueByNumber = await listBacklinks(db, linksRepo, blocksRepo, acl, "issue", "7", "user_1");
    const issueByPublicId = await listBacklinks(db, linksRepo, blocksRepo, acl, "issue", "IssPubId0007", "user_1");
    expect(issueByPublicId).toEqual(issueByNumber);
    expect(issueByNumber.items).toEqual([
      expect.objectContaining({
        sourceType: megaContentContainerTypes.CL_COMMENT,
        sourceId: "1:m2_conv_45",
        href: "/cls/xOtAzdrbtNuP#comment-m2_conv_45",
      }),
    ]);
  });
});

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] docs/links.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] docs/links.test.ts: DATABASE_URL is unset — skipping PG links suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

describe.skipIf(!adminDatabaseUrl)("links service (EG-03, throwaway PG)", () => {
  const testDbName = `megaui_test_links_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
  let adminPool: import("pg").Pool;
  let connectionString: string;

  beforeAll(async () => {
    const { Pool } = await import("pg");
    adminPool = new Pool({ connectionString: adminDatabaseUrl });
    await adminPool.query(`CREATE DATABASE "${testDbName}"`);
    connectionString = oneShotDatabaseUrl(adminDatabaseUrl!, testDbName);
    const migratePool = new Pool({ connectionString });
    const client = createDatabaseClient({ connectionString });
    try {
      await migrate((await import("drizzle-orm/node-postgres")).drizzle(migratePool), { migrationsFolder });
      await seedMegaDatabase(client.db);
    } finally {
      await client.close();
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

  it("counts saved embeds, removes deleted ones, and backfills legacy embeds once", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);
      const target = await docs.createDoc({ title: "Count target", body: JSON.stringify({
        root: { children: [{ type: "mega-block", blockId: "counted_____", variant: "text", children: [{ type: "text", text: "Target" }] }] },
      }) }, USERS.tianjing.id);
      const embed = { type: "mega-embed", embed: { targetDocId: target.id, targetBlockId: "counted_____" } };
      const bodyWith = (count: number) => JSON.stringify({ root: { children: [
        { type: "mega-block", blockId: "host________", variant: "text", children: Array.from({ length: count }, () => embed) },
      ] } });
      const source = await docs.createDoc({ title: "Count source", body: bodyWith(2) }, USERS.tianjing.id);
      expect(await countReadableBlockReferences(client.db, linksRepo, acl, target.id, "counted_____", USERS.tianjing.id)).toBe(2);
      await client.db.insert(megaContentLinks).values({
        id: `stale_count_${source.id}`,
        sourceType: megaContentContainerTypes.DOC,
        sourceId: "doc_deleted_source",
        targetKind: "block",
        targetId: encodeBlockTargetId(target.id, "counted_____"),
        contextSummary: null,
      });
      expect(await countReadableBlockReferences(client.db, linksRepo, acl, target.id, "counted_____", USERS.tianjing.id)).toBe(2);

      await docs.saveDoc(source.id, { body: bodyWith(1) }, USERS.tianjing.id);
      expect(await countReadableBlockReferences(client.db, linksRepo, acl, target.id, "counted_____", USERS.tianjing.id)).toBe(1);

      await client.db.delete(megaContentLinks).where(and(
        eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC),
        eq(megaContentLinks.sourceId, source.id),
      ));
      expect(await countReadableBlockReferences(client.db, linksRepo, acl, target.id, "counted_____", USERS.tianjing.id)).toBe(0);
      const backfill = readFileSync(path.resolve(migrationsFolder, "0003_embed_block_references.sql"), "utf8");
      await client.db.execute(sql.raw(backfill));
      await client.db.execute(sql.raw(backfill));
      expect(await countReadableBlockReferences(client.db, linksRepo, acl, target.id, "counted_____", USERS.tianjing.id)).toBe(1);

      await docs.saveDoc(source.id, { body: bodyWith(0) }, USERS.tianjing.id);
      expect(await countReadableBlockReferences(client.db, linksRepo, acl, target.id, "counted_____", USERS.tianjing.id)).toBe(0);
      await expect(countReadableBlockReferences(client.db, linksRepo, acl, target.id, "counted_____", null))
        .rejects.toBeInstanceOf(MegaUnauthorizedError);
    } finally {
      await client.close();
    }
  });

  it("builds a workspace title index for signed-in users plus issues/CLs", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      await client.db.insert(megaIssues).values({
        id: "issue_1",
        number: 1,
        title: "First issue",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });
      await client.db.insert(megaCls).values({
        id: "cl_title_idx",
        number: 42,
        title: "Some CL",
        state: megaClStates.WIP,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
        ci: megaClCiStatuses.QUEUED,
        merge: megaClMergeStates.NEEDS_REVIEW,
      });

      const publicId = "DocIndex42Qa";
      const legacyPublicId = "DocIndex42-a";
      const underscorePublicId = "DocIndex42_a";
      await client.db.insert(megaClPublicIds).values({ number: 42, publicId, legacyPublicId, underscorePublicId });

      // Signed-in workspace users can see the seeded doc without a collaborator row.
      const ownerIndex = await getTitleIndex(client.db, acl, USERS.tianjing.id);
      expect(ownerIndex.some((entry) => entry.kind === "doc" && entry.targetId === SAMPLE_DOC.id)).toBe(true);
      expect(ownerIndex.some((entry) => entry.kind === "issue" && entry.targetId === "1")).toBe(true);
      expect(ownerIndex.some((entry) => entry.kind === "cl" && entry.targetId === publicId && entry.detail === publicId)).toBe(true);

      const blocks = createBlocksRepo(client.db);
      const links = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocks, links);
      const body = JSON.stringify({ root: { children: [{
        type: "mega-block", blockId: "cl_ref_block", variant: "text", children: [
          { type: "text", text: "Some CL" },
          { type: "mega-ref", ref: { kind: "cl", targetTitle: "Some CL", targetId: underscorePublicId } },
        ],
      }] } });
      const source = await docs.createDoc({ title: "Legacy CL reference", body }, USERS.tianjing.id);
      const canonicalBacklinks = await listBacklinks(client.db, links, blocks, acl, "cl", publicId, USERS.tianjing.id);
      expect(canonicalBacklinks.items).toContainEqual(expect.objectContaining({ sourceId: source.id }));
      for (const alias of ["42", legacyPublicId, underscorePublicId]) {
        expect(await listBacklinks(client.db, links, blocks, acl, "cl", alias, USERS.tianjing.id)).toEqual(canonicalBacklinks);
      }
      const unlinked = await listDocUnlinked(client.db, acl, body, source.id, USERS.tianjing.id);
      expect(unlinked.items.some(item => item.kind === "cl" && item.targetId === publicId)).toBe(false);

      const strangerIndex = await getTitleIndex(client.db, acl, USERS.rafael.id);
      expect(strangerIndex.some((entry) => entry.kind === "doc" && entry.targetId === SAMPLE_DOC.id)).toBe(true);
      // Issues/CLs have no ACL model yet (registered omission) — visible regardless.
      expect(strangerIndex.some((entry) => entry.kind === "issue" && entry.targetId === "1")).toBe(true);

      const anonymousIndex = await getTitleIndex(client.db, acl, null);
      expect(anonymousIndex.some((entry) => entry.kind === "doc")).toBe(false);
    } finally {
      await client.close();
    }
  });

  it("rebuilds links, resolves backlinks for docs/issues/CLs, and supports block-scoped backlinks", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);

      await client.db.insert(megaIssues).values({
        id: "issue_bk",
        number: 7,
        title: "Backlink issue",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });

      // A separate doc that links to SAMPLE_DOC (page-level) and to issue #7.
      const sourceDocId = "doc_links_source";
      const now = new Date();
      await client.db.insert(megaDocs).values({
        id: sourceDocId,
        title: "Source doc",
        authorId: USERS.tianjing.id,
        status: megaDocStatus.DRAFT,
        viewCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      const linkingBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "blk_source__",
              variant: "text",
              children: [
                { type: "mega-ref", ref: { kind: "doc", targetTitle: SAMPLE_DOC.title, targetId: SAMPLE_DOC.id } },
                { type: "mega-ref", ref: { kind: "issue", targetTitle: "Backlink issue", targetId: "7" } },
              ],
            },
          ],
        },
      });
      await rebuildDocLinks(linksRepo, sourceDocId, linkingBody);

      const docBacklinks = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "doc", SAMPLE_DOC.id, USERS.tianjing.id);
      expect(docBacklinks.items).toHaveLength(1);
      expect(docBacklinks.items[0]).toMatchObject({ sourceType: megaContentContainerTypes.DOC, sourceId: sourceDocId });

      const issueBacklinks = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "issue", "7", USERS.tianjing.id);
      expect(issueBacklinks.items).toHaveLength(1);
      expect(issueBacklinks.items[0]).toMatchObject({ sourceId: sourceDocId, href: expect.stringContaining("/docs/") });

      await expect(
        listBacklinks(client.db, linksRepo, blocksRepo, acl, "doc", "doc_does_not_exist", USERS.tianjing.id),
      ).rejects.toBeInstanceOf(MegaNotFoundError);

      // Block-scoped backlink: rebuild a block index for SAMPLE_DOC, then link to it.
      await blocksRepo.rebuildForSource(
        megaContentContainerTypes.DOC,
        SAMPLE_DOC.id,
        JSON.stringify({
          root: { children: [{ type: "mega-block", blockId: "blk_target__", variant: "text", children: [{ type: "text", text: "Target block" }] }] },
        }),
      );
      const blockRefBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block-ref",
              blockRef: { targetDocId: SAMPLE_DOC.id, targetBlockId: "blk_target__", label: "Target block" },
            },
          ],
        },
      });
      await rebuildDocLinks(linksRepo, sourceDocId, blockRefBody);
      const withBlock = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, SAMPLE_DOC.id, USERS.tianjing.id);
      expect(withBlock.items.some((item) => item.targetBlockId === "blk_target__")).toBe(true);
    } finally {
      await client.close();
    }
  });

  it("listBacklinks/listDocBacklinks expose workspace docs and sources to signed-in users", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      // A workspace doc can be read by another signed-in user.
      const privateTarget = await docs.createDoc(
        { title: "Private backlink target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.eleanor.id,
      );

      await expect(
        listBacklinks(client.db, linksRepo, blocksRepo, acl, "doc", privateTarget.id, USERS.rafael.id),
      ).resolves.toMatchObject({ items: [] });
      await expect(
        listBacklinks(client.db, linksRepo, blocksRepo, acl, "doc", privateTarget.id, null),
      ).rejects.toBeInstanceOf(MegaUnauthorizedError);
      await expect(
        listDocBacklinks(client.db, linksRepo, blocksRepo, acl, privateTarget.id, USERS.rafael.id),
      ).resolves.toMatchObject({ items: [] });

      // A workspace source doc links to a public issue and remains visible.
      await client.db.insert(megaIssues).values({
        id: "issue_private_source_bk",
        number: 77,
        title: "Private-source backlink issue",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });
      const privateSourceDoc = await docs.createDoc(
        {
          title: "Private source doc",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: "blk_priv_src",
                  variant: "text",
                  children: [
                    {
                      type: "mega-ref",
                      ref: { kind: "issue", targetTitle: "Private-source backlink issue", targetId: "77" },
                    },
                  ],
                },
              ],
            },
          }),
        },
        USERS.eleanor.id,
      );

      const ownerView = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "issue", "77", USERS.eleanor.id);
      expect(ownerView.items.some((item) => item.sourceId === privateSourceDoc.id)).toBe(true);

      const strangerView = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "issue", "77", USERS.rafael.id);
      expect(strangerView.items.some((item) => item.sourceId === privateSourceDoc.id)).toBe(true);
    } finally {
      await client.close();
    }
  });

  it("resolveOrCreateDoc finds an existing live doc by title or creates a new one", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const existing = await resolveOrCreateDoc(
        client.db,
        linksRepo,
        acl,
        (input, actorUserId) => docs.createEmptyDoc(input, actorUserId),
        SAMPLE_DOC.title,
        USERS.tianjing.id,
      );
      expect(existing).toEqual({ targetId: SAMPLE_DOC.id, title: SAMPLE_DOC.title, created: false });

      const created = await resolveOrCreateDoc(
        client.db,
        linksRepo,
        acl,
        (input, actorUserId) => docs.createEmptyDoc(input, actorUserId),
        "Brand new page",
        USERS.tianjing.id,
      );
      expect(created.created).toBe(true);
      expect(created.title).toBe("Brand new page");

      const foundAfterCreate = await resolveOrCreateDoc(
        client.db,
        linksRepo,
        acl,
        (input, actorUserId) => docs.createEmptyDoc(input, actorUserId),
        "Brand new page",
        USERS.tianjing.id,
      );
      expect(foundAfterCreate).toEqual({ targetId: created.targetId, title: "Brand new page", created: false });
    } finally {
      await client.close();
    }
  });

  it("resolveOrCreateDoc returns an existing workspace doc to a signed-in user", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const workspaceDoc = await docs.createDoc(
        { title: "Workspace wikilink target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.eleanor.id,
      );

      const resolved = await resolveOrCreateDoc(
        client.db,
        linksRepo,
        acl,
        (input, actorUserId) => docs.createEmptyDoc(input, actorUserId),
        "Workspace wikilink target",
        USERS.rafael.id,
      );
      expect(resolved).toEqual({ targetId: workspaceDoc.id, title: workspaceDoc.title, created: false });
    } finally {
      await client.close();
    }
  });

  it("listDocUnlinked surfaces plain-text mentions of known titles that are not yet [[linked]]", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const mentioningBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "blk_mention_",
              variant: "text",
              children: [{ type: "text", text: `See ${SAMPLE_DOC.title} for background.` }],
            },
          ],
        },
      });
      const result = await listDocUnlinked(client.db, acl, mentioningBody, "doc_other", USERS.tianjing.id);
      expect(result.items.some((item) => item.kind === "doc" && item.targetId === SAMPLE_DOC.id)).toBe(true);
    } finally {
      await client.close();
    }
  });

  it("RN-42-01: attributes nested child ref to child block and trailing outer ref to outer block", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const sourceId = "rn42_01_doc";
      const body = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "outer0000001",
              variant: "text",
              children: [
                {
                  type: "mega-block",
                  blockId: "child0000001",
                  variant: "text",
                  children: [
                    { type: "text", text: "Child ref " },
                    { type: "mega-ref", ref: { kind: "doc", targetTitle: "Target X", targetId: "doc_rn42_x" } },
                  ],
                },
                { type: "text", text: " Outer ref " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Target Y", targetId: "doc_rn42_y" } },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, sourceId, body);
      const rows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, sourceId)));
      const byTarget = new Map(rows.map((row) => [row.targetId, row.sourceBlockId]));
      expect(byTarget.get("doc_rn42_x")).toBe("child0000001");
      expect(byTarget.get("doc_rn42_y")).toBe("outer0000001");
    } finally {
      await client.close();
    }
  });

  it("RN-42-02: mega-block-ref records enclosing source block ID rather than target block ID", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const sourceId = "rn42_02_doc";
      const body = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "srcblk000002",
              variant: "text",
              children: [
                {
                  type: "mega-block-ref",
                  blockRef: {
                    targetDocId: "doc_tgt_02",
                    targetBlockId: "tgtblk000002",
                    label: "Referenced block",
                  },
                },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, sourceId, body);
      const rows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, sourceId)));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.sourceBlockId).toBe("srcblk000002");
    } finally {
      await client.close();
    }
  });

  it("RN-42-03: both serialized mega-embed forms record enclosing source block ID", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const sourceId = "rn42_03_doc";
      const body = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "embblk000001",
              variant: "text",
              children: [
                { type: "mega-embed", embed: { targetDocId: "doc_emb_03", targetBlockId: "tgtEmbObj001" } },
              ],
            },
            {
              type: "mega-block",
              blockId: "embblk000002",
              variant: "text",
              children: [
                { type: "mega-embed", text: "{{[[embed]]: ((tgtEmbTxt002))}}", targetDocId: "doc_emb_03" },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, sourceId, body);
      const rows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, sourceId)));
      const byTarget = new Map(rows.map((row) => [row.targetId, row.sourceBlockId]));
      expect(byTarget.get(encodeBlockTargetId("doc_emb_03", "tgtEmbObj001"))).toBe("embblk000001");
      expect(byTarget.get(encodeBlockTargetId("doc_emb_03", "tgtEmbTxt002"))).toBe("embblk000002");
    } finally {
      await client.close();
    }
  });

  it("RN-42-04: duplicate refs to the same target in one block produce two rows with that block ID", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const sourceId = "rn42_04_doc";
      const body = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "dupblk000004",
              variant: "text",
              children: [
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Dup Target", targetId: "doc_dup_04" } },
                { type: "text", text: " and " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Dup Target", targetId: "doc_dup_04" } },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, sourceId, body);
      const rows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, sourceId)));
      expect(rows.map((row) => row.sourceBlockId)).toEqual(["dupblk000004", "dupblk000004"]);
    } finally {
      await client.close();
    }
  });

  it("RN-42-05: refs with no enclosing mega-block (root-level or inside root mega-table-block) stay indexed with NULL source_block_id", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);

      // Fixture 1: resolved block ref directly under root
      const rootRefSource = "rn42_05_root";
      const rootRefBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block-ref",
              blockRef: {
                targetDocId: "doc_tgt_05",
                targetBlockId: "tgtblk000005",
                label: "Root ref",
              },
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, rootRefSource, rootRefBody);
      const rootRows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, rootRefSource)));
      expect(rootRows).toHaveLength(1);
      expect(rootRows[0]!.targetId).toBe(encodeBlockTargetId("doc_tgt_05", "tgtblk000005"));
      expect(rootRows[0]!.sourceBlockId).toBeNull();

      // Fixture 2: resolved ref inside a root-level mega-table-block carrying its own blockId
      const tableRefSource = "rn42_05_table";
      const tableRefBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-table-block",
              blockId: "tblblk000005",
              children: [
                {
                  type: "table",
                  children: [
                    {
                      type: "tablerow",
                      children: [
                        {
                          type: "tablecell",
                          children: [
                            {
                              type: "paragraph",
                              children: [
                                {
                                  type: "mega-ref",
                                  ref: { kind: "doc", targetTitle: "Cell Target", targetId: "doc_cell_05" },
                                },
                              ],
                            },
                          ],
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, tableRefSource, tableRefBody);
      const tableRows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, tableRefSource)));
      expect(tableRows).toHaveLength(1);
      expect(tableRows[0]!.targetId).toBe("doc_cell_05");
      expect(tableRows[0]!.sourceBlockId).toBeNull();
    } finally {
      await client.close();
    }
  });

  it("RN-42-06: preserves document traversal order for identical target and summary across different source blocks", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const sourceId = "rn42_06_doc";
      const body = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "zzzblk000006",
              variant: "text",
              children: [
                { type: "text", text: "Shared " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Same", targetId: "doc_same_06" } },
              ],
            },
            {
              type: "mega-block",
              blockId: "aaablk000006",
              variant: "text",
              children: [
                { type: "text", text: "Shared " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Same", targetId: "doc_same_06" } },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, sourceId, body);
      const rows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, sourceId)));
      const byId = new Map(rows.map((row) => [row.id, row.sourceBlockId]));
      expect([
        byId.get(`lnk_doc_${sourceId}_0_doc_doc_same_06`),
        byId.get(`lnk_doc_${sourceId}_1_doc_doc_same_06`),
      ]).toEqual(["zzzblk000006", "aaablk000006"]);
    } finally {
      await client.close();
    }
  });

  it("RN-42-07: writes NULL source_block_id for all 10 non-doc container types even when enclosing mega-block exists", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const nonDocTypes = Object.values(megaContentContainerTypes).filter(
        (type) => type !== megaContentContainerTypes.DOC,
      );
      expect(nonDocTypes.slice().sort()).toEqual([
        "agent_message",
        "chat_message",
        "cl",
        "cl_comment",
        "doc_comment",
        "inline_comment",
        "issue",
        "issue_comment",
        "release_note",
        "reply",
      ]);

      const body = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "nonDocBlk007",
              variant: "text",
              children: [
                { type: "text", text: "See " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Target 07", targetId: "doc_tgt_07" } },
              ],
            },
          ],
        },
      });

      for (const containerType of nonDocTypes) {
        const sourceId = `rn42_07_${containerType}`;
        await linksRepo.rebuildForSource(containerType, sourceId, body);
        const rows = await client.db
          .select()
          .from(megaContentLinks)
          .where(and(eq(megaContentLinks.sourceType, containerType), eq(megaContentLinks.sourceId, sourceId)));
        expect(rows, containerType).toHaveLength(1);
        expect(rows[0]!.sourceBlockId, containerType).toBeNull();
      }
    } finally {
      await client.close();
    }
  });

  it("RN-42-08: keeps all non-source_block_id columns identical to existing rules for doc and non-doc sources under fixed Date", async () => {
    const client = createDatabaseClient({ connectionString });
    const fixedDate = new Date("2026-11-30T12:00:00.000Z");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(fixedDate);
    try {
      const linksRepo = createLinksRepo(client.db);

      const docSourceId = "rn42_08_doc";
      const docBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "outer0000008",
              variant: "text",
              children: [
                {
                  type: "mega-block",
                  blockId: "child0000008",
                  variant: "text",
                  children: [
                    { type: "text", text: "Child ref " },
                    { type: "mega-ref", ref: { kind: "doc", targetTitle: "Target X", targetId: "doc_rn42_08_x" } },
                  ],
                },
                { type: "text", text: " Outer ref " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Target Y", targetId: "doc_rn42_08_y" } },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, docSourceId, docBody);
      const docRows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, docSourceId)));
      expect(
        docRows
          .map(({ sourceBlockId: _sourceBlockId, ...rest }) => rest)
          .sort((a, b) => a.id.localeCompare(b.id)),
      ).toEqual([
        {
          id: `lnk_doc_${docSourceId}_0_doc_doc_rn42_08_x`,
          sourceType: "doc",
          sourceId: docSourceId,
          targetKind: "doc",
          targetId: "doc_rn42_08_x",
          contextSummary: "Child ref Target X",
          createdAt: fixedDate,
        },
        {
          id: `lnk_doc_${docSourceId}_1_doc_doc_rn42_08_y`,
          sourceType: "doc",
          sourceId: docSourceId,
          targetKind: "doc",
          targetId: "doc_rn42_08_y",
          contextSummary: "Outer ref Target Y",
          createdAt: fixedDate,
        },
      ]);

      const clSourceId = "rn42_08_cl";
      const clBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "clblk0000008",
              variant: "text",
              children: [
                { type: "text", text: "See " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Target Z", targetId: "doc_rn42_08_z" } },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.CL, clSourceId, clBody);
      const clRows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.CL), eq(megaContentLinks.sourceId, clSourceId)));
      expect(
        clRows.map(({ sourceBlockId: _sourceBlockId, ...rest }) => rest),
      ).toEqual([
        {
          id: `lnk_cl_${clSourceId}_0_doc_doc_rn42_08_z`,
          sourceType: "cl",
          sourceId: clSourceId,
          targetKind: "doc",
          targetId: "doc_rn42_08_z",
          contextSummary: "See Target Z",
          createdAt: fixedDate,
        },
      ]);
    } finally {
      vi.useRealTimers();
      await client.close();
    }
  });

  it("RN-42-09: extractRefsFromEditorState and rebuildForSource return strictly equal 3-key objects", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const body = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "pubblk000009",
              variant: "text",
              children: [
                { type: "text", text: "Link " },
                { type: "mega-ref", ref: { kind: "doc", targetTitle: "Public", targetId: "doc_pub_09" } },
                {
                  type: "mega-block-ref",
                  blockRef: { targetDocId: "doc_pub_09", targetBlockId: "tgtpub000009", label: "Block" },
                },
              ],
            },
          ],
        },
      });

      const fromExtract = extractRefsFromEditorState(body);
      const fromRebuild = await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, "rn42_09_doc", body);
      expect(fromRebuild).toEqual(fromExtract);
      expect(fromExtract.length).toBe(2);
      for (const item of [...fromExtract, ...fromRebuild]) {
        expect(Reflect.ownKeys(item).sort()).toEqual(["contextSummary", "targetId", "targetKind"]);
      }
    } finally {
      await client.close();
    }
  });

  it("RN-44-01: listDocBacklinks keeps only readable non-deleted doc sources across doc and block refs", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const targetBlockId = "rn44tgtblk01";
      const target = await docs.createDoc(
        {
          title: "RN-44-01 Target",
          body: JSON.stringify({
            root: {
              children: [
                { type: "mega-block", blockId: targetBlockId, variant: "text", children: [{ type: "text", text: "Target B" }] },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const makeSourceBody = (prefix: string) =>
        JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId: `${prefix}blk001`,
                variant: "text",
                children: [
                  { type: "text", text: `${prefix} doc ref ` },
                  { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                ],
              },
              {
                type: "mega-block",
                blockId: `${prefix}blk002`,
                variant: "text",
                children: [
                  { type: "mega-block-ref", blockRef: { targetDocId: target.id, targetBlockId, label: `${prefix} block ref` } },
                ],
              },
            ],
          },
        });

      const readable = await docs.createDoc({ title: "RN-44-01 Readable", body: makeSourceBody("rd0001") }, USERS.tianjing.id);
      const softDeleted = await docs.createDoc({ title: "RN-44-01 SoftDeleted", body: makeSourceBody("sd0001") }, USERS.tianjing.id);
      const denied = await docs.createDoc({ title: "RN-44-01 Denied", body: makeSourceBody("dn0001") }, USERS.tianjing.id);

      // Soft-delete directly in DB leaving mega_content_links intact
      await client.db
        .update(megaDocs)
        .set({ deletedAt: new Date("2026-11-30T12:00:00.000Z") })
        .where(eq(megaDocs.id, softDeleted.id));

      // Explicitly deny reader (USERS.rafael.id is not author)
      await client.db.insert(megaDocCollaborators).values({
        id: "rn44_01_deny_collab",
        docId: denied.id,
        userId: USERS.rafael.id,
        role: "denied",
      });

      // Stale links pointing from a nonexistent doc (1 doc ref + 1 block ref)
      const missingDocId = "rn44_01_missing_doc";
      await client.db.insert(megaContentLinks).values([
        {
          id: "rn44_01_missing_doc_ref",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: missingDocId,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "Missing doc ref",
        },
        {
          id: "rn44_01_missing_blk_ref",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: missingDocId,
          targetKind: "block",
          targetId: encodeBlockTargetId(target.id, targetBlockId),
          contextSummary: "Missing block ref",
        },
      ]);

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      const docMultiset = result.items
        .filter((item) => item.sourceType === megaContentContainerTypes.DOC)
        .map((item) => [item.sourceId, item.targetBlockId ?? null] as const)
        .sort((a, b) => a[0].localeCompare(b[0]) || String(a[1]).localeCompare(String(b[1])));

      expect(docMultiset).toEqual([
        [readable.id, null],
        [readable.id, targetBlockId],
      ]);
    } finally {
      await client.close();
    }
  });

  it("RN-44-02: doc_comment sources inherit parent doc existence, non-deletion, and ACL", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const target = await docs.createDoc(
        { title: "RN-44-02 Target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const parentReadable = await docs.createDoc(
        { title: "RN-44-02 Parent Readable", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const parentDenied = await docs.createDoc(
        { title: "RN-44-02 Parent Denied", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const parentDeleted = await docs.createDoc(
        { title: "RN-44-02 Parent Deleted", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );

      await client.db.insert(megaDocCollaborators).values({
        id: "rn44_02_deny_collab",
        docId: parentDenied.id,
        userId: USERS.rafael.id,
        role: "denied",
      });
      await client.db
        .update(megaDocs)
        .set({ deletedAt: new Date("2026-11-30T12:00:00.000Z") })
        .where(eq(megaDocs.id, parentDeleted.id));

      const cmtReadable = "rn44_02_cmt_readable";
      const cmtDenied = "rn44_02_cmt_denied";
      const cmtDeleted = "rn44_02_cmt_deleted";
      const cmtMissing = "rn44_02_cmt_missing";
      await client.db.insert(megaDocComments).values([
        { id: cmtReadable, docId: parentReadable.id, authorId: USERS.tianjing.id },
        { id: cmtDenied, docId: parentDenied.id, authorId: USERS.tianjing.id },
        { id: cmtDeleted, docId: parentDeleted.id, authorId: USERS.tianjing.id },
      ]);
      await client.db.insert(megaContentLinks).values(
        [cmtReadable, cmtDenied, cmtDeleted, cmtMissing].map((commentId) => ({
          id: `lnk_${commentId}`,
          sourceType: megaContentContainerTypes.DOC_COMMENT,
          sourceId: commentId,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: `Comment ${commentId}`,
        })),
      );

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      const commentSourceIds = result.items
        .filter((item) => item.sourceType === megaContentContainerTypes.DOC_COMMENT)
        .map((item) => item.sourceId)
        .sort();
      expect(commentSourceIds).toEqual([cmtReadable]);
    } finally {
      await client.close();
    }
  });

  it("RN-44-03: countReadableBlockReferences excludes explicitly denied and soft-deleted doc sources", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const targetBlockId = "rn44tgtblk03";
      const target = await docs.createDoc(
        {
          title: "RN-44-03 Target",
          body: JSON.stringify({
            root: {
              children: [
                { type: "mega-block", blockId: targetBlockId, variant: "text", children: [{ type: "text", text: "Count target" }] },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const makeRefsBody = (blockPrefix: string, count: number) =>
        JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId: `${blockPrefix}000001`,
                variant: "text",
                children: Array.from({ length: count }, (_, i) => ({
                  type: "mega-block-ref",
                  blockRef: { targetDocId: target.id, targetBlockId, label: `${blockPrefix}-${i}` },
                })),
              },
            ],
          },
        });

      await docs.createDoc({ title: "RN-44-03 Readable", body: makeRefsBody("rd0003", 1) }, USERS.tianjing.id);
      const denied = await docs.createDoc({ title: "RN-44-03 Denied", body: makeRefsBody("dn0003", 2) }, USERS.tianjing.id);
      const softDeleted = await docs.createDoc({ title: "RN-44-03 Deleted", body: makeRefsBody("sd0003", 4) }, USERS.tianjing.id);

      await client.db.insert(megaDocCollaborators).values({
        id: "rn44_03_deny_collab",
        docId: denied.id,
        userId: USERS.rafael.id,
        role: "denied",
      });
      await client.db
        .update(megaDocs)
        .set({ deletedAt: new Date("2026-11-30T12:00:00.000Z") })
        .where(eq(megaDocs.id, softDeleted.id));

      const count = await countReadableBlockReferences(
        client.db,
        linksRepo,
        acl,
        target.id,
        targetBlockId,
        USERS.rafael.id,
      );
      expect(count).toBe(1);
    } finally {
      await client.close();
    }
  });

  it("RN-44-04: listBacklinks kind=cl drops soft-deleted doc source across aliases while keeping readable doc and cl_comment", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const clNumber = 4404;
      const clPublicId = "Rn44ClPub004";
      const clLegacyPublicId = "Rn44ClPub-04";
      await client.db.insert(megaCls).values({
        id: "cl_rn44_04",
        number: clNumber,
        title: "RN-44-04 CL",
        state: megaClStates.WIP,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
        ci: megaClCiStatuses.QUEUED,
        merge: megaClMergeStates.NEEDS_REVIEW,
      });
      await client.db.insert(megaClPublicIds).values({
        number: clNumber,
        publicId: clPublicId,
        legacyPublicId: clLegacyPublicId,
      });

      const readable = await docs.createDoc(
        {
          title: "RN-44-04 Readable Doc",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: "rn4404rd0001",
                  variant: "text",
                  children: [{ type: "mega-ref", ref: { kind: "cl", targetId: clPublicId, targetTitle: "RN-44-04 CL" } }],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );
      const softDeleted = await docs.createDoc(
        {
          title: "RN-44-04 Deleted Doc",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: "rn4404sd0001",
                  variant: "text",
                  children: [{ type: "mega-ref", ref: { kind: "cl", targetId: clLegacyPublicId, targetTitle: "RN-44-04 CL" } }],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );
      await client.db
        .update(megaDocs)
        .set({ deletedAt: new Date("2026-11-30T12:00:00.000Z") })
        .where(eq(megaDocs.id, softDeleted.id));

      const clCommentId = "rn44_04_cl_cmt";
      await client.db.insert(megaClComments).values({
        id: clCommentId,
        clNumber,
        authorId: USERS.tianjing.id,
      });
      await client.db.insert(megaContentLinks).values({
        id: "rn44_04_cl_cmt_link",
        sourceType: megaContentContainerTypes.CL_COMMENT,
        sourceId: clCommentId,
        targetKind: "cl",
        targetId: String(clNumber),
        contextSummary: "CL comment mention",
      });

      const result = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "cl", clPublicId, USERS.rafael.id);
      const multiset = result.items
        .map((item) => [item.sourceType, item.sourceId] as const)
        .sort((a, b) => a[0].localeCompare(b[0]) || a[1].localeCompare(b[1]));
      expect(multiset).toEqual([
        [megaContentContainerTypes.CL_COMMENT, clCommentId],
        [megaContentContainerTypes.DOC, readable.id],
      ]);
    } finally {
      await client.close();
    }
  });

  it("RN-44-05: listBacklinks kind=issue keeps only the readable non-deleted doc source", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const issueNumber = 4405;
      await client.db.insert(megaIssues).values({
        id: "issue_rn44_05",
        number: issueNumber,
        title: "RN-44-05 Issue",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });

      const makeIssueRefBody = (blockId: string) =>
        JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId,
                variant: "text",
                children: [{ type: "mega-ref", ref: { kind: "issue", targetId: String(issueNumber), targetTitle: "RN-44-05 Issue" } }],
              },
            ],
          },
        });

      const readable = await docs.createDoc({ title: "RN-44-05 Readable", body: makeIssueRefBody("rn4405rd0001") }, USERS.tianjing.id);
      const softDeleted = await docs.createDoc({ title: "RN-44-05 Deleted", body: makeIssueRefBody("rn4405sd0001") }, USERS.tianjing.id);
      const denied = await docs.createDoc({ title: "RN-44-05 Denied", body: makeIssueRefBody("rn4405dn0001") }, USERS.tianjing.id);

      await client.db
        .update(megaDocs)
        .set({ deletedAt: new Date("2026-11-30T12:00:00.000Z") })
        .where(eq(megaDocs.id, softDeleted.id));
      await client.db.insert(megaDocCollaborators).values({
        id: "rn44_05_deny_collab",
        docId: denied.id,
        userId: USERS.rafael.id,
        role: "denied",
      });

      const result = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "issue", String(issueNumber), USERS.rafael.id);
      const docSourceIds = result.items
        .filter((item) => item.sourceType === megaContentContainerTypes.DOC)
        .map((item) => item.sourceId)
        .sort();
      expect(docSourceIds).toEqual([readable.id]);
    } finally {
      await client.close();
    }
  });

  it("RN-43-01: returns sourceBlockId, sourcePath, and ?block= href for locatable doc backlinks including shared block IDs, identical cross-target summaries, and twin blocks", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const targetBlockId = "rn4301tgtblk";
      const target = await docs.createDoc(
        {
          title: "RN-43-01 Target",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: targetBlockId,
                  variant: "text",
                  children: [{ type: "text", text: "Target B summary" }],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const sharedP1 = "rn4301sh_p01";
      const sharedNest1 = "rn4301sh_n01";
      const sharedP2 = "rn4301sh_p02";
      const sharedC2 = "rn4301sh_c02";
      const sharedNest2 = "rn4301sh_n02";
      const sharedRoot = "rn4301sh_rt0";
      const sameDocBlk = "rn4301samdoc";
      const sameBlkBlk = "rn4301samblk";
      const twin1 = "rn4301twin01";
      const twin2 = "rn4301twin02";

      const s1 = await docs.createDoc(
        {
          title: "RN-43-01 Source 1",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: sharedP1,
                  variant: "text",
                  children: [
                    { type: "text", text: "S1 Parent One | " },
                    {
                      type: "mega-block",
                      blockId: sharedNest1,
                      variant: "text",
                      children: [
                        { type: "text", text: "S1 nested A -> B" },
                        {
                          type: "mega-block-ref",
                          blockRef: { targetDocId: target.id, targetBlockId, label: "Target B summary" },
                        },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: sharedP2,
                  variant: "text",
                  children: [
                    { type: "text", text: "S1 Parent Two | " },
                    {
                      type: "mega-block",
                      blockId: sharedC2,
                      variant: "text",
                      children: [
                        { type: "text", text: "S1 Mid Two | " },
                        {
                          type: "mega-block",
                          blockId: sharedNest2,
                          variant: "text",
                          children: [
                            { type: "text", text: "S1 nested two " },
                            { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: sharedRoot,
                  variant: "text",
                  children: [
                    { type: "text", text: "S1 root ref " },
                    { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: "rn4301smp001",
                  variant: "text",
                  children: [
                    { type: "text", text: "S1 Same Doc Parent | " },
                    {
                      type: "mega-block",
                      blockId: sameDocBlk,
                      variant: "text",
                      children: [
                        { type: "text", text: "S1 identical ctx " },
                        { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: "rn4301smp002",
                  variant: "text",
                  children: [
                    { type: "text", text: "S1 Same Blk Parent | " },
                    {
                      type: "mega-block",
                      blockId: sameBlkBlk,
                      variant: "text",
                      children: [
                        { type: "text", text: `S1 identical ctx ${target.title}` },
                        {
                          type: "mega-block-ref",
                          blockRef: { targetDocId: target.id, targetBlockId, label: "Target B summary" },
                        },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: "rn4301twp001",
                  variant: "text",
                  children: [
                    { type: "text", text: "S1 Twin P1 | " },
                    {
                      type: "mega-block",
                      blockId: twin1,
                      variant: "text",
                      children: [
                        { type: "text", text: "S1 twin ctx " },
                        { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: "rn4301twp002",
                  variant: "text",
                  children: [
                    { type: "text", text: "S1 Twin P2 | " },
                    {
                      type: "mega-block",
                      blockId: twin2,
                      variant: "text",
                      children: [
                        { type: "text", text: "S1 twin ctx " },
                        { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const s2 = await docs.createDoc(
        {
          title: "RN-43-01 Source 2",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: sharedP1,
                  variant: "text",
                  children: [
                    { type: "text", text: "S2 Parent Alpha | " },
                    {
                      type: "mega-block",
                      blockId: sharedNest1,
                      variant: "text",
                      children: [
                        { type: "text", text: "S2 nested one " },
                        { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: sharedP2,
                  variant: "text",
                  children: [
                    { type: "text", text: "S2 Parent Beta | " },
                    {
                      type: "mega-block",
                      blockId: sharedC2,
                      variant: "text",
                      children: [
                        { type: "text", text: "S2 Mid Beta | " },
                        {
                          type: "mega-block",
                          blockId: sharedNest2,
                          variant: "text",
                          children: [
                            { type: "text", text: "S2 nested two " },
                            { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                          ],
                        },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: sharedRoot,
                  variant: "text",
                  children: [
                    { type: "text", text: "S2 root ref " },
                    { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                  ],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);

      const project = (item: RootBacklinkItem) => ({
        sourceId: item.sourceId,
        contextSummary: item.contextSummary,
        sourceBlockId: item.sourceBlockId,
        sourcePath: item.sourcePath,
        href: item.href,
        targetBlockId: item.targetBlockId,
        targetBlockSummary: item.targetBlockSummary,
      });
      const sortKey = (entry: ReturnType<typeof project>) => JSON.stringify(entry);

      const expected = [
        {
          sourceId: s1.id,
          contextSummary: "S1 nested A -> B",
          sourceBlockId: sharedNest1,
          sourcePath: ["S1 Parent One |"],
          href: `/docs/${encodeURIComponent(s1.id)}?block=${encodeURIComponent(sharedNest1)}`,
          targetBlockId,
          targetBlockSummary: "Target B summary",
        },
        {
          sourceId: s1.id,
          contextSummary: `S1 nested two ${target.title}`,
          sourceBlockId: sharedNest2,
          sourcePath: ["S1 Parent Two |", "S1 Mid Two |"],
          href: `/docs/${encodeURIComponent(s1.id)}?block=${encodeURIComponent(sharedNest2)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
        {
          sourceId: s1.id,
          contextSummary: `S1 root ref ${target.title}`,
          sourceBlockId: sharedRoot,
          sourcePath: [],
          href: `/docs/${encodeURIComponent(s1.id)}?block=${encodeURIComponent(sharedRoot)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
        {
          sourceId: s1.id,
          contextSummary: `S1 identical ctx ${target.title}`,
          sourceBlockId: sameDocBlk,
          sourcePath: ["S1 Same Doc Parent |"],
          href: `/docs/${encodeURIComponent(s1.id)}?block=${encodeURIComponent(sameDocBlk)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
        {
          sourceId: s1.id,
          contextSummary: `S1 identical ctx ${target.title}`,
          sourceBlockId: sameBlkBlk,
          sourcePath: ["S1 Same Blk Parent |"],
          href: `/docs/${encodeURIComponent(s1.id)}?block=${encodeURIComponent(sameBlkBlk)}`,
          targetBlockId,
          targetBlockSummary: "Target B summary",
        },
        {
          sourceId: s1.id,
          contextSummary: `S1 twin ctx ${target.title}`,
          sourceBlockId: twin1,
          sourcePath: ["S1 Twin P1 |"],
          href: `/docs/${encodeURIComponent(s1.id)}?block=${encodeURIComponent(twin1)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
        {
          sourceId: s1.id,
          contextSummary: `S1 twin ctx ${target.title}`,
          sourceBlockId: twin2,
          sourcePath: ["S1 Twin P2 |"],
          href: `/docs/${encodeURIComponent(s1.id)}?block=${encodeURIComponent(twin2)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
        {
          sourceId: s2.id,
          contextSummary: `S2 nested one ${target.title}`,
          sourceBlockId: sharedNest1,
          sourcePath: ["S2 Parent Alpha |"],
          href: `/docs/${encodeURIComponent(s2.id)}?block=${encodeURIComponent(sharedNest1)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
        {
          sourceId: s2.id,
          contextSummary: `S2 nested two ${target.title}`,
          sourceBlockId: sharedNest2,
          sourcePath: ["S2 Parent Beta |", "S2 Mid Beta |"],
          href: `/docs/${encodeURIComponent(s2.id)}?block=${encodeURIComponent(sharedNest2)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
        {
          sourceId: s2.id,
          contextSummary: `S2 root ref ${target.title}`,
          sourceBlockId: sharedRoot,
          sourcePath: [],
          href: `/docs/${encodeURIComponent(s2.id)}?block=${encodeURIComponent(sharedRoot)}`,
          targetBlockId: undefined,
          targetBlockSummary: undefined,
        },
      ];

      // Predicate 1: exact multiset equality of all 10 expected items
      expect(result.items.map(project).sort((a, b) => sortKey(a).localeCompare(sortKey(b)))).toEqual(
        expected.sort((a, b) => sortKey(a).localeCompare(sortKey(b))),
      );

      // Predicate 2: twin blocks B_twin1 and B_twin2 preserve distinct sourceBlockIds
      const twinItems = result.items.filter(
        (item) => item.sourceId === s1.id && item.contextSummary === `S1 twin ctx ${target.title}`,
      );
      expect(twinItems.map((item) => item.sourceBlockId).sort()).toEqual([twin1, twin2].sort());

      // Predicates 3 & 4: plain doc-ref items retain own undefined targetBlockId & targetBlockSummary
      const plainDocRefItems = result.items.filter((item) => item.targetBlockId === undefined);
      expect(plainDocRefItems).toHaveLength(8);
      for (const item of plainDocRefItems) {
        expect(Object.hasOwn(item, "targetBlockId") && item.targetBlockId === undefined).toBe(true);
        expect(Object.hasOwn(item, "targetBlockSummary") && item.targetBlockSummary === undefined).toBe(true);
      }
    } finally {
      await client.close();
    }
  });

  it("RN-43-02: falls back to doc-level href and omits sourceBlockId/sourcePath for NULL, missing block, and broken parent chain", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const target = await docs.createDoc(
        { title: "RN-43-02 Target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const source = await docs.createDoc(
        { title: "RN-43-02 Source", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );

      // Broken parent chain block in mega_content_blocks
      await client.db.insert(megaContentBlocks).values({
        id: "rn43_02_orphan_row",
        sourceType: megaContentContainerTypes.DOC,
        sourceId: source.id,
        blockId: "rn4302orphan",
        parentBlockId: "rn4302dnglng",
        depth: 1,
        variant: megaContentBlockVariants.PARAGRAPH,
        textSummary: "Orphan block",
      });

      await client.db.insert(megaContentLinks).values([
        {
          id: "rn43_02_null_src",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: source.id,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "fallback-null",
        },
        {
          id: "rn43_02_missing_blk",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: source.id,
          sourceBlockId: "rn4302absent",
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "fallback-missing",
        },
        {
          id: "rn43_02_broken_chain",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: source.id,
          sourceBlockId: "rn4302orphan",
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "fallback-broken-chain",
        },
      ]);

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      const expectedHref = `/docs/${encodeURIComponent(source.id)}`;
      for (const summary of ["fallback-null", "fallback-missing", "fallback-broken-chain"]) {
        const item = result.items.find((entry) => entry.contextSummary === summary);
        expect(item, summary).toBeDefined();
        expect(item!.href, summary).toBe(expectedHref);
        expect("sourceBlockId" in item!, summary).toBe(false);
        expect("sourcePath" in item!, summary).toBe(false);
      }
    } finally {
      await client.close();
    }
  });

  it("RN-43-03: URI-encodes special characters in source doc ID and source block ID", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const target = await docs.createDoc(
        { title: "RN-43-03 Target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );

      const specialDocId = "rn43_03 a b/c";
      const specialBlockId = "x&y#z";
      const now = new Date();
      await client.db.insert(megaDocs).values({
        id: specialDocId,
        title: "Special chars source doc",
        authorId: USERS.tianjing.id,
        status: megaDocStatus.DRAFT,
        viewCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      await client.db.insert(megaContentBlocks).values({
        id: "rn43_03_special_blk_row",
        sourceType: megaContentContainerTypes.DOC,
        sourceId: specialDocId,
        blockId: specialBlockId,
        parentBlockId: null,
        depth: 0,
        variant: megaContentBlockVariants.PARAGRAPH,
        textSummary: "Special block",
      });
      await client.db.insert(megaContentLinks).values({
        id: "rn43_03_special_link",
        sourceType: megaContentContainerTypes.DOC,
        sourceId: specialDocId,
        sourceBlockId: specialBlockId,
        targetKind: "doc",
        targetId: target.id,
        contextSummary: "Special ref",
      });

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      expect(result.items).toHaveLength(1);
      expect(result.items[0]!.href).toBe(
        `/docs/${encodeURIComponent(specialDocId)}?block=${encodeURIComponent(specialBlockId)}`,
      );
    } finally {
      await client.close();
    }
  });

  it("RN-43-04: preserves exact href and omits sourceBlockId/sourcePath across all 6 non-doc source types", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const target = await docs.createDoc(
        { title: "RN-43-04 Target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const commentParentDoc = await docs.createDoc(
        { title: "RN-43-04 Comment Parent", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );

      const issueNumber = 4304;
      await client.db.insert(megaIssues).values({
        id: "issue_rn43_04",
        number: issueNumber,
        title: "RN-43-04 Issue",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });

      const clNumber = 4304;
      const clPublicId = "Rn43ClPub004";
      await client.db.insert(megaCls).values({
        id: "cl_rn43_04",
        number: clNumber,
        title: "RN-43-04 CL",
        state: megaClStates.WIP,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
        ci: megaClCiStatuses.QUEUED,
        merge: megaClMergeStates.NEEDS_REVIEW,
      });
      await client.db.insert(megaClPublicIds).values({
        number: clNumber,
        publicId: clPublicId,
      });

      const clCommentId = "rn43_04/cl cmt";
      const issueCommentId = "rn43_04/iss cmt";
      const docCommentId = "rn43_04/doc cmt";
      const inlineCommentId = "rn43_04_inline";

      await client.db.insert(megaClComments).values({
        id: clCommentId,
        clNumber,
        authorId: USERS.tianjing.id,
      });
      await client.db.insert(megaIssueComments).values({
        id: issueCommentId,
        issueNumber,
        authorId: USERS.tianjing.id,
      });
      await client.db.insert(megaDocComments).values({
        id: docCommentId,
        docId: commentParentDoc.id,
        authorId: USERS.tianjing.id,
      });

      await client.db.insert(megaContentLinks).values([
        {
          id: "rn43_04_lnk_issue",
          sourceType: megaContentContainerTypes.ISSUE,
          sourceId: "issue_rn43_04",
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "from issue",
        },
        {
          id: "rn43_04_lnk_cl",
          sourceType: megaContentContainerTypes.CL,
          sourceId: clPublicId,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "from cl",
        },
        {
          id: "rn43_04_lnk_cl_cmt",
          sourceType: megaContentContainerTypes.CL_COMMENT,
          sourceId: clCommentId,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "from cl comment",
        },
        {
          id: "rn43_04_lnk_iss_cmt",
          sourceType: megaContentContainerTypes.ISSUE_COMMENT,
          sourceId: issueCommentId,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "from issue comment",
        },
        {
          id: "rn43_04_lnk_doc_cmt",
          sourceType: megaContentContainerTypes.DOC_COMMENT,
          sourceId: docCommentId,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "from doc comment",
        },
        {
          id: "rn43_04_lnk_inline",
          sourceType: megaContentContainerTypes.INLINE_COMMENT,
          sourceId: inlineCommentId,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "from inline comment",
        },
      ]);

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);

      const expectedByType: ReadonlyArray<[string, string]> = [
        [megaContentContainerTypes.ISSUE, `/issues/${issueNumber}`],
        [megaContentContainerTypes.CL, `/cls/${clPublicId}`],
        [megaContentContainerTypes.CL_COMMENT, `/cls/${clPublicId}#comment-${encodeURIComponent(clCommentId)}`],
        [megaContentContainerTypes.ISSUE_COMMENT, `/issues/${issueNumber}#comment-${encodeURIComponent(issueCommentId)}`],
        [
          megaContentContainerTypes.DOC_COMMENT,
          `/docs/${encodeURIComponent(commentParentDoc.id)}#comment-${encodeURIComponent(docCommentId)}`,
        ],
        [megaContentContainerTypes.INLINE_COMMENT, "/docs"],
      ];

      for (const [sourceType, expectedHref] of expectedByType) {
        const item = result.items.find((entry) => entry.sourceType === sourceType);
        expect(item, sourceType).toBeDefined();
        expect(item!.href, sourceType).toBe(expectedHref);
        expect("sourceBlockId" in item!, sourceType).toBe(false);
        expect("sourcePath" in item!, sourceType).toBe(false);
      }
    } finally {
      await client.close();
    }
  });

  const setupClAliasFixture = async (
    client: ReturnType<typeof createDatabaseClient>,
    clNumber: number,
    clPublicId: string,
    clLegacyPublicId: string,
    prefix: string,
  ) => {
    const acl = createAclService(client.db);
    const blocksRepo = createBlocksRepo(client.db);
    const linksRepo = createLinksRepo(client.db);
    const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

    await client.db.insert(megaCls).values({
      id: `cl_${prefix}`,
      number: clNumber,
      title: `CL ${prefix}`,
      state: megaClStates.WIP,
      packageId: "pkg_engine",
      authorId: USERS.tianjing.id,
      ci: megaClCiStatuses.QUEUED,
      merge: megaClMergeStates.NEEDS_REVIEW,
    });
    await client.db.insert(megaClPublicIds).values({
      number: clNumber,
      publicId: clPublicId,
      legacyPublicId: clLegacyPublicId,
    });

    const readableBlockId = `${prefix}rdblk01`;
    const deletedBlockId = `${prefix}sdblk01`;
    const readable = await docs.createDoc(
      {
        title: `${prefix} Readable Doc`,
        body: JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId: `${prefix}rdpar01`,
                variant: "text",
                children: [
                  { type: "text", text: "CL Ancestor | " },
                  {
                    type: "mega-block",
                    blockId: readableBlockId,
                    variant: "text",
                    children: [
                      { type: "text", text: "See CL " },
                      { type: "mega-ref", ref: { kind: "cl", targetId: clPublicId, targetTitle: `CL ${prefix}` } },
                    ],
                  },
                ],
              },
            ],
          },
        }),
      },
      USERS.tianjing.id,
    );

    const softDeleted = await docs.createDoc(
      {
        title: `${prefix} Deleted Doc`,
        body: JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId: `${prefix}sdpar01`,
                variant: "text",
                children: [
                  { type: "text", text: "Deleted CL Ancestor | " },
                  {
                    type: "mega-block",
                    blockId: deletedBlockId,
                    variant: "text",
                    children: [
                      { type: "text", text: "Old CL " },
                      { type: "mega-ref", ref: { kind: "cl", targetId: clLegacyPublicId, targetTitle: `CL ${prefix}` } },
                    ],
                  },
                ],
              },
            ],
          },
        }),
      },
      USERS.tianjing.id,
    );
    await client.db
      .update(megaDocs)
      .set({ deletedAt: new Date("2026-11-30T12:00:00.000Z") })
      .where(eq(megaDocs.id, softDeleted.id));

    return { acl, blocksRepo, linksRepo, readable, softDeleted, readableBlockId, deletedBlockId };
  };

  it("RN-43-05: listBacklinks kind=cl returns source block location for readable doc and excludes soft-deleted doc on another alias", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const clPublicId = "Rn43ClPub005";
      const { acl, blocksRepo, linksRepo, readable, readableBlockId } = await setupClAliasFixture(
        client,
        4305,
        clPublicId,
        "Rn43ClPub-05",
        "r4305",
      );

      const result = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "cl", clPublicId, USERS.rafael.id);
      const docItems = result.items.filter((item) => item.sourceType === megaContentContainerTypes.DOC);
      expect(docItems).toHaveLength(1);
      expect(docItems[0]!.sourceId).toBe(readable.id);
      expect({
        sourceBlockId: docItems[0]!.sourceBlockId,
        sourcePath: docItems[0]!.sourcePath,
        href: docItems[0]!.href,
      }).toEqual({
        sourceBlockId: readableBlockId,
        sourcePath: ["CL Ancestor |"],
        href: `/docs/${encodeURIComponent(readable.id)}?block=${encodeURIComponent(readableBlockId)}`,
      });
    } finally {
      await client.close();
    }
  });

  it("RN-43-06: filter fixture (doc target) passes only readable source block keys to listBlockAncestorPaths", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const targetBlockId = "rn4306tgtblk";
      const target = await docs.createDoc(
        {
          title: "RN-43-06 Target",
          body: JSON.stringify({
            root: {
              children: [
                { type: "mega-block", blockId: targetBlockId, variant: "text", children: [{ type: "text", text: "T6 B" }] },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const makeSourceBody = (prefix: string) =>
        JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId: `${prefix}blk001`,
                variant: "text",
                children: [
                  { type: "text", text: `${prefix} doc ref ` },
                  { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                ],
              },
              {
                type: "mega-block",
                blockId: `${prefix}blk002`,
                variant: "text",
                children: [
                  { type: "mega-block-ref", blockRef: { targetDocId: target.id, targetBlockId, label: `${prefix} blk ref` } },
                ],
              },
            ],
          },
        });

      const readable = await docs.createDoc({ title: "RN-43-06 Readable", body: makeSourceBody("r436rd") }, USERS.tianjing.id);
      const softDeleted = await docs.createDoc({ title: "RN-43-06 Deleted", body: makeSourceBody("r436sd") }, USERS.tianjing.id);
      const denied = await docs.createDoc({ title: "RN-43-06 Denied", body: makeSourceBody("r436dn") }, USERS.tianjing.id);

      await client.db
        .update(megaDocs)
        .set({ deletedAt: new Date("2026-11-30T12:00:00.000Z") })
        .where(eq(megaDocs.id, softDeleted.id));
      await client.db.insert(megaDocCollaborators).values({
        id: "rn43_06_deny_collab",
        docId: denied.id,
        userId: USERS.rafael.id,
        role: "denied",
      });
      await client.db.insert(megaContentLinks).values([
        {
          id: "rn43_06_missing_doc",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: "rn43_06_missing_doc_id",
          sourceBlockId: "r436msblk001",
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "Missing doc ref",
        },
        {
          id: "rn43_06_missing_blk",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: "rn43_06_missing_doc_id",
          sourceBlockId: "r436msblk002",
          targetKind: "block",
          targetId: encodeBlockTargetId(target.id, targetBlockId),
          contextSummary: "Missing block ref",
        },
      ]);

      const spy = vi.mocked(listBlockAncestorPaths);
      spy.mockClear();

      await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);

      const passedKeys = spy.mock.calls
        .flatMap((call) => call[1])
        .map((k) => `${k.sourceType}:${k.sourceId}:${k.blockId}`)
        .sort();
      expect(passedKeys).toEqual(
        [
          `doc:${readable.id}:r436rdblk001`,
          `doc:${readable.id}:r436rdblk002`,
        ].sort(),
      );
    } finally {
      await client.close();
    }
  });

  it("RN-43-07: listBacklinks kind=cl passes only readable source block key to listBlockAncestorPaths", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const clPublicId = "Rn43ClPub007";
      const { acl, blocksRepo, linksRepo, readable, readableBlockId } = await setupClAliasFixture(
        client,
        4307,
        clPublicId,
        "Rn43ClPub-07",
        "r4307",
      );

      const spy = vi.mocked(listBlockAncestorPaths);
      spy.mockClear();

      await listBacklinks(client.db, linksRepo, blocksRepo, acl, "cl", clPublicId, USERS.rafael.id);

      const passedKeys = spy.mock.calls
        .flatMap((call) => call[1])
        .map((k) => ({ sourceType: k.sourceType, sourceId: k.sourceId, blockId: k.blockId }));
      expect(passedKeys).toEqual([
        { sourceType: megaContentContainerTypes.DOC, sourceId: readable.id, blockId: readableBlockId },
      ]);
    } finally {
      await client.close();
    }
  });

  it("RN-43-08: deduplicates 201 refs across doc and block targets into 200 unique keys and invokes listBlockAncestorPaths once", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const targetBlockId = "rn4308tgtblk";
      const target = await docs.createDoc(
        {
          title: "RN-43-08 Target",
          body: JSON.stringify({
            root: {
              children: [
                { type: "mega-block", blockId: targetBlockId, variant: "text", children: [{ type: "text", text: "T8 B" }] },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );
      const source = await docs.createDoc(
        { title: "RN-43-08 Source", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );

      const blockIds = Array.from({ length: 200 }, (_, i) => `r4308b${String(i + 1).padStart(6, "0")}`);
      await client.db.insert(megaContentBlocks).values(
        blockIds.map((blockId, idx) => ({
          id: `rn43_08_blk_${idx}`,
          sourceType: megaContentContainerTypes.DOC,
          sourceId: source.id,
          blockId,
          parentBlockId: null,
          depth: 0,
          variant: megaContentBlockVariants.PARAGRAPH,
          textSummary: `Block ${idx + 1}`,
        })),
      );

      const encodedTarget = encodeBlockTargetId(target.id, targetBlockId);
      const docGroupLinks = blockIds.slice(0, 100).map((blockId, idx) => ({
        id: `rn43_08_doc_lnk_${idx}`,
        sourceType: megaContentContainerTypes.DOC,
        sourceId: source.id,
        sourceBlockId: blockId,
        targetKind: "doc",
        targetId: target.id,
        contextSummary: `doc ref ${idx}`,
      }));
      // Overlap blockIds[99] in both doc-ref and block-ref groups => 100 + 101 = 201 links, 200 unique source blocks
      const blockGroupLinks = blockIds.slice(99, 200).map((blockId, idx) => ({
        id: `rn43_08_blk_lnk_${idx}`,
        sourceType: megaContentContainerTypes.DOC,
        sourceId: source.id,
        sourceBlockId: blockId,
        targetKind: "block",
        targetId: encodedTarget,
        contextSummary: `blk ref ${idx}`,
      }));
      await client.db.insert(megaContentLinks).values([...docGroupLinks, ...blockGroupLinks]);

      const spy = vi.mocked(listBlockAncestorPaths);
      spy.mockClear();

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      expect(result.items).toHaveLength(201);
      expect(spy).toHaveBeenCalledTimes(1);
      const sentKeys = spy.mock.calls[0]![1].map((k) => `${k.sourceType}:${k.sourceId}:${k.blockId}`).sort();
      expect(sentKeys).toEqual(blockIds.map((blockId) => `doc:${source.id}:${blockId}`).sort());
    } finally {
      await client.close();
    }
  });

  const setupBatch201Fixture = async (
    client: ReturnType<typeof createDatabaseClient>,
    prefix: string,
  ) => {
    const acl = createAclService(client.db);
    const blocksRepo = createBlocksRepo(client.db);
    const linksRepo = createLinksRepo(client.db);
    const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

    const target = await docs.createDoc(
      { title: `${prefix} Target`, body: createEmptyMegaDocumentEditorStateJSON() },
      USERS.tianjing.id,
    );
    const source = await docs.createDoc(
      { title: `${prefix} Source`, body: createEmptyMegaDocumentEditorStateJSON() },
      USERS.tianjing.id,
    );

    const blockIds = Array.from({ length: 201 }, (_, i) => `${prefix}b${String(i + 1).padStart(5, "0")}`);
    await client.db.insert(megaContentBlocks).values(
      blockIds.map((blockId, idx) => ({
        id: `${prefix}_blk_${idx}`,
        sourceType: megaContentContainerTypes.DOC,
        sourceId: source.id,
        blockId,
        parentBlockId: null,
        depth: 0,
        variant: megaContentBlockVariants.PARAGRAPH,
        textSummary: `Batch block ${idx + 1}`,
      })),
    );

    const links = [
      ...blockIds.map((blockId, idx) => ({
        id: `${prefix}_lnk_${idx}`,
        sourceType: megaContentContainerTypes.DOC,
        sourceId: source.id,
        sourceBlockId: blockId,
        targetKind: "doc",
        targetId: target.id,
        contextSummary: `ref ${idx}`,
      })),
      {
        id: `${prefix}_lnk_extra_0`,
        sourceType: megaContentContainerTypes.DOC,
        sourceId: source.id,
        sourceBlockId: blockIds[0]!,
        targetKind: "doc",
        targetId: target.id,
        contextSummary: "extra ref 0",
      },
      {
        id: `${prefix}_lnk_extra_1`,
        sourceType: megaContentContainerTypes.DOC,
        sourceId: source.id,
        sourceBlockId: blockIds[1]!,
        targetKind: "doc",
        targetId: target.id,
        contextSummary: "extra ref 1",
      },
    ];
    await client.db.insert(megaContentLinks).values(links);

    return { acl, blocksRepo, linksRepo, target, source, blockIds };
  };

  it("RN-43-09: chunks 201 unique source block keys across 2 listBlockAncestorPaths calls without duplicate keys", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const { acl, blocksRepo, linksRepo, target, source, blockIds } = await setupBatch201Fixture(client, "r4309");

      const spy = vi.mocked(listBlockAncestorPaths);
      spy.mockClear();

      await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);

      expect(spy).toHaveBeenCalledTimes(2);
      const allKeys = spy.mock.calls.flatMap((call) => call[1]).map((k) => `${k.sourceType}:${k.sourceId}:${k.blockId}`);
      expect(allKeys).toHaveLength(201);
      expect(new Set(allKeys).size).toBe(201);
      expect(allKeys.slice().sort()).toEqual(blockIds.map((blockId) => `doc:${source.id}:${blockId}`).sort());
    } finally {
      await client.close();
    }
  });

  it("RN-43-10: preserves all 203 backlink items with exact per-block multiplicity after deduplicated ancestor lookup", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const { acl, blocksRepo, linksRepo, target, blockIds } = await setupBatch201Fixture(client, "r4310");

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      expect(result.items).toHaveLength(203);

      const counts = new Map<string, number>();
      for (const item of result.items) {
        expect(item.sourceBlockId).toBeDefined();
        counts.set(item.sourceBlockId!, (counts.get(item.sourceBlockId!) ?? 0) + 1);
      }
      const expectedCounts = new Map<string, number>(
        blockIds.map((blockId, idx) => [blockId, idx < 2 ? 2 : 1]),
      );
      expect(counts).toEqual(expectedCounts);
    } finally {
      await client.close();
    }
  });

  it("RN-43-11: does not call listBlockAncestorPaths when all doc source link rows have NULL source_block_id", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const target = await docs.createDoc(
        { title: "RN-43-11 Target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const source = await docs.createDoc(
        { title: "RN-43-11 Source", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      await client.db.insert(megaContentLinks).values([
        {
          id: "rn43_11_null_1",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: source.id,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "null 1",
        },
        {
          id: "rn43_11_null_2",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: source.id,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "null 2",
        },
      ]);

      const spy = vi.mocked(listBlockAncestorPaths);
      spy.mockClear();

      const result = await listDocBacklinks(client.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      expect(result.items).toHaveLength(2);
      expect(spy).toHaveBeenCalledTimes(0);
    } finally {
      await client.close();
    }
  });

  it("RN-43-12: honors injected LinksRepo subset and empty repos for doc and issue targets with zero fallback SELECTs on mega_content_links", async () => {
    const instrumented = createInstrumentedDb(connectionString);
    try {
      const acl = createAclService(instrumented.db);
      const blocksRepo = createBlocksRepo(instrumented.db);
      const defaultLinksRepo = createLinksRepo(instrumented.db);
      const docs = createDocsService(instrumented.db, acl, blocksRepo, defaultLinksRepo);

      const target = await docs.createDoc(
        { title: "RN-43-12 Target", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const issueNumber = 4312;
      await instrumented.db.insert(megaIssues).values({
        id: "issue_rn43_12",
        number: issueNumber,
        title: "RN-43-12 Issue",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });

      const sourceA = await docs.createDoc(
        { title: "RN-43-12 Source A", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );
      const sourceB = await docs.createDoc(
        { title: "RN-43-12 Source B", body: createEmptyMegaDocumentEditorStateJSON() },
        USERS.tianjing.id,
      );

      const ts = new Date("2026-11-30T12:00:00.000Z");
      await instrumented.db.insert(megaContentLinks).values([
        {
          id: "rn43_12_doc_a",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: sourceA.id,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "A -> doc",
          createdAt: ts,
        },
        {
          id: "rn43_12_doc_b",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: sourceB.id,
          sourceBlockId: null,
          targetKind: "doc",
          targetId: target.id,
          contextSummary: "B -> doc",
          createdAt: ts,
        },
        {
          id: "rn43_12_iss_a",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: sourceA.id,
          sourceBlockId: null,
          targetKind: "issue",
          targetId: String(issueNumber),
          contextSummary: "A -> issue",
          createdAt: ts,
        },
        {
          id: "rn43_12_iss_b",
          sourceType: megaContentContainerTypes.DOC,
          sourceId: sourceB.id,
          sourceBlockId: null,
          targetKind: "issue",
          targetId: String(issueNumber),
          contextSummary: "B -> issue",
          createdAt: ts,
        },
      ]);

      // (1) Partial custom LinksRepo returning only sourceA
      const partialRepo: LinksRepo = {
        rebuildForSource: async () => [],
        listBySource: async () => [],
        deleteForSource: async () => {},
        async listByTarget(targetKind, targetId) {
          if (targetKind === "doc" && targetId === target.id) {
            return [{ sourceType: megaContentContainerTypes.DOC, sourceId: sourceA.id, contextSummary: "A -> doc", createdAt: ts }];
          }
          if (targetKind === "issue" && targetId === String(issueNumber)) {
            return [{ sourceType: megaContentContainerTypes.DOC, sourceId: sourceA.id, contextSummary: "A -> issue", createdAt: ts }];
          }
          return [];
        },
      };

      const partialDocRes = await listDocBacklinks(instrumented.db, partialRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      expect(partialDocRes.items.map((i) => i.sourceId)).toEqual([sourceA.id]);

      const partialIssueRes = await listBacklinks(
        instrumented.db,
        partialRepo,
        blocksRepo,
        acl,
        "issue",
        String(issueNumber),
        USERS.rafael.id,
      );
      expect(partialIssueRes.items.map((i) => i.sourceId)).toEqual([sourceA.id]);

      // (2) Empty custom LinksRepo => empty items AND 0 SELECTs on mega_content_links
      const emptyRepo: LinksRepo = {
        rebuildForSource: async () => [],
        listBySource: async () => [],
        deleteForSource: async () => {},
        listByTarget: async () => [],
      };

      instrumented.clearQueries();
      const emptyDocRes = await listDocBacklinks(instrumented.db, emptyRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      expect(emptyDocRes.items).toEqual([]);
      expect(instrumented.linksSelectQueries()).toHaveLength(0);

      instrumented.clearQueries();
      const emptyIssueRes = await listBacklinks(
        instrumented.db,
        emptyRepo,
        blocksRepo,
        acl,
        "issue",
        String(issueNumber),
        USERS.rafael.id,
      );
      expect(emptyIssueRes.items).toEqual([]);
      expect(instrumented.linksSelectQueries()).toHaveLength(0);
    } finally {
      await instrumented.close();
    }
  });

  it("RN-43-18: createLinksRepo(database).listByTarget returns strictly 4-key LinkTargetRow objects without sourceBlockId property", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const linksRepo = createLinksRepo(client.db);
      const targetId = "rn43_18_target";
      await client.db.insert(megaContentLinks).values({
        id: "rn43_18_link",
        sourceType: megaContentContainerTypes.DOC,
        sourceId: "rn43_18_source",
        sourceBlockId: "rn4318blk001",
        targetKind: "doc",
        targetId,
        contextSummary: "Pure 4-key projection check",
      });

      const rows = await linksRepo.listByTarget("doc", targetId);
      expect(rows).toHaveLength(1);
      const row = rows[0]!;
      const ownKeys = Reflect.ownKeys(row);
      expect(ownKeys).toHaveLength(4);
      expect(ownKeys.map((k) => String(k)).sort()).toEqual(["contextSummary", "createdAt", "sourceId", "sourceType"]);
      expect("sourceBlockId" in row).toBe(false);
    } finally {
      await client.close();
    }
  });

  it("RN-43-19: listBacklinks kind=issue with default LinksRepo returns sourceBlockId, sourcePath, and ?block= href", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const issueNumber = 4319;
      await client.db.insert(megaIssues).values({
        id: "issue_rn43_19",
        number: issueNumber,
        title: "RN-43-19 Issue",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });

      const nestedBlockId = "rn4319nstblk";
      const source = await docs.createDoc(
        {
          title: "RN-43-19 Source Doc",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: "rn4319parblk",
                  variant: "text",
                  children: [
                    { type: "text", text: "Issue Parent | " },
                    {
                      type: "mega-block",
                      blockId: nestedBlockId,
                      variant: "text",
                      children: [
                        { type: "text", text: "Tracks issue " },
                        { type: "mega-ref", ref: { kind: "issue", targetId: String(issueNumber), targetTitle: "RN-43-19 Issue" } },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const result = await listBacklinks(
        client.db,
        linksRepo,
        blocksRepo,
        acl,
        "issue",
        String(issueNumber),
        USERS.rafael.id,
      );
      const docItem = result.items.find((item) => item.sourceId === source.id);
      expect(docItem).toBeDefined();
      expect({
        sourceBlockId: docItem!.sourceBlockId,
        sourcePath: docItem!.sourcePath,
        href: docItem!.href,
      }).toEqual({
        sourceBlockId: nestedBlockId,
        sourcePath: ["Issue Parent |"],
        href: `/docs/${encodeURIComponent(source.id)}?block=${encodeURIComponent(nestedBlockId)}`,
      });
    } finally {
      await client.close();
    }
  });

  it("RN-43-20: single-query source_block_id fetch, zero extra mega_content_links SELECTs in listDocBacklinks, and same-ms concurrent rebuild isolation", async () => {
    const instrumented = createInstrumentedDb(connectionString);
    try {
      const acl = createAclService(instrumented.db);
      const blocksRepo = createBlocksRepo(instrumented.db);
      const linksRepo = createLinksRepo(instrumented.db);
      const docs = createDocsService(instrumented.db, acl, blocksRepo, linksRepo);

      // (1) & (2) Target doc T with exactly 1 owned block B; both doc-level and block-level refs non-empty
      const targetBlockId = "rn4320tgtblk";
      const target = await docs.createDoc(
        {
          title: "RN-43-20 Target",
          body: JSON.stringify({
            root: {
              children: [
                { type: "mega-block", blockId: targetBlockId, variant: "text", children: [{ type: "text", text: "Single target B" }] },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const docSrcBlk = "rn4320docsrc";
      const blkSrcBlk = "rn4320blksrc";
      const source = await docs.createDoc(
        {
          title: "RN-43-20 Source",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: "rn4320par001",
                  variant: "text",
                  children: [
                    { type: "text", text: "Doc Ref Parent | " },
                    {
                      type: "mega-block",
                      blockId: docSrcBlk,
                      variant: "text",
                      children: [
                        { type: "text", text: "Doc ref " },
                        { type: "mega-ref", ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                      ],
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: "rn4320par002",
                  variant: "text",
                  children: [
                    { type: "text", text: "Blk Ref Parent | " },
                    {
                      type: "mega-block",
                      blockId: blkSrcBlk,
                      variant: "text",
                      children: [
                        { type: "text", text: "Blk ref" },
                        {
                          type: "mega-block-ref",
                          blockRef: { targetDocId: target.id, targetBlockId, label: "Single target B" },
                        },
                      ],
                    },
                  ],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      // Part (1): single SELECT on mega_content_links including source_block_id
      instrumented.clearQueries();
      const listed = await linksRepo.listByTarget("doc", target.id);
      expect(listed).toHaveLength(1);
      const listByTargetSelects = instrumented.linksSelectQueries();
      expect(listByTargetSelects).toHaveLength(1);
      expect(listByTargetSelects[0]).toMatch(/source_block_id/i);

      // Part (2): full listDocBacklinks with 1 target block => exactly 2 SELECTs on mega_content_links, both with source_block_id
      instrumented.clearQueries();
      const fullRes = await listDocBacklinks(instrumented.db, linksRepo, blocksRepo, acl, target.id, USERS.rafael.id);
      const fullSelects = instrumented.linksSelectQueries();
      expect(fullSelects).toHaveLength(2);
      for (const sqlText of fullSelects) {
        expect(sqlText).toMatch(/source_block_id/i);
      }

      const docLevelItem = fullRes.items.find((item) => item.targetBlockId === undefined);
      const blkLevelItem = fullRes.items.find((item) => item.targetBlockId === targetBlockId);
      expect(
        {
          doc: docLevelItem && {
            sourceBlockId: docLevelItem.sourceBlockId,
            sourcePath: docLevelItem.sourcePath,
            href: docLevelItem.href,
          },
          block: blkLevelItem && {
            sourceBlockId: blkLevelItem.sourceBlockId,
            sourcePath: blkLevelItem.sourcePath,
            href: blkLevelItem.href,
          },
        },
      ).toEqual({
        doc: {
          sourceBlockId: docSrcBlk,
          sourcePath: ["Doc Ref Parent |"],
          href: `/docs/${encodeURIComponent(source.id)}?block=${encodeURIComponent(docSrcBlk)}`,
        },
        block: {
          sourceBlockId: blkSrcBlk,
          sourcePath: ["Blk Ref Parent |"],
          href: `/docs/${encodeURIComponent(source.id)}?block=${encodeURIComponent(blkSrcBlk)}`,
        },
      });

      // Part (3): same-ms concurrent link rebuild moving ref from block A to block B does not misattribute
      const fixedT0 = new Date("2026-11-30T15:00:00.000Z");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(fixedT0);
      try {
        const raceTarget = await docs.createDoc(
          {
            title: "RN-43-20 Race Target",
            body: JSON.stringify({
              root: {
                children: [
                  { type: "mega-block", blockId: "rn4320rcetgt", variant: "text", children: [{ type: "text", text: "Race target block" }] },
                ],
              },
            }),
          },
          USERS.tianjing.id,
        );

        const blockA = "rn4320race_a";
        const blockB = "rn4320race_b";
        const initialBody = JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId: "rn4320rcepa1",
                variant: "text",
                children: [
                  { type: "text", text: "Path Alpha | " },
                  {
                    type: "mega-block",
                    blockId: blockA,
                    variant: "text",
                    children: [
                      { type: "text", text: "Shared race summary " },
                      { type: "mega-ref", ref: { kind: "doc", targetId: raceTarget.id, targetTitle: raceTarget.title } },
                    ],
                  },
                ],
              },
              {
                type: "mega-block",
                blockId: "rn4320rcepb1",
                variant: "text",
                children: [
                  { type: "text", text: "Path Beta | " },
                  {
                    type: "mega-block",
                    blockId: blockB,
                    variant: "text",
                    children: [{ type: "text", text: "Block B placeholder" }],
                  },
                ],
              },
            ],
          },
        });
        const movedBody = JSON.stringify({
          root: {
            children: [
              {
                type: "mega-block",
                blockId: "rn4320rcepa1",
                variant: "text",
                children: [
                  { type: "text", text: "Path Alpha | " },
                  {
                    type: "mega-block",
                    blockId: blockA,
                    variant: "text",
                    children: [{ type: "text", text: "Block A cleared" }],
                  },
                ],
              },
              {
                type: "mega-block",
                blockId: "rn4320rcepb1",
                variant: "text",
                children: [
                  { type: "text", text: "Path Beta | " },
                  {
                    type: "mega-block",
                    blockId: blockB,
                    variant: "text",
                    children: [
                      { type: "text", text: "Shared race summary " },
                      { type: "mega-ref", ref: { kind: "doc", targetId: raceTarget.id, targetTitle: raceTarget.title } },
                    ],
                  },
                ],
              },
            ],
          },
        });

        const raceSource = await docs.createDoc({ title: "RN-43-20 Race Source", body: initialBody }, USERS.tianjing.id);

        let rebuiltOnce = false;
        const racingRepo: LinksRepo = {
          rebuildForSource: (st, sid, body) => linksRepo.rebuildForSource(st, sid, body),
          listBySource: (st, sid) => linksRepo.listBySource(st, sid),
          deleteForSource: (st, sid) => linksRepo.deleteForSource(st, sid),
          async listByTarget(targetKind, targetId) {
            const rows = await linksRepo.listByTarget(targetKind, targetId);
            if (!rebuiltOnce && targetKind === "doc" && targetId === raceTarget.id) {
              rebuiltOnce = true;
              await linksRepo.rebuildForSource(megaContentContainerTypes.DOC, raceSource.id, movedBody);
            }
            return rows;
          },
        };

        const raceRes = await listDocBacklinks(instrumented.db, racingRepo, blocksRepo, acl, raceTarget.id, USERS.rafael.id);
        expect(rebuiltOnce).toBe(true);
        expect(raceRes.items).toHaveLength(1);
        expect({
          sourceBlockId: raceRes.items[0]!.sourceBlockId,
          sourcePath: raceRes.items[0]!.sourcePath,
          href: raceRes.items[0]!.href,
        }).toEqual({
          sourceBlockId: blockA,
          sourcePath: ["Path Alpha |"],
          href: `/docs/${encodeURIComponent(raceSource.id)}?block=${encodeURIComponent(blockA)}`,
        });
      } finally {
        vi.useRealTimers();
      }
    } finally {
      await instrumented.close();
    }
  });

  it("indexes and resolves live mega2 CL mappings (megaClLinks) and issue publicIds", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const liveNumber = 5101;
      const liveLink = "TCVYVMMP";
      const livePublicId = "xOtAzdrbtNuP";
      await client.db.insert(megaClLinks).values({ link: liveLink, number: liveNumber });
      await client.db.insert(megaClPublicIds).values({ number: liveNumber, publicId: livePublicId });

      const issueNumber = 5102;
      const issuePublicId = "IssLive05102";
      await client.db.insert(megaIssues).values({
        id: "issue_live_5102",
        number: issueNumber,
        publicId: issuePublicId,
        title: "Live Issue Backlink",
        state: megaIssueStates.OPEN,
        priority: megaIssuePriorities.P2,
        packageId: "pkg_engine",
        authorId: USERS.tianjing.id,
      });

      const titleIndex = await getTitleIndex(client.db, acl, USERS.tianjing.id);
      expect(titleIndex).toContainEqual(
        expect.objectContaining({
          kind: "cl",
          targetId: livePublicId,
          detail: livePublicId,
          aliases: expect.arrayContaining([String(liveNumber), `!${liveNumber}`, liveLink]),
        }),
      );

      const docSource = await docs.createDoc(
        {
          title: "Live CL Ref Doc",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: "livecldoc001",
                  variant: "text",
                  children: [
                    { type: "mega-ref", ref: { kind: "cl", targetId: livePublicId, targetTitle: "Add libra" } },
                    { type: "mega-ref", ref: { kind: "issue", targetId: String(issueNumber), targetTitle: "Live Issue Backlink" } },
                  ],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const liveCommentBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "liveclcmt001",
              variant: "text",
              children: [
                { type: "mega-ref", ref: { kind: "cl", targetId: liveLink, targetTitle: "!TCVYVMMP" } },
                { type: "mega-ref", ref: { kind: "issue", targetId: issuePublicId, targetTitle: "Live Issue Backlink" } },
              ],
            },
          ],
        },
      });
      await linksRepo.rebuildForSource(megaContentContainerTypes.CL_COMMENT, `${liveNumber}:m2_conv_5101`, liveCommentBody);

      const byPublicId = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "cl", livePublicId, USERS.rafael.id);
      const byLink = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "cl", liveLink, USERS.rafael.id);
      const byNumber = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "cl", String(liveNumber), USERS.rafael.id);
      expect(byLink).toEqual(byPublicId);
      expect(byNumber).toEqual(byPublicId);
      expect(byPublicId.items).toEqual(
        expect.arrayContaining([
          expect.objectContaining({ sourceType: megaContentContainerTypes.DOC, sourceId: docSource.id }),
          expect.objectContaining({
            sourceType: megaContentContainerTypes.CL_COMMENT,
            sourceId: `${liveNumber}:m2_conv_5101`,
            href: `/cls/${livePublicId}#comment-m2_conv_5101`,
          }),
        ]),
      );

      const issByNum = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "issue", String(issueNumber), USERS.rafael.id);
      const issByPub = await listBacklinks(client.db, linksRepo, blocksRepo, acl, "issue", issuePublicId, USERS.rafael.id);
      expect(issByPub).toEqual(issByNum);
      expect(issByNum.items).toHaveLength(2);
    } finally {
      await client.close();
    }
  });
});

describe("RN-43 public type contracts (compiled by CMD-01)", () => {
  it("RN-43-13: legacy BacklinkItem without sourceBlockId/sourcePath stays assignable to root BacklinkItem", () => {
    const legacy: RootBacklinkItem = {
      sourceType: "doc",
      sourceId: "doc_legacy",
      sourceTitle: "Legacy Doc",
      contextSummary: "legacy summary",
      createdAt: "2026-11-30T00:00:00.000Z",
      href: "/docs/doc_legacy",
    };
    expect(legacy.href).toBe("/docs/doc_legacy");
  });

  it("RN-43-16: root BacklinkItem exposes sourceBlockId as string | undefined and sourcePath as string[] | undefined", () => {
    type CheckSourceBlockId = AssertTrue<TypeEqual<RootBacklinkItem["sourceBlockId"], string | undefined>>;
    type CheckSourcePath = AssertTrue<TypeEqual<RootBacklinkItem["sourcePath"], string[] | undefined>>;
    const typeChecks: [CheckSourceBlockId, CheckSourcePath] = [true, true];
    expect(typeChecks).toEqual([true, true]);
  });

  it("RN-43-17: root LinksRepo['listByTarget'] row keys remain strictly the existing 4 keys", () => {
    type ListedRow = Awaited<ReturnType<RootLinksRepo["listByTarget"]>>[number];
    type CheckKeys = AssertTrue<
      TypeEqual<keyof ListedRow, "sourceType" | "sourceId" | "contextSummary" | "createdAt">
    >;
    const keyCheck: CheckKeys = true;
    expect(keyCheck).toBe(true);
  });
});
