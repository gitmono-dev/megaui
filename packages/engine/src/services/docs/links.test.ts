import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createDatabaseClient,
  megaClComments,
  megaCls,
  megaClPublicIds,
  megaClCiStatuses,
  megaClMergeStates,
  megaClStates,
  megaContentContainerTypes,
  megaContentLinks,
  megaDocCollaborators,
  megaDocComments,
  megaDocs,
  megaDocStatus,
  megaIssuePriorities,
  megaIssues,
  megaIssueStates,
} from "@megaui/database";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { and, eq, sql } from "drizzle-orm";
import { afterAll, beforeAll, describe, expect, it, vi } from "vitest";
import { createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";
import { MegaNotFoundError, MegaUnauthorizedError } from "../../errors";
import { seedMegaDatabase } from "../../seed";
import { SAMPLE_DOC, USERS } from "../../testing/fixtures";
import { createAclService } from "../acl";
import { createBlocksRepo } from "./blocks";
import {
  createLinksRepo,
  countReadableBlockReferences,
  encodeBlockTargetId,
  extractRefsFromEditorState,
  getTitleIndex,
  listBacklinks,
  listDocBacklinks,
  listDocUnlinked,
  rebuildDocLinks,
  resolveOrCreateDoc,
} from "./links";
import { createDocsService } from "./docs";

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
          contextSummary: "Child ref Target X Outer ref Target Y",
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
});
