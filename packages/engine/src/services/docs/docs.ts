// megaui:libs/mega/services/docs.ts@0ff3a9d
// megaui:libs/mega/services/repos/docs-repo.ts@0ff3a9d
//
// Diff vs upstream (GC-03, registered on the EG-03 task card):
// - No `MEGA_DOCS_DATA_BACKEND` mock/database switch or `store.ts` fixture
//   backend (DEBT-04) — this is the only (drizzle PG) implementation.
// - Repo layer is drizzle Postgres, not sqlite/d1 — single dialect
//   (ADR-ARCH-02), so no `withDocsTx` dialect branch.
// - Every read/write asserts through the injected fail-closed
//   `createAclService` (GC-07); upstream's mock backend had no ACL at all
//   and the DB backend used `filterByDefaultOpenAcl`.
// - `Database` (and the blocks/links repos) are injected constructor
//   arguments, not a process-wide singleton / dynamic `import()`.
// - GC-11: `validateDocBodyJson` / `validateDocTitle` / `validateDocSummary`
//   run before any write — illegal block payloads and oversized bodies are
//   rejected before they reach persistence (no upstream equivalent).
// - Doc tags are not modeled (`tags` is always `[]`); megaui has not ported
//   a tag catalog yet (see `types.ts`). Doc comments list+create live in
//   `comments.ts` (ADR-DC-01 / DC-01): plain-text body, read ACL, derived
//   COUNT for `commentCount`. Edit/delete/reactions and comment link/block
//   rebuilds remain omitted (no Lexical import pipeline).
// - `linkedCLs` / `linkedIssues` stay `[]` on the `Doc` shape, matching the
//   upstream `docs-repo.ts` behavior exactly (never derived from links).
import { docWorkspace, recordBlocks } from "./workspace";
import { randomUUID } from "node:crypto";
import { and, desc, eq, inArray, isNotNull, isNull, lte, ne, or, sql } from "drizzle-orm";
import {
  user,
  megaDocComments,
  megaBots,
  megaContent,
  megaContentBlocks,
  megaContentContainerTypes,
  megaContentLinks,
  megaContentLinkTargetKinds,
  megaDocCollaboratorRoles,
  megaDocCollaborators,
  megaDocs,
  megaDocStars,
  megaDocVersions,
  type Database,
} from "@megaui/database";
import { createEmptyMegaDocumentEditorStateJSON } from "@megaui/content";
import type { BotAttribution, Doc, DocVersion } from "@megaui/core";
import {
  MegaBadRequestError,
  MegaConflictError,
  MegaNotFoundError,
  MegaTitleConflictError,
  MegaUnauthorizedError,
} from "../../errors";
import { acquireRoomLock, releaseRoomLock, verifyRoomLock } from "../collab/room-lock-client";
import type { AclService } from "../acl";
import { fallbackPublicProfile, resolvePublicProfiles } from "../public-profile";
import { replaceBlocksForSourceOnTx, type BlocksRepo } from "./blocks";
import {
  BODY_FORMAT_VERSION_BLOCK_TREE,
  normalizeDocBodyJson,
  prepareWritableDocBody,
} from "./body-format";
import { addDocComment, countDocComments, listDocComments } from "./comments";
import { copyIds, copyOutline, outlineTemplates, type ArchivePage, type CopyMap } from "@megaui/core";
import { documentMentions } from "./mentions";
import { extractRefsWithSourceBlock, replaceLinksForSourceOnTx, type LinksRepo } from "./links";
import type { CreateDocInput, SaveDocInput } from "./types";
import { extractBlockInlineTexts, unlinkDeletedDocReferences } from "./unlink-references";
import { validateDocBodyJson, validateDocSummary, validateDocTitle } from "./validation";

export interface UnlinkedReferringDoc {
  docId: string;
  unlinkedCount: number;
  botWriteEpoch: number;
}

export interface DeleteDocResult {
  deletedId: string;
  deletedBotWriteEpoch: number;
  unlinkedDocs: UnlinkedReferringDoc[];
  unlinkedReferenceCount: number;
}

/** Advisory-lock namespace for per-doc derived index rebuilds (links + blocks). */
const DOC_DERIVED_INDEX_LOCK_NS = 1_296_386_881;

function newDocId(prefix: string): string {
  return `${prefix}_${randomUUID().replace(/-/g, "").slice(0, 20)}`;
}

function isPgUniqueViolation(error: unknown): boolean {
  let current: unknown = error;
  for (let depth = 0; depth < 4 && current; depth += 1) {
    if (
      typeof current === "object" &&
      current !== null &&
      "code" in current &&
      (current as { code: unknown }).code === "23505"
    ) {
      return true;
    }
    current =
      typeof current === "object" && current !== null && "cause" in current
        ? (current as { cause: unknown }).cause
        : undefined;
  }
  return false;
}

export function createDocsService(
  database: Database,
  acl: AclService,
  // Kept for createDocsDomain wiring / call-site parity; derived-index
  // rebuilds go through `replace*ForSourceOnTx` under an advisory lock.
  _blocksRepo: BlocksRepo,
  _linksRepo: LinksRepo,
) {
  /**
   * Rebuild (or clear) derived link/block indexes for `docId` on an open
   * transaction that already holds `DOC_DERIVED_INDEX_LOCK_NS`. Callers must
   * perform content writes in the *same* transaction so a rebuild failure
   * rolls back the body write (GC-08 atomicity).
   */
  async function rebuildDerivedIndexesOnTx(tx: Database, docId: string, bodyJson: string | null): Promise<void> {
    if (bodyJson === null) {
      await tx
        .delete(megaContentLinks)
        .where(
          and(
            eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC),
            eq(megaContentLinks.sourceId, docId),
          ),
        );
      await tx
        .delete(megaContentBlocks)
        .where(
          and(
            eq(megaContentBlocks.sourceType, megaContentContainerTypes.DOC),
            eq(megaContentBlocks.sourceId, docId),
          ),
        );
      return;
    }
    await replaceLinksForSourceOnTx(tx, megaContentContainerTypes.DOC, docId, bodyJson);
    await replaceBlocksForSourceOnTx(tx, megaContentContainerTypes.DOC, docId, bodyJson);
  }

  async function resolveDocBotAttributions(
    dbOrTx: Database,
    botIds: readonly (string | null | undefined)[],
  ): Promise<Map<string, BotAttribution>> {
    const uniqueIds = [...new Set(botIds.filter((id): id is string => Boolean(id)))];
    if (uniqueIds.length === 0) return new Map();
    const rows = await dbOrTx
      .select({
        id: megaBots.id,
        slug: megaBots.slug,
        displayName: megaBots.displayName,
      })
      .from(megaBots)
      .where(inArray(megaBots.id, uniqueIds));
    const map = new Map<string, BotAttribution>();
    for (const botRow of rows) {
      map.set(botRow.id, {
        id: botRow.id,
        slug: botRow.slug,
        displayName: botRow.displayName,
      });
    }
    return map;
  }

  async function loadDoc(
    id: string,
    actorUserId: string | null | undefined,
    dbOrTx: Database = database,
    preloadedBots?: ReadonlyMap<string, BotAttribution>,
  ): Promise<Doc> {
    const [row] = await dbOrTx
      .select()
      .from(megaDocs)
      .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)))
      .limit(1);
    if (!row) throw new MegaNotFoundError("Document", id);

    const [content] = await dbOrTx
      .select({ bodyJson: megaContent.bodyJson, bodyFormatVersion: megaContent.bodyFormatVersion })
      .from(megaContent)
      .where(and(eq(megaContent.containerType, megaContentContainerTypes.DOC), eq(megaContent.containerId, id)))
      .limit(1);

    const rawBody = content ? JSON.stringify(content.bodyJson) : createEmptyMegaDocumentEditorStateJSON();
    const storedVersion = content?.bodyFormatVersion ?? BODY_FORMAT_VERSION_BLOCK_TREE;
    const initialNorm = normalizeDocBodyJson(rawBody);
    let body = initialNorm.editorStateJSON;

    // Lazy-migrate legacy/empty bodies under the same advisory lock as
    // create/save/delete, re-reading the current row so a concurrent write
    // cannot be overwritten by a stale pre-lock snapshot.
    if (dbOrTx === database && (initialNorm.migrated || storedVersion !== BODY_FORMAT_VERSION_BLOCK_TREE)) {
      await database.transaction(async (tx) => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${DOC_DERIVED_INDEX_LOCK_NS}, hashtext(${id}))`);

        const [live] = await tx
          .select({ id: megaDocs.id })
          .from(megaDocs)
          .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)))
          .limit(1);
        if (!live) {
          await rebuildDerivedIndexesOnTx(tx, id, null);
          throw new MegaNotFoundError("Document", id);
        }

        const [fresh] = await tx
          .select({ bodyJson: megaContent.bodyJson, bodyFormatVersion: megaContent.bodyFormatVersion })
          .from(megaContent)
          .where(and(eq(megaContent.containerType, megaContentContainerTypes.DOC), eq(megaContent.containerId, id)))
          .limit(1);
        const freshRaw = fresh ? JSON.stringify(fresh.bodyJson) : createEmptyMegaDocumentEditorStateJSON();
        const freshVersion = fresh?.bodyFormatVersion ?? BODY_FORMAT_VERSION_BLOCK_TREE;
        const freshNorm = normalizeDocBodyJson(freshRaw);
        body = freshNorm.editorStateJSON;

        if (!freshNorm.migrated && freshVersion === BODY_FORMAT_VERSION_BLOCK_TREE) {
          return;
        }

        const now = new Date();
        const bodyEnvelope = JSON.parse(body) as Record<string, unknown>;
        await tx
          .insert(megaContent)
          .values({
            containerType: megaContentContainerTypes.DOC,
            containerId: id,
            bodyJson: bodyEnvelope,
            bodyFormatVersion: BODY_FORMAT_VERSION_BLOCK_TREE,
            createdAt: now,
            updatedAt: now,
          })
          .onConflictDoUpdate({
            target: [megaContent.containerType, megaContent.containerId],
            set: {
              bodyJson: bodyEnvelope,
              bodyFormatVersion: BODY_FORMAT_VERSION_BLOCK_TREE,
              updatedAt: now,
            },
          });
        await rebuildDerivedIndexesOnTx(tx, id, body);
      });
    }

    const versionRows = await dbOrTx
      .select()
      .from(megaDocVersions)
      .where(eq(megaDocVersions.docId, id))
      .orderBy(desc(megaDocVersions.version));
    const authorIds = [row.authorId, ...versionRows.map(version => version.authorId)];
    const collabRows = await dbOrTx
      .select({ id: megaDocCollaborators.userId })
      .from(megaDocCollaborators)
      .where(eq(megaDocCollaborators.docId, id));
    const publicUsers = await resolvePublicProfiles(dbOrTx, [...authorIds, ...collabRows.map(collaborator => collaborator.id)]);
    const author = publicUsers.get(row.authorId) ?? fallbackPublicProfile(row.authorId);

    const collaborators = collabRows.length > 0
      ? collabRows.map(collaborator => publicUsers.get(collaborator.id) ?? fallbackPublicProfile(collaborator.id))
      : [author];

    const botMap =
      preloadedBots ??
      (await resolveDocBotAttributions(dbOrTx, [
        row.actorBotId,
        ...versionRows.map((version) => version.actorBotId),
      ]));

    const versions: DocVersion[] = versionRows.map(version => ({
      id: version.id,
      version: version.version,
      author: publicUsers.get(version.authorId) ?? author,
      botAttribution: version.actorBotId ? botMap.get(version.actorBotId) : undefined,
      createdAt: version.createdAt.toISOString(),
      summary: version.summary ?? undefined,
      body: version.snapshotRef ?? undefined,
    }));

    const trimmedActor = actorUserId?.trim();
    let starred = false;
    if (trimmedActor) {
      const [star] = await dbOrTx
        .select({ id: megaDocStars.id })
        .from(megaDocStars)
        .where(and(eq(megaDocStars.docId, id), eq(megaDocStars.userId, trimmedActor)))
        .limit(1);
      starred = Boolean(star);
    }

    const commentCount = await countDocComments(dbOrTx, id);

    return {
      id: row.id,
      title: row.title,
      body,
      excerpt: row.excerpt ?? "",
      author,
      collaborators,
      tags: [],
      folderId: row.folderId ?? undefined,
      linkedCLs: [],
      linkedIssues: [],
      versions,
      starred,
      preview: [],
      canEdit: dbOrTx === database ? (await acl.canWrite(id, actorUserId)).allow : true,
      canDelete: dbOrTx === database ? (await acl.canManage(id, actorUserId)).allow : true,
      viewCount: row.viewCount,
      commentCount,
      botWriteEpoch: row.botWriteEpoch,
      bodyRevision: row.bodyRevision,
      botAttribution: row.actorBotId ? botMap.get(row.actorBotId) : undefined,
      createdAt: row.createdAt.toISOString(),
      updatedAt: row.updatedAt.toISOString(),
    };
  }

  async function listDocs(actorUserId: string | null | undefined): Promise<Doc[]> {
    const rows = await database
      .select({ id: megaDocs.id, actorBotId: megaDocs.actorBotId })
      .from(megaDocs)
      .where(isNull(megaDocs.deletedAt))
      .orderBy(desc(megaDocs.updatedAt));
    const readableRows: Array<{ id: string; actorBotId: string | null }> = [];
    for (const row of rows) {
      if ((await acl.canRead(row.id, actorUserId)).allow) readableRows.push(row);
    }
    if (readableRows.length === 0) return [];
    const readableIds = readableRows.map((r) => r.id);
    const versionBotRows = await database
      .select({ actorBotId: megaDocVersions.actorBotId })
      .from(megaDocVersions)
      .where(inArray(megaDocVersions.docId, readableIds));
    const botMap = await resolveDocBotAttributions(database, [
      ...readableRows.map((r) => r.actorBotId),
      ...versionBotRows.map((v) => v.actorBotId),
    ]);
    return Promise.all(readableIds.map((id) => loadDoc(id, actorUserId, database, botMap)));
  }

  async function getDoc(id: string, actorUserId: string | null | undefined): Promise<Doc> {
    await acl.assert(id, actorUserId, "read");
    return loadDoc(id, actorUserId);
  }

  async function createDoc(
    input: CreateDocInput,
    actorUserId: string | null | undefined,
    options?: { tx?: Database; actorBotId?: string },
  ): Promise<Doc> {
    return insertDoc(newDocId("doc"),input,actorUserId,options);
  }

  async function insertDoc(id:string,input:CreateDocInput,actorUserId:string|null|undefined,options?:{tx?:Database;actorBotId?:string}):Promise<Doc>{
    const author = actorUserId?.trim();
    if (!author) throw new MegaUnauthorizedError("A signed-in session is required");
    validateDocTitle(input.title);
    const normalizedBody = prepareWritableDocBody(input.body);
    validateDocBodyJson(normalizedBody);

    const title = input.title.trim();
    const excerpt = input.excerpt?.trim() ?? "";
    const resolvedActorBotId = options?.actorBotId ?? input.actorBotId ?? null;
    const now = new Date();
    const versionId = newDocId("doc_version");
    const collabId = newDocId("doc_collab");
    const bodyEnvelope = JSON.parse(normalizedBody) as Record<string, unknown>;

    const runInsertOnTx = async (tx: Database) => {
      await tx.execute(sql`SELECT pg_advisory_xact_lock(${DOC_DERIVED_INDEX_LOCK_NS}, hashtext(${id}))`);
      await tx.insert(megaDocs).values({
        id,
        title,
        folderId: input.folderId ?? null,
        excerpt,
        authorId: author,
        actorBotId: resolvedActorBotId,
        viewCount: 0,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(megaContent).values({
        containerType: megaContentContainerTypes.DOC,
        containerId: id,
        bodyJson: bodyEnvelope,
        bodyFormatVersion: BODY_FORMAT_VERSION_BLOCK_TREE,
        createdAt: now,
        updatedAt: now,
      });
      await tx.insert(megaDocVersions).values({
        id: versionId,
        docId: id,
        version: 1,
        authorId: author,
        actorBotId: resolvedActorBotId,
        summary: "Created document",
        snapshotRef: normalizedBody,
        createdAt: now,
      });
      await tx.insert(megaDocCollaborators).values({
        id: collabId,
        docId: id,
        userId: author,
        role: megaDocCollaboratorRoles.OWNER,
        createdAt: now,
        updatedAt: now,
      });
      await recordBlocks(tx, id, bodyEnvelope, 1, author);
      await rebuildDerivedIndexesOnTx(tx, id, normalizedBody);
    };

    try {
      if (options?.tx) {
        await runInsertOnTx(options.tx);
        return await loadDoc(id, author, options.tx);
      }
      await database.transaction(runInsertOnTx);
    } catch (error) {
      if (isPgUniqueViolation(error)) throw new MegaTitleConflictError(title);
      throw error;
    }

    return loadDoc(id, author);
  }

  async function createFromTemplate(
    title: string,
    template: { doc: string; block: string },
    actorUserId: string,
  ): Promise<Doc> {
    const source = await getDoc(template.doc, actorUserId);
    const match = outlineTemplates([source]).find((item) => item.block === template.block);
    if (!match) throw new MegaConflictError("Daily note template is unavailable");
    const id = newDocId("doc");
    const map: CopyMap = new Map([[source.id, { id, blocks: copyIds(match.nodes) }]]);
    const state = JSON.parse(createEmptyMegaDocumentEditorStateJSON());
    state.root.children = copyOutline(match.nodes, source.id, map);
    return insertDoc(id, { title, body: JSON.stringify(state) }, actorUserId);
  }

  /** CE-30 empty-doc create (used by `[[wikilink]]` resolve-or-create). */
  async function createEmptyDoc(
    input: Omit<CreateDocInput, "body">,
    actorUserId: string | null | undefined,
  ): Promise<Doc> {
    return createDoc({ ...input, body: createEmptyMegaDocumentEditorStateJSON() }, actorUserId);
  }

  /**
   * DC-03/DC-05 save split: without `summary` this is the debounced autosave
   * (content only, no version); with `summary` it snapshots a new version.
   * Concurrent saves that both supply `summary` race on the
   * `(doc_id, version)` unique index — the loser gets `MegaConflictError`,
   * never a silently dropped version.
   *
   * P0 lost-update fix: the `megaDocs` row is locked with `FOR UPDATE` before
   * anything is read or written, and every write only touches the fields the
   * caller actually supplied. A title-only save can no longer race a
   * concurrent body-only save and revert it (or vice versa) by rewriting a
   * pre-transaction snapshot of the field it didn't intend to change.
   */
  async function saveDoc(
    id: string,
    input: SaveDocInput,
    actorUserId: string | null | undefined,
  ): Promise<Doc> {
    await acl.assert(id, actorUserId, "write");
    if (input.title !== undefined) validateDocTitle(input.title);
    const normalizedBody = input.body !== undefined ? prepareWritableDocBody(input.body) : undefined;
    if (normalizedBody !== undefined) validateDocBodyJson(normalizedBody);
    if (input.summary !== undefined) validateDocSummary(input.summary);

    const nextTitle = input.title !== undefined ? input.title.trim() : undefined;
    const nextExcerpt = input.excerpt !== undefined ? input.excerpt.trim() : undefined;
    const now = new Date();
    const bodyChanged = normalizedBody !== undefined;
    const isBotWrite = input.actorBotId !== undefined;

    if (bodyChanged) {
      if (isBotWrite) {
        if (
          input.expectedBodyRevision === undefined ||
          !Number.isInteger(input.expectedBodyRevision) ||
          input.expectedBodyRevision <= 0
        ) {
          throw new MegaBadRequestError(
            "expectedBodyRevision must be a positive integer for bot document body writes",
          );
        }
      } else if (
        input.expectedBotWriteEpoch !== undefined &&
        (!Number.isInteger(input.expectedBotWriteEpoch) || input.expectedBotWriteEpoch <= 0)
      ) {
        throw new MegaBadRequestError(
          "expectedBotWriteEpoch must be a positive integer",
        );
      }
    }

    try {
      await database.transaction(async (tx) => {
        if (isBotWrite) {
          // BOT-45: strictly restrict 2000ms statement_timeout to Bot transactions
          // so human saves keep their existing timeout semantics untouched.
          await tx.execute(sql`SET LOCAL statement_timeout = 2000`);
        }
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${DOC_DERIVED_INDEX_LOCK_NS}, hashtext(${id}))`);
        const [lockedDoc] = await tx
          .select({
            id: megaDocs.id,
            botWriteEpoch: megaDocs.botWriteEpoch,
            bodyRevision: megaDocs.bodyRevision,
          })
          .from(megaDocs)
          .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)))
          .for("update")
          .limit(1);
        if (!lockedDoc) throw new MegaNotFoundError("Document", id);

        // ADR-BOT-04 dual-column CAS inside FOR UPDATE lock (BOT-29)
        const docUpdateSet: {
          updatedAt: Date;
          title?: string;
          excerpt?: string;
          botWriteEpoch?: number;
          bodyRevision?: number;
          actorBotId?: string | null;
        } = { updatedAt: now };

        if (bodyChanged) {
          if (isBotWrite) {
            if (input.expectedBodyRevision !== lockedDoc.bodyRevision) {
              throw new MegaConflictError(
                `Document body revision mismatch: expected ${input.expectedBodyRevision}, actual ${lockedDoc.bodyRevision}`,
              );
            }
            docUpdateSet.bodyRevision = lockedDoc.bodyRevision + 1;
            docUpdateSet.botWriteEpoch = lockedDoc.botWriteEpoch + 1;
            docUpdateSet.actorBotId = input.actorBotId ?? null;
          } else {
            if (
              input.expectedBodyRevision !== undefined &&
              input.expectedBodyRevision !== lockedDoc.bodyRevision
            ) {
              throw new MegaConflictError("Document changed since preview");
            }
            if (input.replaceExternalBody) docUpdateSet.botWriteEpoch = lockedDoc.botWriteEpoch + 1;
            if (input.expectedBotWriteEpoch !== undefined) {
              if (input.expectedBotWriteEpoch !== lockedDoc.botWriteEpoch) {
                throw new MegaConflictError(
                  `Document bot write epoch mismatch: expected ${input.expectedBotWriteEpoch}, actual ${lockedDoc.botWriteEpoch}`,
                );
              }
            } else if (lockedDoc.botWriteEpoch > 1) {
              // Expand safety fence: once a Bot has ever written this doc (epoch > 1),
              // omitting expectedBotWriteEpoch is unconditionally rejected with 409 MEGA_CONFLICT.
              throw new MegaConflictError(
                `Document bot write epoch ${lockedDoc.botWriteEpoch} requires expectedBotWriteEpoch`,
              );
            }
            docUpdateSet.bodyRevision = lockedDoc.bodyRevision + 1;
            docUpdateSet.actorBotId = null;
          }
        }

        let summary = input.summary;
        if (bodyChanged && isBotWrite) {
          // Bot body edits ALWAYS record a version snapshot with actorBotId.
          summary = summary !== undefined && summary.trim().length > 0 ? summary : "Updated by bot";
        }
        if (nextTitle !== undefined) docUpdateSet.title = nextTitle;
        if (nextExcerpt !== undefined) docUpdateSet.excerpt = nextExcerpt;
        await tx
          .update(megaDocs)
          .set(docUpdateSet)
          .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)));

        if (bodyChanged) {
          const bodyEnvelope = JSON.parse(normalizedBody as string) as Record<string, unknown>;
          await recordBlocks(
            tx,
            id,
            bodyEnvelope,
            lockedDoc.bodyRevision + 1,
            actorUserId,
            input.replaceExternalBody ? undefined : input.editedBlocks,
          );
          await tx
            .insert(megaContent)
            .values({
              containerType: megaContentContainerTypes.DOC,
              containerId: id,
              bodyJson: bodyEnvelope,
              bodyFormatVersion: BODY_FORMAT_VERSION_BLOCK_TREE,
              createdAt: now,
              updatedAt: now,
            })
            .onConflictDoUpdate({
              target: [megaContent.containerType, megaContent.containerId],
              set: {
                bodyJson: bodyEnvelope,
                bodyFormatVersion: BODY_FORMAT_VERSION_BLOCK_TREE,
                updatedAt: now,
              },
            });
          await rebuildDerivedIndexesOnTx(tx, id, normalizedBody as string);
        }

        if (summary !== undefined) {
          // `summary` can be set without `body` (e.g. renaming a version's
          // label on the current content) — re-read the *current* body
          // inside the locked tx only to populate `snapshotRef`; never
          // rewrite `megaContent` with it.
          let snapshotRef = normalizedBody;
          if (snapshotRef === undefined) {
            const [currentContent] = await tx
              .select({ bodyJson: megaContent.bodyJson })
              .from(megaContent)
              .where(and(eq(megaContent.containerType, megaContentContainerTypes.DOC), eq(megaContent.containerId, id)))
              .limit(1);
            snapshotRef = currentContent
              ? JSON.stringify(currentContent.bodyJson)
              : createEmptyMegaDocumentEditorStateJSON();
          }

          const [maxRow] = await tx
            .select({ version: megaDocVersions.version })
            .from(megaDocVersions)
            .where(eq(megaDocVersions.docId, id))
            .orderBy(desc(megaDocVersions.version))
            .limit(1);
          const nextVersion = (maxRow?.version ?? 0) + 1;
          try {
            await tx.insert(megaDocVersions).values({
              id: newDocId("doc_version"),
              docId: id,
              version: nextVersion,
              authorId: (actorUserId as string).trim(),
              actorBotId: input.actorBotId ?? null,
              summary: summary.trim(),
              snapshotRef,
              createdAt: now,
            });
          } catch (error) {
            if (isPgUniqueViolation(error)) {
              throw new MegaConflictError(`Document version conflict: ${id}@${nextVersion}`);
            }
            throw error;
          }
        }

        // BOT-45: Optional pre-commit fence (e.g. room-lock verify) & deadline check.
        if (input.beforeCommit !== undefined) {
          let allowed: boolean;
          try {
            allowed = await input.beforeCommit(tx);
          } catch (fenceError) {
            if (fenceError instanceof MegaConflictError) throw fenceError;
            throw new MegaConflictError(
              fenceError instanceof Error ? fenceError.message : "Pre-commit fence rejected save",
            );
          }
          if (!allowed) {
            throw new MegaConflictError("Pre-commit fence rejected document save");
          }
        }
        if (input.deadlineAt !== undefined && Date.now() > input.deadlineAt) {
          throw new MegaConflictError("Document save exceeded transaction deadline");
        }
      });
    } catch (error) {
      if (
        error instanceof MegaConflictError ||
        error instanceof MegaNotFoundError ||
        error instanceof MegaBadRequestError
      ) {
        throw error;
      }
      if (isPgUniqueViolation(error)) throw new MegaTitleConflictError(nextTitle ?? id);
      throw error;
    }

    return loadDoc(id, actorUserId);
  }

  /** Rename is a title-only save; the `(doc_id)` title-unique index enforces conflicts. */
  async function renameDoc(id: string, title: string, actorUserId: string | null | undefined): Promise<Doc> {
    return saveDoc(id, { title }, actorUserId);
  }

  /**
   * P2→fixed: the read-then-write toggle raced two concurrent calls for the
   * same (docId, userId) into a raw `mega_doc_stars_user_doc_uidx` violation.
   * Now the read/write pair runs in one transaction, and the insert uses
   * `onConflictDoNothing` (targeting that same unique index) so a concurrent
   * toggle that already created the star row is treated as toggle success —
   * the star exists either way — instead of leaking a raw PG unique
   * violation. (A `try`/`catch` around a plain `insert` would not work here:
   * once Postgres raises inside a transaction, every later statement in that
   * same transaction fails with "current transaction is aborted" even if the
   * error is caught in JS — `onConflictDoNothing` avoids the error entirely.)
   */
  async function toggleDocStar(id: string, actorUserId: string | null | undefined): Promise<Doc> {
    await acl.assert(id, actorUserId, "read");
    const uid = (actorUserId as string).trim();
    const now = new Date();

    await database.transaction(async (tx) => {
      const [existing] = await tx
        .select({ id: megaDocStars.id })
        .from(megaDocStars)
        .where(and(eq(megaDocStars.docId, id), eq(megaDocStars.userId, uid)))
        .limit(1);

      if (existing) {
        await tx.delete(megaDocStars).where(eq(megaDocStars.id, existing.id));
      } else {
        await tx
          .insert(megaDocStars)
          .values({ id: newDocId("doc_star"), docId: id, userId: uid, createdAt: now })
          .onConflictDoNothing({ target: [megaDocStars.userId, megaDocStars.docId] });
      }

      await tx
        .update(megaDocs)
        .set({ updatedAt: now })
        .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)));
    });

    return loadDoc(id, actorUserId);
  }

  async function deleteDoc(
    id: string,
    actorUserId: string | null | undefined,
  ): Promise<DeleteDocResult> {
    await acl.assert(id, actorUserId, "manage");
    const blockTargetPrefix = `${id}:`;

    // Discover live referring docs ahead of advisory locking so we can acquire
    // all per-doc locks in a deterministic sorted order (deadlock-free).
    const [linkReferrers, bodyReferrers] = await Promise.all([
      database
        .selectDistinct({ sourceId: megaContentLinks.sourceId })
        .from(megaContentLinks)
        .where(
          and(
            eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC),
            ne(megaContentLinks.sourceId, id),
            or(
              and(
                eq(megaContentLinks.targetKind, megaContentLinkTargetKinds.DOC),
                eq(megaContentLinks.targetId, id),
              ),
              and(
                eq(megaContentLinks.targetKind, megaContentLinkTargetKinds.BLOCK),
                sql`left(${megaContentLinks.targetId}, ${blockTargetPrefix.length}) = ${blockTargetPrefix}`,
              ),
            ),
          ),
        ),
      database
        .select({ docId: megaDocs.id })
        .from(megaDocs)
        .innerJoin(
          megaContent,
          and(
            eq(megaContent.containerType, megaContentContainerTypes.DOC),
            eq(megaContent.containerId, megaDocs.id),
          ),
        )
        .where(
          and(
            isNull(megaDocs.deletedAt),
            ne(megaDocs.id, id),
            sql`strpos(${megaContent.bodyJson}::text, ${id}) > 0`,
          ),
        ),
    ]);

    const candidateRefIds = [
      ...new Set([
        ...linkReferrers.map((row) => row.sourceId),
        ...bodyReferrers.map((row) => row.docId),
      ]),
    ].sort();
    const lockOrder = [...new Set([id, ...candidateRefIds])].sort();

    // Soft-delete + reference unlink + derived index clear share advisory locks
    // so concurrent body saves cannot re-insert rows for a deleted doc or race unlinks.
    return database.transaction(async (tx) => {
      for (const lockId of lockOrder) {
        await tx.execute(
          sql`SELECT pg_advisory_xact_lock(${DOC_DERIVED_INDEX_LOCK_NS}, hashtext(${lockId}))`,
        );
      }

      const [lockedTarget] = await tx
        .select({
          id: megaDocs.id,
          title: megaDocs.title,
          botWriteEpoch: megaDocs.botWriteEpoch,
        })
        .from(megaDocs)
        .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)))
        .for("update")
        .limit(1);
      if (!lockedTarget) throw new MegaNotFoundError("Document", id);

      const [targetContent] = await tx
        .select({ bodyJson: megaContent.bodyJson })
        .from(megaContent)
        .where(
          and(
            eq(megaContent.containerType, megaContentContainerTypes.DOC),
            eq(megaContent.containerId, id),
          ),
        )
        .limit(1);
      const blockTexts = targetContent
        ? extractBlockInlineTexts(JSON.stringify(targetContent.bodyJson))
        : new Map<string, string>();

      const now = new Date();
      const deletedBotWriteEpoch = lockedTarget.botWriteEpoch + 1;
      await tx
        .update(megaDocs)
        .set({
          deletedAt: now,
          purgeAt: sql`now() + interval '90 days'`,
          updatedAt: now,
          botWriteEpoch: deletedBotWriteEpoch,
        })
        .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)));
      await tx.delete(megaDocStars).where(eq(megaDocStars.docId, id));
      await rebuildDerivedIndexesOnTx(tx, id, null);

      const unlinkedDocs: UnlinkedReferringDoc[] = [];
      let unlinkedReferenceCount = 0;

      for (const refDocId of candidateRefIds) {
        const [lockedRef] = await tx
          .select({
            id: megaDocs.id,
            botWriteEpoch: megaDocs.botWriteEpoch,
            bodyRevision: megaDocs.bodyRevision,
          })
          .from(megaDocs)
          .where(and(eq(megaDocs.id, refDocId), isNull(megaDocs.deletedAt)))
          .for("update")
          .limit(1);
        if (!lockedRef) continue;

        const [refContent] = await tx
          .select({ bodyJson: megaContent.bodyJson })
          .from(megaContent)
          .where(
            and(
              eq(megaContent.containerType, megaContentContainerTypes.DOC),
              eq(megaContent.containerId, refDocId),
            ),
          )
          .limit(1);
        if (!refContent) continue;

        const unlinked = unlinkDeletedDocReferences(JSON.stringify(refContent.bodyJson), {
          docId: id,
          docTitle: lockedTarget.title,
          blockTexts,
        });
        if (!unlinked.changed) continue;

        validateDocBodyJson(unlinked.bodyJson);
        await recordBlocks(
          tx,
          refDocId,
          JSON.parse(unlinked.bodyJson),
          lockedRef.bodyRevision + 1,
          actorUserId,
        );
        const nextEpoch = lockedRef.botWriteEpoch + 1;
        await tx
          .update(megaContent)
          .set({
            bodyJson: JSON.parse(unlinked.bodyJson) as Record<string, unknown>,
            ydocState: null,
            updatedAt: now,
          })
          .where(
            and(
              eq(megaContent.containerType, megaContentContainerTypes.DOC),
              eq(megaContent.containerId, refDocId),
            ),
          );
        await tx
          .update(megaDocs)
          .set({
            botWriteEpoch: nextEpoch,
            bodyRevision: lockedRef.bodyRevision + 1,
            updatedAt: now,
          })
          .where(and(eq(megaDocs.id, refDocId), isNull(megaDocs.deletedAt)));
        await rebuildDerivedIndexesOnTx(tx, refDocId, unlinked.bodyJson);

        unlinkedDocs.push({
          docId: refDocId,
          unlinkedCount: unlinked.unlinkedCount,
          botWriteEpoch: nextEpoch,
        });
        unlinkedReferenceCount += unlinked.unlinkedCount;
      }

      // Remove any remaining incoming link index rows pointing at the deleted doc.
      await tx
        .delete(megaContentLinks)
        .where(
          or(
            and(
              eq(megaContentLinks.targetKind, megaContentLinkTargetKinds.DOC),
              eq(megaContentLinks.targetId, id),
            ),
            and(
              eq(megaContentLinks.targetKind, megaContentLinkTargetKinds.BLOCK),
              sql`left(${megaContentLinks.targetId}, ${blockTargetPrefix.length}) = ${blockTargetPrefix}`,
            ),
          ),
        );

      return {
        deletedId: id,
        deletedBotWriteEpoch,
        unlinkedDocs,
        unlinkedReferenceCount,
      };
    });
  }

  async function listTrash(actor: string | null | undefined) {
    if (!actor) throw new MegaUnauthorizedError("Sign in required");
    return database.select({id:megaDocs.id,title:megaDocs.title,purgeAt:megaDocs.purgeAt})
      .from(megaDocs).where(and(eq(megaDocs.authorId,actor),isNotNull(megaDocs.deletedAt)))
      .orderBy(desc(megaDocs.deletedAt));
  }

  async function updateTrash(id:string, action:"restore"|"purge"|"expire", actor?:string|null, title?:string) {
    if (action!=="expire" && !actor) throw new MegaUnauthorizedError("Sign in required");
    if(title!==undefined) validateDocTitle(title);
    try {
      return await database.transaction(async tx=>{
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${DOC_DERIVED_INDEX_LOCK_NS}, hashtext(${id}))`);
        const [doc]=await tx.select().from(megaDocs).where(and(eq(megaDocs.id,id),
          isNotNull(megaDocs.deletedAt), action==="expire" ? lte(megaDocs.purgeAt,sql`now()`) : eq(megaDocs.authorId,actor!)
        )).for("update");
        if(!doc) {
          if(action==="expire")return false;
          throw new MegaNotFoundError("Document",id);
        }
        const match=and(eq(megaContent.containerType,megaContentContainerTypes.DOC),eq(megaContent.containerId,id));
        if(action==="restore"){
          const [body]=await tx.select().from(megaContent).where(match);
          if(!body)throw new MegaConflictError("Document content unavailable");
          await tx.update(megaDocs).set({title:title?.trim()??doc.title,deletedAt:null,purgeAt:null,
            updatedAt:new Date(),botWriteEpoch:doc.botWriteEpoch+1}).where(eq(megaDocs.id,id));
          await rebuildDerivedIndexesOnTx(tx,id,JSON.stringify(body.bodyJson));
        }else{
          const comments=tx.select({id:megaDocComments.id}).from(megaDocComments).where(eq(megaDocComments.docId,id));
          await tx.delete(megaContent).where(or(match,and(eq(megaContent.containerType,megaContentContainerTypes.DOC_COMMENT),inArray(megaContent.containerId,comments))));
          for(const table of [megaContentLinks,megaContentBlocks]){
            await tx.delete(table).where(or(
              and(eq(table.sourceType,megaContentContainerTypes.DOC),eq(table.sourceId,id)),
              and(eq(table.sourceType,megaContentContainerTypes.DOC_COMMENT),inArray(table.sourceId,comments))));
          }
          await tx.delete(megaDocs).where(eq(megaDocs.id,id));
        }
        return true;
      });
    }catch(error){
      if(isPgUniqueViolation(error))throw new MegaTitleConflictError(title??id);
      throw error;
    }
  }

  async function backfillSourceBlocks() {
    const sources = await database.selectDistinct({ id: megaContentLinks.sourceId })
      .from(megaContentLinks)
      .where(and(eq(megaContentLinks.sourceType, megaContentContainerTypes.DOC),
        isNull(megaContentLinks.sourceBlockId)));
    for (const { id } of sources) {
      await database.transaction(async tx => {
        await tx.execute(sql`SELECT pg_advisory_xact_lock(${DOC_DERIVED_INDEX_LOCK_NS}, hashtext(${id}))`);
        const [doc] = await tx.select({ body: megaContent.bodyJson }).from(megaContent)
          .innerJoin(megaDocs, eq(megaDocs.id, megaContent.containerId))
          .where(and(eq(megaContent.containerType, megaContentContainerTypes.DOC),
            eq(megaDocs.id, id), isNull(megaDocs.deletedAt)));
        if (doc && extractRefsWithSourceBlock(JSON.stringify(doc.body)).some(row => row.sourceBlockId))
          await rebuildDerivedIndexesOnTx(tx, id, JSON.stringify(doc.body));
      });
    }
  }

  async function expireTrash(){
    const rows=await database.select({id:megaDocs.id}).from(megaDocs)
      .where(and(isNotNull(megaDocs.deletedAt),lte(megaDocs.purgeAt,sql`now()`))).limit(100);
    for(const row of rows)await updateTrash(row.id,"expire");
  }

  async function shareDoc(id:string,actor:string|null|undefined,recipient:string) {
    await acl.assert(id,actor,"manage");
    return database.transaction(async tx=>{
      const [doc]=await tx.select().from(megaDocs).where(and(eq(megaDocs.id,id),isNull(megaDocs.deletedAt))).for("update");
      if(!doc)throw new MegaNotFoundError("Document",id);
      if(recipient===doc.authorId) throw new MegaBadRequestError("Already owner");
      const [person]=await tx.select({id:user.id}).from(user).where(eq(user.id,recipient));
      if(!person)throw new MegaNotFoundError("User",recipient);
      await tx.insert(megaDocCollaborators).values({id:newDocId("doc_collab"),docId:id,userId:recipient,
        role:megaDocCollaboratorRoles.EDITOR}).onConflictDoNothing();
      return {shared:true};
    });
  }

  async function registerDocView(id: string, actorUserId: string | null | undefined): Promise<Doc> {
    await acl.assert(id, actorUserId, "read");
    await database
      .update(megaDocs)
      .set({ viewCount: sql`${megaDocs.viewCount} + 1`, updatedAt: new Date() })
      .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)));
    return loadDoc(id, actorUserId);
  }

  async function importDrafts(pages: ArchivePage[], actor: string | null | undefined) {
    if (!actor) throw new MegaUnauthorizedError("A signed-in session is required");
    const map: CopyMap = new Map();
    const ready = pages.map((page) => {
      if (map.has(page.id)) throw new MegaBadRequestError("Duplicate page ID");
      validateDocTitle(page.title);
      const body = prepareWritableDocBody(page.body);
      validateDocBodyJson(body);
      const data = JSON.parse(body);
      try {
        map.set(page.id, { id: newDocId("doc"), blocks: copyIds(data.root.children) });
      } catch {
        throw new MegaBadRequestError("Invalid block IDs");
      }
      return { page, data };
    });
    return database.transaction(async (tx) => {
      const ids = [];
      for (const { page, data } of ready) {
        data.root.children = copyOutline(data.root.children, page.id, map, true);
        const id = map.get(page.id)!.id;
        await insertDoc(id, { title: page.title, body: JSON.stringify(data) }, actor, { tx });
        ids.push(id);
      }
      return { ids };
    });
  }

  async function sessionState(id: string, actor: string | null | undefined) {
    await acl.assert(id, actor, "read");
    const [row] = await database
      .select({
        title: megaDocs.title,
        epoch: megaDocs.botWriteEpoch,
        revision: megaDocs.bodyRevision,
      })
      .from(megaDocs)
      .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)))
      .limit(1);
    if (!row) throw new MegaNotFoundError("Document", id);
    return { ...row, canEdit: (await acl.canWrite(id, actor)).allow };
  }

  async function listIncomingMentions(id: string, actor: string | null | undefined) {
    const target = await getDoc(id, actor);
    const rows = await database
      .select({
        id: megaDocs.id,
        title: megaDocs.title,
        revision: megaDocs.bodyRevision,
        body: megaContent.bodyJson,
      })
      .from(megaDocs)
      .innerJoin(
        megaContent,
        and(
          eq(megaContent.containerType, megaContentContainerTypes.DOC),
          eq(megaContent.containerId, megaDocs.id),
        ),
      )
      .where(
        and(
          isNull(megaDocs.deletedAt),
          ne(megaDocs.id, id),
          sql`strpos(lower(${megaContent.bodyJson}::text),lower(${JSON.stringify(target.title).slice(1, -1)})) > 0`,
        ),
      )
      .orderBy(megaDocs.id);
    const sources = [];
    for (const row of rows) {
      if (row.id === target.id || !row.body || !(await acl.canRead(row.id, actor)).allow) continue;
      const { items } = documentMentions(JSON.stringify(row.body), target);
      if (items.length)
        sources.push({
          id: row.id,
          title: row.title,
          revision: row.revision,
          canEdit: (await acl.canWrite(row.id, actor)).allow,
          items,
        });
    }
    return { sources };
  }

  async function saveMentionEdit(
    id: string,
    input: SaveDocInput,
    actor: string | null | undefined,
  ) {
    await acl.assert(id, actor, "write");
    const lease = await acquireRoomLock(id);
    if (!lease.acquired)
      throw new MegaConflictError("Close the active source editor before linking");
    let committedEpoch: number | undefined;
    try {
      await saveDoc(
        id,
        {
          ...input,
          replaceExternalBody: true,
          beforeCommit: async (tx) => {
            if (input.beforeCommit && !(await input.beforeCommit(tx))) return false;
            return verifyRoomLock(id, lease.leaseId, 500);
          },
        },
        actor,
      );
      committedEpoch = (input.expectedBotWriteEpoch ?? 1) + 1;
    } finally {
      await releaseRoomLock(id, lease.leaseId, committedEpoch);
    }
  }

  async function linkMentions(
    targetId: string,
    input: { id: string; title: string; revision: number; keys: string[] },
    actor: string | null | undefined,
  ) {
    await acl.assert(input.id, actor, "write");
    const [source, target] = await Promise.all([getDoc(input.id, actor), getDoc(targetId, actor)]);
    if (
      source.id === targetId ||
      target.title !== input.title ||
      source.bodyRevision !== input.revision
    )
      throw new MegaConflictError("Mention preview is stale");
    const next = documentMentions(source.body, target, new Set(input.keys));
    if (!next.converted || next.converted !== input.keys.length)
      throw new MegaConflictError("Mention changed");
    await saveMentionEdit(
      input.id,
      {
        body: next.body,
        expectedBotWriteEpoch: source.botWriteEpoch,
        expectedBodyRevision: input.revision,
        beforeCommit: async (raw) => {
          const tx = raw as Database;
          const [live] = await tx
            .select({ title: megaDocs.title })
            .from(megaDocs)
            .where(and(eq(megaDocs.id, targetId), isNull(megaDocs.deletedAt)))
            .for("share");
          return (
            live?.title === target.title &&
            (await acl.canRead(targetId, actor)).allow &&
            (await acl.canWrite(source.id, actor)).allow
          );
        },
      },
      actor,
    );
    return {
      converted: next.converted,
      undo: {
        id: source.id,
        body: source.body,
        revision: input.revision + 1,
        epoch: (source.botWriteEpoch ?? 1) + 1,
      },
    };
  }

  async function undoMentions(
    input: { id: string; body: string; revision: number; epoch: number },
    actor: string | null | undefined,
  ) {
    await saveMentionEdit(
      input.id,
      {
        body: input.body,
        expectedBodyRevision: input.revision,
        expectedBotWriteEpoch: input.epoch,
        beforeCommit: async () => (await acl.canWrite(input.id, actor)).allow,
      },
      actor,
    );
    return { restored: true };
  }

  async function rebuildIndexes(id: string, actor: string | null | undefined) {
    await acl.assert(id, actor, "write");
    await database.transaction(async (tx) => {
      await tx.execute(
        sql`SELECT pg_advisory_xact_lock(${DOC_DERIVED_INDEX_LOCK_NS}, hashtext(${id}))`,
      );
      const doc = await loadDoc(id, actor, tx);
      await rebuildDerivedIndexesOnTx(tx, id, doc.body);
    });
    return { rebuilt: true };
  }

  return {
    ...docWorkspace(database, acl),
    importDrafts,
    listIncomingMentions,
    sessionState,
    linkMentions,
    undoMentions,
    rebuildIndexes,
    listDocs,
    getDoc,
    createDoc,
    createEmptyDoc,
    createFromTemplate,
    saveDoc,
    renameDoc,
    toggleDocStar,
    deleteDoc,
    listTrash,
    updateTrash,
    backfillSourceBlocks,
    expireTrash,
    shareDoc,
    registerDocView,
    listDocComments: (docId: string, actorUserId: string | null | undefined) =>
      listDocComments(database, acl, docId, actorUserId),
    addDocComment: (
      docId: string,
      body: string,
      actorUserId: string | null | undefined,
      bodyJson?: string,
      blockId?: string,
    ) => addDocComment(database, acl, docId, body, actorUserId, bodyJson, blockId),
  };
}

export type DocsService = ReturnType<typeof createDocsService>;
