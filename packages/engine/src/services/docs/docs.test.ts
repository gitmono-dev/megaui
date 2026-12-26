import { exportPages, importPages } from "@megaui/core";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  createDatabaseClient,
  megaContent,
  megaContentContainerTypes,
  megaContentLinks,
  megaDocCollaboratorRoles,
  megaDocCollaborators,
  megaDocs,
  megaDocVersions,
} from "@megaui/database";
import { and, desc, eq, sql } from "drizzle-orm";
import { migrate } from "drizzle-orm/node-postgres/migrator";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import {
  MegaBadRequestError,
  MegaConflictError,
  MegaForbiddenError,
  MegaNotFoundError,
  MegaTitleConflictError,
  MegaUnauthorizedError,
} from "../../errors";
import { seedMegaDatabase } from "../../seed";
import { SAMPLE_DOC, USERS } from "../../testing/fixtures";
import { createAclService } from "../acl";
import { createBot } from "../bots";
import { createBlocksRepo, listBlocksForDoc } from "./blocks";
import { BODY_FORMAT_VERSION_LEGACY } from "./body-format";
import { createDocsService } from "./docs";
import { createLinksRepo, listDocUnlinked, resolveOrCreateDoc } from "./links";
import { validateDocBodyJson } from "./validation";

const dirname = path.dirname(fileURLToPath(import.meta.url));
const migrationsFolder = path.resolve(dirname, "../../../../database/drizzle");
const adminDatabaseUrl = process.env.DATABASE_URL;

if (!adminDatabaseUrl) {
  if (process.env.CI === "true") {
    throw new Error("[@megaui/engine] docs/docs.test.ts: DATABASE_URL is required in CI.");
  }
  console.warn("[@megaui/engine] docs/docs.test.ts: DATABASE_URL is unset — skipping PG docs suite.");
}

function oneShotDatabaseUrl(baseUrl: string, dbName: string): string {
  const url = new URL(baseUrl);
  url.pathname = `/${dbName}`;
  return url.toString();
}

const EMPTY_BODY = '{"root":{"children":[]}}';

describe.skipIf(!adminDatabaseUrl)("createDocsService CRUD/rename/version/star (EG-03, throwaway PG)", () => {
  const testDbName = `megaui_test_docs_${Date.now()}_${randomUUID().replace(/-/g, "").slice(0, 8)}`;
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

  it("shares explicitly and keeps trash, restore, expiry and purge owner scoped", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const { db } = client;
      const acl = createAclService(db);
      const docs = createDocsService(db, acl, createBlocksRepo(db), createLinksRepo(db));
      const owner = USERS.tianjing.id;
      const peer = USERS.rafael.id;
      const original = await docs.createEmptyDoc({ title: "Trash lifecycle" }, owner);
      const id = original.id;
      await expect(docs.shareDoc(id, peer, owner)).rejects.toThrow();
      await docs.shareDoc(id, owner, peer);
      expect((await docs.getDoc(id, peer)).collaborators.map(c=>c.id)).toContain(peer);
      const block = JSON.parse(original.body).root.children[0].blockId;
      await docs.addDocComment(id,"Comment",peer,undefined,block);
      expect((await docs.listDocComments(id,owner))[0]?.blockId).toBe(block);
      await docs.deleteDoc(id,owner);
      await expect(docs.board(id, block, peer)).rejects.toBeInstanceOf(MegaNotFoundError);
      await expect(docs.activity(id, block, owner)).rejects.toBeInstanceOf(MegaNotFoundError);
      expect(await docs.listTrash(peer)).toEqual([]);
      await expect(docs.updateTrash(id,"restore",peer)).rejects.toThrow();
      await expect(docs.updateTrash(id,"purge",peer)).rejects.toThrow();
      const row=(await docs.listTrash(owner)).find(d=>d.id===id);
      expect(row!.purgeAt!.valueOf()-Date.now()).toBeGreaterThan(89*86400000);
      await docs.createEmptyDoc({title:original.title},owner);
      await expect(docs.updateTrash(id,"restore",owner)).rejects.toBeInstanceOf(MegaTitleConflictError);
      await docs.updateTrash(id,"restore",owner,"Restored from trash");
      const restored=await docs.getDoc(id,peer);
      expect(restored.body).toBe(original.body);
      expect(restored.botWriteEpoch).toBeGreaterThan(original.botWriteEpoch!);
      await docs.deleteDoc(id,owner);
      await docs.expireTrash();
      expect((await docs.listTrash(owner)).some(d=>d.id===id)).toBe(true);
      await db.execute(sql`UPDATE mega_docs SET purge_at = now() - interval '1 minute' WHERE id = ${id}`);
      await docs.expireTrash();
      expect((await docs.listTrash(owner)).some(d=>d.id===id)).toBe(false);
      await expect(docs.getDoc(id,owner)).rejects.toThrow();
    } finally {
      await client.close();
    }
  });

  it("creates a doc with an owner collaborator and a v1 version", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));

      const created = await docs.createDoc({ title: "New doc", body: EMPTY_BODY, excerpt: "hello" }, USERS.tianjing.id);
      expect(created.title).toBe("New doc");
      expect(created.author.id).toBe(USERS.tianjing.id);
      expect(created.collaborators.map((c) => c.id)).toEqual([USERS.tianjing.id]);
      expect(created.versions).toHaveLength(1);
      expect(created.versions[0]).toMatchObject({ version: 1, summary: "Created document" });
      expect(created.starred).toBe(false);
      expect(created).not.toHaveProperty("status");

      const fetched = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(fetched).toEqual(created);
    } finally {
      await client.close();
    }
  });

  it("attributes merged edits to their writers and scopes workspace and block actions", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const owner = USERS.tianjing.id;
      const peer = USERS.rafael.id;
      const viewer = USERS.eleanor.id;
      const pages = importPages(JSON.stringify([{
        title: "Activity and worksets",
        children: [{ string: "First" }, { string: "Second" }],
      }]));
      const { id, body } = await docs.createDoc(pages[0]!, owner);
      const [first, second] = JSON.parse(body).root.children.map((block: { blockId: string }) => block.blockId);
      const merged = body.replace("First", "First edit").replace("Second", "Second edit");
      await docs.saveDoc(id, { body: merged, editedBlocks: [first] }, owner);
      await docs.saveDoc(id, { body: merged, editedBlocks: [second] }, peer);
      await docs.saveDoc(id, { body: merged, editedBlocks: [second] }, peer);
      expect((await docs.activity(id, first, peer)).versions.map(v => v.authorId)).toEqual([owner, owner]);
      expect((await docs.activity(id, second, owner)).versions.map(v => v.authorId)).toEqual([peer, owner]);
      await docs.react(id, first, owner, "👍", true);
      await docs.react(id, first, owner, "👍", true);
      expect((await docs.activity(id, first, peer)).reactions).toMatchObject([{ mine: false, emoji: "👍" }]);
      await docs.setDesk(owner, "keys", { kind: "keys", bindings: { desk: "Ctrl+Shift+J" } });
      expect(await docs.desk(peer)).toEqual([]);
      expect(await docs.desk(owner)).toHaveLength(1);
      await docs.setDesk(owner, "keys", null);
      expect(await docs.desk(owner)).toEqual([]);
      await client.db.insert(megaDocCollaborators).values({
        id: randomUUID(), docId: id, userId: viewer, role: megaDocCollaboratorRoles.VIEWER,
      });
      await expect(docs.react(id, first, viewer, "🎉", true)).rejects.toBeInstanceOf(MegaForbiddenError);
      await expect(docs.board(id, first, viewer, { scene: [], revision: 0 })).rejects.toBeInstanceOf(MegaForbiddenError);
      await expect(docs.board(id, first, viewer)).resolves.toMatchObject({ revision: 0 });
      await expect(docs.board(id, "Missing00001", owner)).rejects.toBeInstanceOf(MegaNotFoundError);
    } finally {
      await client.close();
    }
  });

  it("resolves concurrent trimmed names once and preserves distinct case and access", async ()=>{
    const client=createDatabaseClient({connectionString});
    try {
      const acl=createAclService(client.db);
      const links=createLinksRepo(client.db);
      const docs=createDocsService(client.db,acl,createBlocksRepo(client.db),links);
      const open=(name:string,actor=USERS.tianjing.id as string)=>resolveOrCreateDoc(client.db,links,acl,docs.createEmptyDoc,name,actor);
      const [first,second]=await Promise.all([open("  Name parity  "),open("Name parity")]);
      expect(first.targetId).toBe(second.targetId);
      expect(Number(first.created)+Number(second.created)).toBe(1);
      expect((await open("name parity")).targetId).not.toBe(first.targetId);
      await client.db.insert(megaDocCollaborators).values({id:randomUUID(),docId:first.targetId,userId:USERS.rafael.id,role:"denied"});
      await expect(open("Name parity",USERS.rafael.id)).rejects.toBeInstanceOf(MegaConflictError);
    }finally{await client.close();}
  });

  it("remaps page and block references during a document import and rolls back a title conflict",async()=>{
    const client=createDatabaseClient({connectionString});
    try{
      const actor=USERS.tianjing.id;
      const docs=createDocsService(client.db,createAclService(client.db),createBlocksRepo(client.db),createLinksRepo(client.db));
      const pages=importPages(JSON.stringify([
        {title:"Import A",uid:"aaaa",children:[{uid:"source",string:"[[Import B]] and ((target))"}]},
        {title:"Import B",uid:"bbbb",children:[{uid:"target",string:"target text",open:false,children:[{string:"child"}]}]},
      ]));
      await expect(docs.importDrafts(pages,null)).rejects.toBeInstanceOf(MegaUnauthorizedError);
      const {ids}=await docs.importDrafts(pages,actor);
      const [first,second]=await Promise.all(ids.map(id=>docs.getDoc(id,actor)));
      expect(first).not.toHaveProperty("status");
      const row=JSON.parse(second!.body).root.children[0];
      expect(row.collapsed).toBe(true);
      expect(row.blockId).toMatch(/^[A-Za-z0-9_-]{12}$/);
      expect(pages[1]!.body).not.toContain(row.blockId);
      const parts=JSON.parse(first!.body).root.children[0].children;
      expect(parts[0].ref.targetId).toBe(ids[1]);
      expect(parts[2].blockRef).toMatchObject({targetDocId:ids[1],targetBlockId:row.blockId});
      expect(JSON.parse(exportPages([first!])).pages[0]).toEqual({title:first!.title,id:first!.id,body:first!.body});
      await expect(docs.importDrafts([{...pages[0]!,title:"Rollback only"},pages[1]!],actor)).rejects.toBeInstanceOf(MegaTitleConflictError);
      const rollback=await client.db.select({id:megaDocs.id}).from(megaDocs).where(eq(megaDocs.title,"Rollback only"));
      expect(rollback).toHaveLength(0);
    }finally{await client.close();}
  });

  it("isolates incoming mentions, stale previews, and reindexing from body history",async()=>{
    const client=createDatabaseClient({connectionString});
    try {
      const actor=USERS.tianjing.id;
      const acl=createAclService(client.db);
      const docs=createDocsService(client.db,acl,createBlocksRepo(client.db),createLinksRepo(client.db));
      const target=await docs.createDoc({title:"Parity.+",body:EMPTY_BODY},actor);
      const body=JSON.stringify({root:{type:"root",version:1,children:[
        {type:"mega-block",blockId:"parity000001",variant:"text",version:1,children:[
          {type:"mega-ref",version:1,ref:{kind:"doc",targetId:target.id,targetTitle:target.title}},
          {type:"text",text:" Parity.+ / Parity.+ "},
          {type:"text",format:16,text:"Parity.+"},
          {type:"text",text:" [[Parity.+]] {{query: [[Parity.+]]}} ((Parity.+)) `Parity.+`"},
        ]},
        {type:"mega-code-block",version:1,blockId:"parity000002",children:[{type:"text",text:"Parity.+"}]}
      ]}});
      const source=await docs.createDoc({title:"Parity source",body},actor);
      await client.db.insert(megaDocCollaborators).values({id:randomUUID(),docId:source.id,userId:USERS.rafael.id,role:"denied"});
      const incoming=async(user:string)=>(await docs.listIncomingMentions(target.id,user)).sources;
      expect(await incoming(USERS.rafael.id)).toEqual([]);
      const [row]=await incoming(actor);
      expect(row!.items).toHaveLength(2);
      expect((await listDocUnlinked(client.db,acl,source.body,source.id,actor)).items).toContainEqual({kind:"doc",targetId:target.id,targetTitle:target.title});
      const batch={id:source.id,title:target.title,revision:row!.revision,keys:[row!.items[0]!.key]};
      await expect(docs.linkMentions(target.id,batch,USERS.rafael.id)).rejects.toThrow();
      await expect(docs.linkMentions(target.id,{...batch,keys:["wrong"]},actor)).rejects.toBeInstanceOf(MegaConflictError);
      const first=await docs.linkMentions(target.id,batch,actor);
      expect(first.converted).toBe(1);
      await expect(docs.linkMentions(target.id,batch,actor)).rejects.toBeInstanceOf(MegaConflictError);
      const [remaining]=await incoming(actor);
      expect(remaining!.items).toHaveLength(1);
      const second=await docs.linkMentions(target.id,{...batch,revision:remaining!.revision,keys:remaining!.items.map(i=>i.key)},actor);
      expect(await incoming(actor)).toEqual([]);
      const before=await docs.getDoc(source.id,actor);
      expect(before.botWriteEpoch).toBe(source.botWriteEpoch!+2);
      await docs.rebuildIndexes(source.id,actor);
      await docs.rebuildIndexes(source.id,actor);
      expect(await docs.getDoc(source.id,actor)).toEqual(before);
      const links=await createLinksRepo(client.db).listByTarget("doc",target.id);
      expect(links.filter(l=>l.sourceId===source.id)).toHaveLength(3);
      await expect(docs.undoMentions(first.undo,actor)).rejects.toBeInstanceOf(MegaConflictError);
      await expect(docs.undoMentions(second.undo,USERS.rafael.id)).rejects.toThrow();
      await docs.undoMentions(second.undo,actor);
      expect((await incoming(actor))[0]!.items).toEqual(remaining!.items);
      await expect(docs.undoMentions(second.undo,actor)).rejects.toBeInstanceOf(MegaConflictError);
    }finally{await client.close();}
  });

  it("persists Roam macro and image source through document creation, save and reload", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const docs = createDocsService(client.db, createAclService(client.db), createBlocksRepo(client.db), createLinksRepo(client.db));
      const macroBlock = (blockId: string, children: unknown[]) => ({
        type: 'mega-block', version: 1, blockId, variant: 'text', collapsed: false,
        direction: null, format: '', indent: 0, children,
      });
      const source = JSON.stringify({ root: { type: 'root', version: 1, children: [
        macroBlock('abcdefghijkl', [{ type: 'mega-roam-macro', version: 1, text: '{{[[TODO]]}}' }]),
        macroBlock('mnopqrstuvwx', [
          { type: 'mega-roam-macro', version: 1, text: '{{[[table]]}}' },
          macroBlock('ABCDEFGHIJKL', [{ type: 'paragraph', version: 1, children: [{ type: 'text', version: 1, text: 'cell' }] }, macroBlock('ABCDEFGHIJ03', [])]),
          macroBlock('ABCDEFGHIJ01', [{ type: 'mega-image', version: 1, text: '![图标](http://127.0.0.1:3000/favicon.ico)' }]),
        ]),
        macroBlock('ABCDEFGHIJ02', [{ type: 'mega-embed', version: 1, text: '{{[[embed]]: [[协作保存验证]]}}', targetDocId: 'doc_target', label: '协作保存验证' }]),
      ] } });
      const created = await docs.createDoc({ title: 'Roam source persistence', body: source }, USERS.tianjing.id);
      const done = source.replace('{{[[TODO]]}}', '{{[[DONE]]}}');
      await docs.saveDoc(created.id, { body: done, summary: 'Completed task' }, USERS.tianjing.id);
      const fetched = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(JSON.parse(fetched.body)).toEqual(JSON.parse(done));
      expect(JSON.parse(fetched.versions[0]!.body!)).toEqual(JSON.parse(done));
      const indexed = await listBlocksForDoc(createBlocksRepo(client.db), created.id);
      expect(indexed.find(item => item.blockId === 'abcdefghijkl')?.variant).toBe('todo');
    } finally {
      await client.close();
    }
  });

  it("rejects createDoc for an unauthenticated actor", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      await expect(docs.createDoc({ title: "Anon doc", body: EMPTY_BODY }, null)).rejects.toBeInstanceOf(
        MegaUnauthorizedError,
      );
    } finally {
      await client.close();
    }
  });

  it("enforces live-title uniqueness on create and rename (MegaTitleConflictError)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));

      await docs.createDoc({ title: "Unique title A", body: EMPTY_BODY }, USERS.tianjing.id);
      await expect(
        docs.createDoc({ title: "Unique title A", body: EMPTY_BODY }, USERS.rafael.id),
      ).rejects.toBeInstanceOf(MegaTitleConflictError);

      const other = await docs.createDoc({ title: "Unique title B", body: EMPTY_BODY }, USERS.tianjing.id);
      await expect(docs.renameDoc(other.id, "Unique title A", USERS.tianjing.id)).rejects.toBeInstanceOf(
        MegaTitleConflictError,
      );

      const renamed = await docs.renameDoc(other.id, "Unique title B renamed", USERS.tianjing.id);
      expect(renamed.title).toBe("Unique title B renamed");
    } finally {
      await client.close();
    }
  });

  it("races saveDoc({title}) vs saveDoc({body}) and never lets one silently revert the other's write (P0 lost-update fix)", async () => {
    const client = createDatabaseClient({ connectionString, max: 10 });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "Race original title", body: EMPTY_BODY }, USERS.tianjing.id);

      const newTitle = "Race new title";
      const newBody = JSON.stringify({
        root: {
          children: [
            {
              type: "mega-block",
              blockId: "blk_race____",
              variant: "text",
              children: [{ type: "text", text: "race body", detail: 0, format: 0, mode: "normal", style: "", version: 1 }],
            },
          ],
        },
      });

      await Promise.all([
        docs.saveDoc(created.id, { title: newTitle }, USERS.tianjing.id),
        docs.saveDoc(created.id, { body: newBody }, USERS.tianjing.id),
      ]);

      const finalDoc = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(finalDoc.title).toBe(newTitle);
      // `jsonb` round-trips may reorder object keys, so compare parsed shape.
      expect(JSON.parse(finalDoc.body)).toEqual(JSON.parse(newBody));
    } finally {
      await client.close();
    }
  });

  it("saveDoc without summary autosaves body only; with summary snapshots a new version", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "Save doc", body: EMPTY_BODY }, USERS.tianjing.id);

      const autosaved = await docs.saveDoc(
        created.id,
        { body: JSON.stringify({ root: { children: [{ type: "text", text: "draft" }] } }) },
        USERS.tianjing.id,
      );
      expect(autosaved.versions).toHaveLength(1);

      const versioned = await docs.saveDoc(
        created.id,
        {
          body: JSON.stringify({ root: { children: [{ type: "text", text: "final" }] } }),
          summary: "First real edit",
        },
        USERS.tianjing.id,
      );
      expect(versioned.versions).toHaveLength(2);
      expect(versioned.versions[0]).toMatchObject({ version: 2, summary: "First real edit" });
    } finally {
      await client.close();
    }
  });

  it("serializes concurrent versioned saves on the same doc into unique, gapless versions (concurrent save conflict semantics)", async () => {
    const client = createDatabaseClient({ connectionString, max: 10 });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "Conflict doc", body: EMPTY_BODY }, USERS.tianjing.id);

      // `saveDoc`'s transaction unconditionally row-locks `megaDocs` for
      // `id` before computing the next version, so N concurrent racers on
      // the same doc are serialized by Postgres rather than corrupting data:
      // every racer must land a distinct, contiguous version number and none
      // may be silently dropped or overwritten.
      const RACERS = 10;
      await Promise.all(
        Array.from({ length: RACERS }, (_, index) =>
          docs.saveDoc(created.id, { body: EMPTY_BODY, summary: `Race ${index}` }, USERS.tianjing.id),
        ),
      );

      // Each racer's own `saveDoc` return value reflects a post-commit
      // re-read (which can race with a *later* committer's write), so assert
      // against the final persisted state instead of individual return values.
      const finalDoc = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(finalDoc.versions).toHaveLength(1 + RACERS);
      const versionNumbers = finalDoc.versions.map((version) => version.version);
      expect(new Set(versionNumbers).size).toBe(versionNumbers.length);
      expect([...versionNumbers].sort((a, b) => a - b)).toEqual(
        Array.from({ length: 1 + RACERS }, (_, index) => index + 1),
      );
    } finally {
      await client.close();
    }
  });

  it("maps a duplicate (docId, version) row to the unique index saveDoc's MegaConflictError catch relies on", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "Unique version doc", body: EMPTY_BODY }, USERS.tianjing.id);

      const { megaDocVersions } = await import("@megaui/database");
      await expect(
        client.db.insert(megaDocVersions).values({
          id: "dup_version_row",
          docId: created.id,
          version: 1, // already taken by the v1 create snapshot
          authorId: USERS.tianjing.id,
          summary: "Duplicate",
          snapshotRef: EMPTY_BODY,
          createdAt: new Date(),
        }),
      ).rejects.toMatchObject({ cause: { code: "23505" } });
    } finally {
      await client.close();
    }
  });

  it("toggleDocStar survives a concurrent race for the same (docId, userId) without leaking a raw PG unique violation", async () => {
    const client = createDatabaseClient({ connectionString, max: 10 });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "Star race doc", body: EMPTY_BODY }, USERS.tianjing.id);

      const RACERS = 8;
      const results = await Promise.all(
        Array.from({ length: RACERS }, () => docs.toggleDocStar(created.id, USERS.tianjing.id)),
      );
      expect(results.every((doc) => typeof doc.starred === "boolean")).toBe(true);

      // Regardless of interleaving, exactly one star row exists for this (docId, userId).
      const { megaDocStars } = await import("@megaui/database");
      const { eq, and } = await import("drizzle-orm");
      const starRows = await client.db
        .select({ id: megaDocStars.id })
        .from(megaDocStars)
        .where(and(eq(megaDocStars.docId, created.id), eq(megaDocStars.userId, USERS.tianjing.id)));
      expect(starRows.length).toBeLessThanOrEqual(1);
    } finally {
      await client.close();
    }
  });

  it("toggleDocStar flips a per-viewer star without affecting other viewers", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "Star doc", body: EMPTY_BODY }, USERS.tianjing.id);

      expect((await docs.getDoc(created.id, USERS.tianjing.id)).starred).toBe(false);
      const starred = await docs.toggleDocStar(created.id, USERS.tianjing.id);
      expect(starred.starred).toBe(true);

      const unstarred = await docs.toggleDocStar(created.id, USERS.tianjing.id);
      expect(unstarred.starred).toBe(false);
    } finally {
      await client.close();
    }
  });

  it("keeps autosaves live and creates independent snapshots only on explicit saves", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const actor = USERS.tianjing.id;
      const created = await docs.createDoc({ title: "Version history", body: EMPTY_BODY }, actor);
      expect(created).not.toHaveProperty("status");
      expect(created.versions).toHaveLength(1);
      const saved = await docs.saveDoc(created.id, { body: created.body, summary: "Saved version" }, actor);
      expect(saved).not.toHaveProperty("status");
      expect(saved.versions).toHaveLength(2);
      expect(saved.versions[0]).toMatchObject({ version: 2, summary: "Saved version", body: created.body });
      const edited = await docs.saveDoc(created.id, { title: "Version history edited", body: created.body }, actor);
      expect(edited.versions).toEqual(saved.versions);
      await Promise.all([1, 2].map(i => docs.saveDoc(created.id, { summary: "Snapshot " + i }, actor)));
      const latest = await docs.getDoc(created.id, actor);
      expect(latest).not.toHaveProperty("status");
      expect(latest.versions.map(v => v.version)).toEqual([4, 3, 2, 1]);
      expect(latest.versions.slice(2)).toEqual(saved.versions);
    } finally {
      await client.close();
    }
  });

  it("denies version writes to anonymous and viewer actors without changing versions", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const docs = createDocsService(client.db, createAclService(client.db), createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "Version permissions", body: EMPTY_BODY }, USERS.tianjing.id);
      await client.db.insert(megaDocCollaborators).values({ id: randomUUID(), docId: created.id, userId: USERS.rafael.id, role: megaDocCollaboratorRoles.VIEWER });
      for (const input of [{ summary: "Saved version" }, { body: created.body, summary: "Saved version" }]) {
        await expect(docs.saveDoc(created.id, input, null)).rejects.toBeInstanceOf(MegaUnauthorizedError);
        await expect(docs.saveDoc(created.id, input, USERS.rafael.id)).rejects.toBeInstanceOf(MegaForbiddenError);
      }
      const unchanged = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(unchanged.canEdit).toBe(true);
      expect(unchanged.versions).toEqual(created.versions);
      expect(await docs.getDoc(created.id, USERS.rafael.id)).toMatchObject({ canEdit: false });
      await expect(docs.saveDoc("missing-version-doc", { summary: "Saved version" }, USERS.tianjing.id)).rejects.toBeInstanceOf(MegaNotFoundError);
    } finally {
      await client.close();
    }
  });

  it("registerDocView increments the view counter for workspace readers", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "View doc", body: EMPTY_BODY }, USERS.tianjing.id);
      expect(created.viewCount).toBe(0);

      const viewed = await docs.registerDocView(created.id, USERS.tianjing.id);
      expect(viewed.viewCount).toBe(1);

      await expect(docs.registerDocView(created.id, USERS.rafael.id)).resolves.toMatchObject({ viewCount: 2 });
    } finally {
      await client.close();
    }
  });

  it("deleteDoc soft-deletes and removes its block/link index; write/manage require the right role", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const created = await docs.createDoc(
        {
          title: "Delete doc",
          body: JSON.stringify({
            root: { children: [{ type: "mega-block", blockId: "blk_del_____", variant: "text", children: [{ type: "text", text: "x" }] }] },
          }),
        },
        USERS.tianjing.id,
      );
      expect(await listBlocksForDoc(blocksRepo, created.id)).toHaveLength(1);

      await client.db.insert(megaDocCollaborators).values({
        id: `collab_${created.id}_${USERS.eleanor.id}`,
        docId: created.id,
        userId: USERS.eleanor.id,
        role: megaDocCollaboratorRoles.EDITOR,
      });

      // Editor collaborators can write but not manage (delete).
      await expect(docs.saveDoc(created.id, { excerpt: "edited" }, USERS.eleanor.id)).resolves.toMatchObject({
        excerpt: "edited",
      });
      await expect(docs.deleteDoc(created.id, USERS.eleanor.id)).rejects.toBeInstanceOf(MegaForbiddenError);

      await docs.deleteDoc(created.id, USERS.tianjing.id);
      await expect(docs.getDoc(created.id, USERS.tianjing.id)).rejects.toBeInstanceOf(MegaNotFoundError);
      expect(await listBlocksForDoc(blocksRepo, created.id)).toEqual([]);
      await expect(docs.deleteDoc(created.id, USERS.tianjing.id)).rejects.toBeInstanceOf(MegaNotFoundError);
    } finally {
      await client.close();
    }
  });

  it("deleteDoc unlinks incoming wikilinks, block refs, and embeds in referring docs while keeping text", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const target = await docs.createDoc(
        {
          title: "Referenced Spec",
          body: JSON.stringify({
            root: {
              type: "root",
              children: [
                {
                  type: "mega-block",
                  blockId: "blk_tgt12345",
                  variant: "text",
                  children: [{ type: "text", text: "Key decision from target", detail: 0, format: 0, mode: "normal", style: "", version: 1 }],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      const referrer = await docs.createDoc(
        {
          title: "Overview Doc",
          body: JSON.stringify({
            root: {
              type: "root",
              children: [
                {
                  type: "mega-block",
                  blockId: "blk_ref_a123",
                  variant: "text",
                  children: [
                    { type: "text", text: "See ", detail: 0, format: 0, mode: "normal", style: "", version: 1 },
                    { type: "mega-ref", version: 1, ref: { kind: "doc", targetId: target.id, targetTitle: target.title } },
                    { type: "text", text: " and ", detail: 0, format: 0, mode: "normal", style: "", version: 1 },
                    {
                      type: "mega-block-ref",
                      version: 1,
                      blockRef: { targetDocId: target.id, targetBlockId: "blk_tgt12345", label: "Key decision from target", status: "ok" },
                    },
                  ],
                },
                {
                  type: "mega-block",
                  blockId: "blk_ref_b123",
                  variant: "text",
                  children: [
                    {
                      type: "mega-embed",
                      version: 1,
                      text: `{{[[embed]]: [[${target.title}]]}}`,
                      targetDocId: target.id,
                      label: target.title,
                    },
                  ],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      expect(await linksRepo.listBySource("doc", referrer.id)).toHaveLength(2);
      expect(target.canDelete).toBe(true);

      const result = await docs.deleteDoc(target.id, USERS.tianjing.id);
      expect(result.deletedId).toBe(target.id);
      expect(result.unlinkedReferenceCount).toBe(3);
      expect(result.unlinkedDocs).toEqual([
        { docId: referrer.id, unlinkedCount: 3, botWriteEpoch: 2 },
      ]);

      const updatedReferrer = await docs.getDoc(referrer.id, USERS.tianjing.id);
      expect(updatedReferrer.botWriteEpoch).toBe(2);
      expect(updatedReferrer.bodyRevision).toBe(2);
      const parsed = JSON.parse(updatedReferrer.body);
      expect(parsed.root.children[0].children).toEqual([
        {
          type: "text",
          text: "See Referenced Spec and Key decision from target",
          detail: 0,
          format: 0,
          mode: "normal",
          style: "",
          version: 1,
        },
      ]);
      expect(parsed.root.children[1].children).toEqual([
        {
          type: "text",
          text: "Referenced Spec",
          detail: 0,
          format: 0,
          mode: "normal",
          style: "",
          version: 1,
        },
      ]);
      expect(await linksRepo.listBySource("doc", referrer.id)).toEqual([]);
      expect(await linksRepo.listByTarget("doc", target.id)).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it("listDocs exposes docs to every signed-in workspace user", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "List-scoped doc", body: EMPTY_BODY }, USERS.tianjing.id);

      const ownerList = await docs.listDocs(USERS.tianjing.id);
      expect(ownerList.some((doc) => doc.id === created.id)).toBe(true);

      const strangerList = await docs.listDocs(USERS.rafael.id);
      expect(strangerList.some((doc) => doc.id === created.id)).toBe(true);
      expect(strangerList.some((doc) => doc.id === SAMPLE_DOC.id)).toBe(true);

      const anonymousList = await docs.listDocs(null);
      expect(anonymousList).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it("rebuilds the block and link index after create/save (backlinks/blocks integration)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const blocksRepo = createBlocksRepo(client.db);
      const linksRepo = createLinksRepo(client.db);
      const docs = createDocsService(client.db, acl, blocksRepo, linksRepo);

      const created = await docs.createDoc(
        {
          title: "Rebuild doc",
          body: JSON.stringify({
            root: {
              children: [
                {
                  type: "mega-block",
                  blockId: "blk_rebuild_",
                  variant: "text",
                  children: [
                    { type: "text", text: "See " },
                    { type: "mega-ref", ref: { kind: "doc", targetTitle: SAMPLE_DOC.title, targetId: SAMPLE_DOC.id } },
                  ],
                },
              ],
            },
          }),
        },
        USERS.tianjing.id,
      );

      expect(await listBlocksForDoc(blocksRepo, created.id)).toHaveLength(1);
      expect(await linksRepo.listBySource("doc", created.id)).toHaveLength(1);

      // Saving an empty root upgrades to one empty mega-block (CE-30) and
      // fully replaces prior refs; the block index keeps that single host block.
      await docs.saveDoc(created.id, { body: EMPTY_BODY }, USERS.tianjing.id);
      const clearedBlocks = await listBlocksForDoc(blocksRepo, created.id);
      expect(clearedBlocks).toHaveLength(1);
      expect(clearedBlocks[0]?.textSummary).toBeNull();
      expect(await linksRepo.listBySource("doc", created.id)).toEqual([]);
    } finally {
      await client.close();
    }
  });

  it("rejects createDoc with duplicate blockIds as MegaBadRequestError, never a raw Drizzle/PG error", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));

      const duplicateBlockIdBody = JSON.stringify({
        root: {
          children: [
            { type: "mega-block", blockId: "3c72c69af7c6", variant: "text", children: [] },
            { type: "mega-block", blockId: "3c72c69af7c6", variant: "text", children: [] },
          ],
        },
      });

      await expect(
        docs.createDoc({ title: "Duplicate blockId doc", body: duplicateBlockIdBody }, USERS.tianjing.id),
      ).rejects.toBeInstanceOf(MegaBadRequestError);
    } finally {
      await client.close();
    }
  });

  it("rejects illegal block payloads and oversized content on create/save (GC-11)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));

      await expect(
        docs.createDoc({ title: "Illegal doc", body: "{not json" }, USERS.tianjing.id),
      ).rejects.toBeInstanceOf(MegaBadRequestError);

      await expect(
        docs.createDoc(
          {
            title: "Illegal block doc",
            body: JSON.stringify({ root: { children: [{ type: "mega-block", blockId: "", variant: "text", children: [] }] } }),
          },
          USERS.tianjing.id,
        ),
      ).rejects.toBeInstanceOf(MegaBadRequestError);

      const oversized = JSON.stringify({
        root: { children: [{ type: "mega-block", blockId: "blk_big_____", variant: "text", huge: "x".repeat(600_000), children: [] }] },
      });
      await expect(docs.createDoc({ title: "Oversized doc", body: oversized }, USERS.tianjing.id)).rejects.toBeInstanceOf(
        MegaBadRequestError,
      );

      const created = await docs.createDoc({ title: "Legit doc for save guard", body: EMPTY_BODY }, USERS.tianjing.id);
      await expect(
        docs.saveDoc(created.id, { body: "not json at all" }, USERS.tianjing.id),
      ).rejects.toBeInstanceOf(MegaBadRequestError);
      await expect(docs.saveDoc(created.id, { title: "   " }, USERS.tianjing.id)).rejects.toBeInstanceOf(
        MegaBadRequestError,
      );
      await expect(docs.saveDoc(created.id, { body: EMPTY_BODY, summary: "  " }, USERS.tianjing.id)).rejects.toBeInstanceOf(
        MegaBadRequestError,
      );
    } finally {
      await client.close();
    }
  });

  it("ACL gives signed-in workspace users read/write but keeps manage with owners", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "ACL doc", body: EMPTY_BODY }, USERS.tianjing.id);

      await expect(docs.getDoc(created.id, null)).rejects.toBeInstanceOf(MegaUnauthorizedError);
      await expect(docs.getDoc(created.id, USERS.rafael.id)).resolves.toMatchObject({ id: created.id });
      await expect(docs.saveDoc(created.id, { excerpt: "workspace write" }, USERS.rafael.id)).resolves.toMatchObject({ excerpt: "workspace write" });
      await expect(docs.deleteDoc(created.id, USERS.rafael.id)).rejects.toBeInstanceOf(MegaForbiddenError);
    } finally {
      await client.close();
    }
  });

  function fixture(name: string): string {
    return readFileSync(new URL(`../../../../content/src/nodes/__fixtures__/${name}`, import.meta.url), "utf8");
  }

  function service(client: ReturnType<typeof createDatabaseClient>) {
    return createDocsService(client.db, createAclService(client.db), createBlocksRepo(client.db), createLinksRepo(client.db));
  }

  async function savedFormatPair(title: string) {
    const client = createDatabaseClient({ connectionString });
    const docs = service(client);
    const bodyA = fixture("inline-format-doc.json");
    const bodyB = JSON.parse(bodyA) as { root: { children: Array<{ children: Array<{ text: string; format: number }> }> } };
    const first = bodyB.root.children[0]?.children[0];
    if (!first) throw new Error("fixture text");
    first.text = "粗体改";
    first.format = 3;
    const serializedB = JSON.stringify(bodyB);
    const created = await docs.createDoc({ title, body: bodyA }, USERS.tianjing.id);
    const savedA = await docs.saveDoc(created.id, { body: bodyA, summary: "Format A" }, USERS.tianjing.id);
    const savedB = await docs.saveDoc(created.id, { body: serializedB, summary: "Format B" }, USERS.tianjing.id);
    const loaded = await docs.getDoc(created.id, USERS.tianjing.id);
    return { client, bodyA, serializedB, loaded, versionA: savedA.versions[0]?.version, versionB: savedB.versions[0]?.version };
  }

  it("RN-33-01 keeps the first formatted snapshot", async () => {
    const saved = await savedFormatPair(`Inline format A ${randomUUID()}`);
    try {
      const snapA = saved.loaded.versions.find((version) => version.version === saved.versionA);
      expect(JSON.parse(snapA?.body ?? "")).toEqual(JSON.parse(saved.bodyA));
    } finally {
      await saved.client.close();
    }
  });

  it("RN-33-02 keeps the second formatted snapshot", async () => {
    const saved = await savedFormatPair(`Inline format B ${randomUUID()}`);
    try {
      const snapB = saved.loaded.versions.find((version) => version.version === saved.versionB);
      expect(JSON.parse(snapB?.body ?? "")).toEqual(JSON.parse(saved.serializedB));
    } finally {
      await saved.client.close();
    }
  });

  it("RN-33-03 keeps the current body equal to the second snapshot", async () => {
    const saved = await savedFormatPair(`Inline format current ${randomUUID()}`);
    try {
      expect(JSON.parse(saved.loaded.body)).toEqual(JSON.parse(saved.serializedB));
    } finally {
      await saved.client.close();
    }
  });

  async function versionedFormats(title: string) {
    const client = createDatabaseClient({ connectionString });
    const docs = service(client);
    const bodyB = JSON.parse(fixture("inline-format-doc.json")) as { root: { children: Array<{ children: Array<{ text: string; format: number }> }> } };
    const marked = bodyB.root.children[0]?.children[0];
    if (!marked) throw new Error("fixture text");
    marked.text = "代码高亮";
    marked.format = 144;
    const serializedB = JSON.stringify(bodyB);
    const bodyC = JSON.parse(serializedB) as typeof bodyB;
    const changed = bodyC.root.children[1]?.children[0];
    if (!changed) throw new Error("fixture text");
    changed.text = "后来的";
    changed.format = 2;
    const serializedC = JSON.stringify(bodyC);
    const created = await docs.createDoc({ title, body: serializedB }, USERS.tianjing.id);
    await docs.saveDoc(created.id, { body: serializedB }, USERS.tianjing.id);
    const versioned = await docs.saveDoc(created.id, { summary: "Saved version" }, USERS.tianjing.id);
    const savedVersion = versioned.versions.find((version) => version.summary === "Saved version")?.version;
    await docs.saveDoc(created.id, { body: serializedC }, USERS.tianjing.id);
    const loaded = await docs.getDoc(created.id, USERS.tianjing.id);
    return { client, serializedB, serializedC, loaded, savedVersion };
  }

  it("RN-33-04 keeps the version snapshot equal to the autosaved formatted body", async () => {
    const saved = await versionedFormats(`Inline snapshot ${randomUUID()}`);
    try {
      const snapshot = saved.loaded.versions.find((version) => version.version === saved.savedVersion);
      expect(snapshot?.summary).toBe("Saved version");
      expect(JSON.parse(snapshot?.body ?? "")).toEqual(JSON.parse(saved.serializedB));
    } finally {
      await saved.client.close();
    }
  });

  it("RN-33-05 keeps a later autosave as the current body", async () => {
    const saved = await versionedFormats(`Inline current ${randomUUID()}`);
    try {
      expect(JSON.parse(saved.loaded.body)).toEqual(JSON.parse(saved.serializedC));
    } finally {
      await saved.client.close();
    }
  });

  it("RN-34-11 saves the divider fixture after a plain block document", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const docs = service(client);
      const plain = JSON.stringify({
        root: {
          children: [{
            type: "mega-block",
            version: 1,
            blockId: "plainblock01",
            variant: "text",
            collapsed: false,
            children: [{ detail: 0, format: 0, mode: "normal", style: "", text: "普通", type: "text", version: 1 }],
            direction: null,
            format: "",
            indent: 0,
          }],
          direction: null,
          format: "",
          indent: 0,
          type: "root",
          version: 1,
        },
      });
      const created = await docs.createDoc({ title: `Divider save ${randomUUID()}`, body: plain }, USERS.tianjing.id);
      const divider = fixture("divider-doc.json");
      expect(JSON.parse(created.body)).not.toEqual(JSON.parse(divider));
      expect(() => validateDocBodyJson(divider)).not.toThrow();
      await docs.saveDoc(created.id, { body: divider }, USERS.tianjing.id);
      const loaded = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(JSON.parse(loaded.body)).toEqual(JSON.parse(divider));
    } finally {
      await client.close();
    }
  });

  it("RN-33-06 saves the normalized paragraph fixture without collapsing formats", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const docs = service(client);
      const body = fixture("inline-format-root-paragraphs-doc.json");
      const created = await docs.createDoc({ title: "Inline format paragraphs", body }, USERS.tianjing.id);
      const loaded = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(JSON.parse(loaded.body)).toEqual(JSON.parse(body));
    } finally {
      await client.close();
    }
  });

  it("RN-04-04 validates and saves the code block fixture over a plain block document", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const docs = service(client);
      const plain = JSON.stringify({
        root: {
          children: [{
            type: "mega-block",
            version: 1,
            blockId: "plaincode001",
            variant: "text",
            collapsed: false,
            children: [{ detail: 0, format: 0, mode: "normal", style: "", text: "普通", type: "text", version: 1 }],
            direction: null,
            format: "",
            indent: 0,
          }],
          direction: null,
          format: "",
          indent: 0,
          type: "root",
          version: 1,
        },
      });
      const created = await docs.createDoc({ title: `Code block save ${randomUUID()}`, body: plain }, USERS.tianjing.id);
      const codeDoc = fixture("code-block-doc.json");
      expect(JSON.parse(created.body)).not.toEqual(JSON.parse(codeDoc));
      expect(() => validateDocBodyJson(codeDoc)).not.toThrow();
      await docs.saveDoc(created.id, { body: codeDoc }, USERS.tianjing.id);
      const loaded = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(JSON.parse(loaded.body)).toEqual(JSON.parse(codeDoc));
    } finally {
      await client.close();
    }
  });

  it("RN-42-10: saveDoc with body writes source_block_id for document links", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const created = await docs.createDoc({ title: "RN-42-10 doc", body: EMPTY_BODY }, USERS.tianjing.id);
      const bodyWithRef = JSON.stringify({
        root: {
          type: "root",
          version: 1,
          children: [
            {
              type: "mega-block",
              blockId: "rn42blk00010",
              variant: "text",
              version: 1,
              children: [
                { type: "text", text: "See ", version: 1 },
                {
                  type: "mega-ref",
                  ref: { kind: "doc", targetId: SAMPLE_DOC.id, targetTitle: SAMPLE_DOC.title },
                  version: 1,
                },
              ],
            },
          ],
        },
      });
      await docs.saveDoc(created.id, { body: bodyWithRef }, USERS.tianjing.id);
      const rows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.sourceBlockId).toBe("rn42blk00010");
    } finally {
      await client.close();
    }
  });

  it("RN-42-11: re-saving the same body backfills a NULL source_block_id", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const bodyWithRef = JSON.stringify({
        root: {
          type: "root",
          version: 1,
          children: [
            {
              type: "mega-block",
              blockId: "rn42blk00011",
              variant: "text",
              version: 1,
              children: [
                { type: "text", text: "Backfill ", version: 1 },
                {
                  type: "mega-ref",
                  ref: { kind: "doc", targetId: SAMPLE_DOC.id, targetTitle: SAMPLE_DOC.title },
                  version: 1,
                },
              ],
            },
          ],
        },
      });
      const created = await docs.createDoc({ title: "RN-42-11 doc", body: bodyWithRef }, USERS.tianjing.id);
      await client.db
        .update(megaContentLinks)
        .set({ sourceBlockId: null })
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));

      await docs.saveDoc(created.id, { body: bodyWithRef }, USERS.tianjing.id);
      const rows = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));
      expect(rows).toHaveLength(1);
      expect(rows[0]!.sourceBlockId).toBe("rn42blk00011");
    } finally {
      await client.close();
    }
  });

  it("RN-42-12: title-only saveDoc on current-format body leaves existing link rows completely unchanged", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const bodyWithRef = JSON.stringify({
        root: {
          type: "root",
          version: 1,
          children: [
            {
              type: "mega-block",
              blockId: "rn42blk00012",
              variant: "text",
              version: 1,
              children: [
                { type: "text", text: "Keep null ", version: 1 },
                {
                  type: "mega-ref",
                  ref: { kind: "doc", targetId: SAMPLE_DOC.id, targetTitle: SAMPLE_DOC.title },
                  version: 1,
                },
              ],
            },
          ],
        },
      });
      const created = await docs.createDoc({ title: "RN-42-12 doc", body: bodyWithRef }, USERS.tianjing.id);
      await client.db
        .update(megaContentLinks)
        .set({ sourceBlockId: null })
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));

      const before = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));
      expect(before).toHaveLength(1);
      expect(before[0]!.sourceBlockId).toBeNull();

      await docs.saveDoc(created.id, { title: "RN-42-12 doc renamed" }, USERS.tianjing.id);

      const after = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));
      expect(after).toEqual(before);

      const snapshot = await docs.getDoc(created.id, USERS.tianjing.id);
      await docs.backfillSourceBlocks();
      await docs.backfillSourceBlocks();
      const filled = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));
      expect(filled).toHaveLength(1);
      expect(filled[0]!.sourceBlockId).toEqual("rn42blk00012");
      const current = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(current.body).toEqual(snapshot.body);
      expect(current.versions).toEqual(snapshot.versions);
    } finally {
      await client.close();
    }
  });

  it("RN-42-13: reading a valid block-tree doc with legacy body_format_version triggers lazy upgrade and populates source_block_id", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const bodyWithRef = JSON.stringify({
        root: {
          type: "root",
          version: 1,
          children: [
            {
              type: "mega-block",
              blockId: "rn42blk00013",
              variant: "text",
              version: 1,
              children: [
                { type: "text", text: "Lazy upgrade ", version: 1 },
                {
                  type: "mega-ref",
                  ref: { kind: "doc", targetId: SAMPLE_DOC.id, targetTitle: SAMPLE_DOC.title },
                  version: 1,
                },
              ],
            },
          ],
        },
      });
      const created = await docs.createDoc({ title: "RN-42-13 doc", body: bodyWithRef }, USERS.tianjing.id);
      await client.db
        .update(megaContent)
        .set({ bodyFormatVersion: BODY_FORMAT_VERSION_LEGACY })
        .where(and(eq(megaContent.containerType, megaContentContainerTypes.DOC), eq(megaContent.containerId, created.id)));
      await client.db
        .update(megaContentLinks)
        .set({ sourceBlockId: null })
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));

      const beforeRead = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));
      expect(beforeRead).toHaveLength(1);
      expect(beforeRead[0]!.sourceBlockId).toBeNull();

      await docs.getDoc(created.id, USERS.tianjing.id);

      const afterRead = await client.db
        .select()
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC), eq(megaContentLinks.sourceId, created.id)));
      expect(afterRead).toHaveLength(1);
      expect(afterRead[0]!.sourceBlockId).toBe("rn42blk00013");
    } finally {
      await client.close();
    }
  });

  it("BOT-29: enforces dual-column CAS (botWriteEpoch & bodyRevision), epoch>1 missing-epoch guard, dual-human zero-409, and mandatory bot version snapshot", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));

      const bot = await createBot(
        client.db,
        {
          slug: `doc-cas-bot-${randomUUID().slice(0, 8)}`,
          displayName: "Doc CAS Bot",
          allowedScopes: ["docs:write"],
          allowedPathPrefixes: [],
        },
        USERS.tianjing.id,
      );

      const bodyV1 = JSON.stringify({
        root: {
          type: "root",
          version: 1,
          children: [
            { type: "mega-block", blockId: "bot29blk0001", variant: "text", version: 1, children: [{ type: "text", text: "v1", version: 1 }] },
          ],
        },
      });
      const bodyV2 = JSON.stringify({
        root: {
          type: "root",
          version: 1,
          children: [
            { type: "mega-block", blockId: "bot29blk0001", variant: "text", version: 1, children: [{ type: "text", text: "v2", version: 1 }] },
          ],
        },
      });
      const bodyV3 = JSON.stringify({
        root: {
          type: "root",
          version: 1,
          children: [
            { type: "mega-block", blockId: "bot29blk0001", variant: "text", version: 1, children: [{ type: "text", text: "v3", version: 1 }] },
          ],
        },
      });

      const created = await docs.createDoc({ title: "BOT-29 CAS doc", body: bodyV1 }, USERS.tianjing.id);
      expect(created.botWriteEpoch).toBe(1);
      expect(created.bodyRevision).toBe(1);

      // Non-body save leaves both columns unchanged
      const metaOnly = await docs.saveDoc(created.id, { excerpt: "meta only" }, USERS.tianjing.id);
      expect(metaOnly.botWriteEpoch).toBe(1);
      expect(metaOnly.bodyRevision).toBe(1);

      // Expand transition: omitting expectedBotWriteEpoch succeeds ONLY when botWriteEpoch === 1
      const humanExpand = await docs.saveDoc(created.id, { body: bodyV2 }, USERS.tianjing.id);
      expect(humanExpand.botWriteEpoch).toBe(1);
      expect(humanExpand.bodyRevision).toBe(2);

      // Dual-human concurrent saves at same epoch=1 both succeed (zero 409) and keep botWriteEpoch=1
      await client.db.insert(megaDocCollaborators).values({
        id: `collab_${created.id}_${USERS.eleanor.id}`,
        docId: created.id,
        userId: USERS.eleanor.id,
        role: megaDocCollaboratorRoles.EDITOR,
      });
      const [hA, hB] = await Promise.all([
        docs.saveDoc(created.id, { body: bodyV1, expectedBotWriteEpoch: 1 }, USERS.tianjing.id),
        docs.saveDoc(created.id, { body: bodyV2, expectedBotWriteEpoch: 1 }, USERS.eleanor.id),
      ]);
      expect(hA.botWriteEpoch).toBe(1);
      expect(hB.botWriteEpoch).toBe(1);
      const afterDualHuman = await docs.getDoc(created.id, USERS.tianjing.id);
      expect(afterDualHuman.botWriteEpoch).toBe(1);
      expect(afterDualHuman.bodyRevision).toBe(4);

      // Bot save with mismatched expectedBodyRevision throws MegaConflictError
      await expect(
        docs.saveDoc(
          created.id,
          { body: bodyV3, expectedBodyRevision: 3, actorBotId: bot.id },
          USERS.tianjing.id,
        ),
      ).rejects.toBeInstanceOf(MegaConflictError);

      // Bot save with matching expectedBodyRevision succeeds without summary -> increments BOTH columns and writes version with actorBotId
      const afterBot = await docs.saveDoc(
        created.id,
        { body: bodyV3, expectedBodyRevision: 4, actorBotId: bot.id },
        USERS.tianjing.id,
      );
      expect(afterBot.botWriteEpoch).toBe(2);
      expect(afterBot.bodyRevision).toBe(5);
      const [docRowAfterBot] = await client.db
        .select({ actorBotId: megaDocs.actorBotId })
        .from(megaDocs)
        .where(eq(megaDocs.id, created.id));
      expect(docRowAfterBot?.actorBotId).toBe(bot.id);

      const [latestVersion] = await client.db
        .select()
        .from(megaDocVersions)
        .where(eq(megaDocVersions.docId, created.id))
        .orderBy(desc(megaDocVersions.version))
        .limit(1);
      expect(latestVersion?.actorBotId).toBe(bot.id);
      expect(latestVersion?.summary).toBe("Updated by bot");

      // Once botWriteEpoch > 1, omitting expectedBotWriteEpoch unconditionally throws MegaConflictError
      await expect(
        docs.saveDoc(created.id, { body: bodyV1 }, USERS.tianjing.id),
      ).rejects.toBeInstanceOf(MegaConflictError);

      // Stale expectedBotWriteEpoch = 1 also throws MegaConflictError
      await expect(
        docs.saveDoc(created.id, { body: bodyV1, expectedBotWriteEpoch: 1 }, USERS.tianjing.id),
      ).rejects.toBeInstanceOf(MegaConflictError);

      // Human save with current expectedBotWriteEpoch = 2 succeeds, keeps epoch=2, increments bodyRevision=6, clears actor_bot_id
      const humanAfterBot = await docs.saveDoc(
        created.id,
        { body: bodyV2, expectedBotWriteEpoch: 2 },
        USERS.tianjing.id,
      );
      expect(humanAfterBot.botWriteEpoch).toBe(2);
      expect(humanAfterBot.bodyRevision).toBe(6);
      const [docRowAfterHuman] = await client.db
        .select({ actorBotId: megaDocs.actorBotId })
        .from(megaDocs)
        .where(eq(megaDocs.id, created.id));
      expect(docRowAfterHuman?.actorBotId).toBeNull();
    } finally {
      await client.close();
    }
  });

  it("BOT-45: applies 2000ms statement_timeout only on Bot saves, rolls back on beforeCommit/deadlineAt failures, and supports createDoc(tx, actorBotId)", async () => {
    const client = createDatabaseClient({ connectionString });
    try {
      const acl = createAclService(client.db);
      const docs = createDocsService(client.db, acl, createBlocksRepo(client.db), createLinksRepo(client.db));
      const bot = await createBot(
        client.db,
        {
          slug: `bot45-tx-${randomUUID().slice(0, 8)}`,
          displayName: "BOT-45 Tx Bot",
          allowedScopes: ["docs:write"],
          allowedPathPrefixes: [],
        },
        USERS.tianjing.id,
      );

      const makeBody = (label: string) =>
        JSON.stringify({
          root: {
            type: "root",
            version: 1,
            children: [
              {
                type: "mega-block",
                blockId: "bot45blk0001",
                variant: "text",
                version: 1,
                children: [{ type: "text", text: label, version: 1 }],
              },
            ],
          },
        });

      // 1. createDoc(tx, actorBotId) participates in caller's transaction -> rollback removes doc completely
      let rolledBackDocId = "";
      await expect(
        client.db.transaction(async (tx) => {
          const createdInTx = await docs.createDoc(
            { title: "BOT-45 Rolled Back Doc", body: makeBody("tx-rollback") },
            USERS.tianjing.id,
            { tx: tx as unknown as typeof client.db, actorBotId: bot.id },
          );
          rolledBackDocId = createdInTx.id;
          throw new Error("intentional rollback");
        }),
      ).rejects.toThrow("intentional rollback");
      await expect(docs.getDoc(rolledBackDocId, USERS.tianjing.id)).rejects.toBeInstanceOf(MegaNotFoundError);

      // 2. createDoc(tx, actorBotId) committed in caller's transaction persists actorBotId on mega_docs & mega_doc_versions
      const committedDoc = await client.db.transaction(async (tx) =>
        docs.createDoc(
          { title: "BOT-45 Committed Tx Doc", body: makeBody("initial-tx") },
          USERS.tianjing.id,
          { tx: tx as unknown as typeof client.db, actorBotId: bot.id },
        ),
      );
      const [docRow] = await client.db
        .select({ actorBotId: megaDocs.actorBotId })
        .from(megaDocs)
        .where(eq(megaDocs.id, committedDoc.id));
      expect(docRow?.actorBotId).toBe(bot.id);
      const [verRow] = await client.db
        .select({ actorBotId: megaDocVersions.actorBotId })
        .from(megaDocVersions)
        .where(eq(megaDocVersions.docId, committedDoc.id));
      expect(verRow?.actorBotId).toBe(bot.id);

      // 3. beforeCommit returning false rolls back Bot save & throws MegaConflictError
      await expect(
        docs.saveDoc(
          committedDoc.id,
          {
            body: makeBody("should-rollback-false"),
            expectedBodyRevision: 1,
            actorBotId: bot.id,
            beforeCommit: async () => false,
          },
          USERS.tianjing.id,
        ),
      ).rejects.toBeInstanceOf(MegaConflictError);
      expect((await docs.getDoc(committedDoc.id, USERS.tianjing.id)).bodyRevision).toBe(1);

      // 4. beforeCommit throwing rolls back Bot save & throws MegaConflictError
      await expect(
        docs.saveDoc(
          committedDoc.id,
          {
            body: makeBody("should-rollback-throw"),
            expectedBodyRevision: 1,
            actorBotId: bot.id,
            beforeCommit: async () => {
              throw new Error("lock verification network error");
            },
          },
          USERS.tianjing.id,
        ),
      ).rejects.toBeInstanceOf(MegaConflictError);
      expect((await docs.getDoc(committedDoc.id, USERS.tianjing.id)).bodyRevision).toBe(1);

      // 5. Expired deadlineAt rolls back Bot save & throws MegaConflictError
      await expect(
        docs.saveDoc(
          committedDoc.id,
          {
            body: makeBody("should-rollback-deadline"),
            expectedBodyRevision: 1,
            actorBotId: bot.id,
            deadlineAt: Date.now() - 100,
          },
          USERS.tianjing.id,
        ),
      ).rejects.toBeInstanceOf(MegaConflictError);
      expect((await docs.getDoc(committedDoc.id, USERS.tianjing.id)).bodyRevision).toBe(1);

      // 6. Bot save sets LOCAL statement_timeout = 2000ms ("2s"), while human save does NOT set 2000ms timeout
      let botTimeout = "";
      const savedBot = await docs.saveDoc(
        committedDoc.id,
        {
          body: makeBody("bot-committed"),
          expectedBodyRevision: 1,
          actorBotId: bot.id,
          beforeCommit: async (tx) => {
            const r = await (tx as typeof client.db).execute<{ statement_timeout: string }>(
              sql`SHOW statement_timeout`,
            );
            botTimeout = r.rows[0]?.statement_timeout ?? "";
            return true;
          },
          deadlineAt: Date.now() + 2500,
        },
        USERS.tianjing.id,
      );
      expect(botTimeout).toBe("2s");
      expect(savedBot.botWriteEpoch).toBe(2);
      expect(savedBot.bodyRevision).toBe(2);

      let humanTimeout = "";
      await docs.saveDoc(
        committedDoc.id,
        {
          body: makeBody("human-after-bot"),
          expectedBotWriteEpoch: 2,
          beforeCommit: async (tx) => {
            const r = await (tx as typeof client.db).execute<{ statement_timeout: string }>(
              sql`SHOW statement_timeout`,
            );
            humanTimeout = r.rows[0]?.statement_timeout ?? "";
            return true;
          },
        },
        USERS.tianjing.id,
      );
      expect(humanTimeout).not.toBe("2s");

      // Human standalone createDoc without tx still works with zero regression
      const humanDoc = await docs.createDoc(
        { title: "BOT-45 Human Standalone", body: makeBody("human") },
        USERS.tianjing.id,
      );
      expect(humanDoc.botWriteEpoch).toBe(1);
      expect(humanDoc.bodyRevision).toBe(1);
    } finally {
      await client.close();
    }
  });
});
