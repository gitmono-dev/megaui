// megaui:libs/mega/services/links.ts@0ff3a9d
//
// Diff vs upstream (GC-03, registered on the EG-03 task card):
// - No `MEGA_DOCS_DATA_BACKEND=mock` branch / links-mock store (DEBT-04).
// - No `filterTitleIndexByAcl` default-open shim — ACL is fail-closed
//   (GC-07) via `createAclService`; `getTitleIndex` / backlinks only apply
//   doc-scoped ACL filtering (issue/CL ACL do not exist yet — EG-04/EG-05).
// - Backlink/title-index target existence and presentation read `mega_docs`
//   / `mega_issues` / `mega_cls` directly instead of dynamically importing
//   sibling `issues.ts` / `cls.ts` services (which do not exist in this
//   package yet) — this avoids the upstream `await import()` cycle-break
//   entirely by depending only on `Database` + injected callbacks.
// - `resolveOrCreateDoc` takes the doc-creation capability as a parameter
//   (`createEmptyDoc`) instead of importing `./docs` — same reasoning.
// - Single PG dialect (ADR-ARCH-02): no sqlite/d1 transaction branch.
import { and, eq, isNotNull, isNull, or, sql } from "drizzle-orm";
import {
  megaClLinks,
  megaCls,
  megaClPublicIds,
  megaClComments,
  megaContentContainerTypes,
  megaContentLinks,
  megaContentLinkTargetKinds,
  megaDocComments,
  megaDocs,
  megaIssueComments,
  megaIssues,
  user,
  type Database,
} from "@megaui/database";
import {
  buildTitleIndex,
  isCLPublicId,
  isLegacyCLNumber,
  searchTitleIndex,
  type TitleIndexCLInput,
  type TitleIndexEntry,
} from "@megaui/core";
import { parseRoamEmbed } from "@megaui/content";
import { MegaBadRequestError, MegaConflictError, MegaNotFoundError, MegaTitleConflictError } from "../../errors";
import type { AclService } from "../acl";
import { matchesCLPublicId } from "../cls/public-id";
import { resolvePublicProfiles } from "../public-profile";
import { isRootBlockType } from "./body-format";
import { listBlockAncestorPaths, listBlocksForDoc, type BlockAncestorPathKey, type BlocksRepo } from "./blocks";
import type { BacklinkItem, BacklinkTargetKind, ResolveOrCreateResult, UnlinkedItem } from "./types";

const CONTEXT_SUMMARY_MAX = 120;
const LINKABLE_KINDS = new Set<string>([
  megaContentLinkTargetKinds.DOC,
  megaContentLinkTargetKinds.ISSUE,
  megaContentLinkTargetKinds.CL,
  megaContentLinkTargetKinds.BLOCK,
]);

export type ExtractedContentLink = {
  targetKind: (typeof megaContentLinkTargetKinds)[keyof typeof megaContentLinkTargetKinds];
  targetId: string;
  contextSummary: string;
};

type ExtractedContentLinkWithSourceBlock = ExtractedContentLink & {
  sourceBlockId: string | null;
};

type LexicalWalkNode = {
  type?: string;
  text?: string;
  targetDocId?: string;
  label?: string;
  blockId?: string;
  ref?: {
    kind?: string;
    targetTitle?: string;
    targetId?: string;
  };
  blockRef?: {
    targetDocId?: string;
    targetBlockId?: string;
    label?: string;
    sourcePath?: string;
    status?: string;
  };
  embed?: {
    targetDocId?: string;
    targetBlockId?: string;
  };
  children?: LexicalWalkNode[];
};

function collectPlainText(node: LexicalWalkNode, scope: "block" | "document"): string {
  if (typeof node.text === "string") return node.text;
  if (node.type === "mega-ref" && typeof node.ref?.targetTitle === "string") {
    return node.ref.targetTitle;
  }
  return (node.children ?? [])
    .filter((child) => scope === "document" || !isRootBlockType(child.type))
    .map((child) => collectPlainText(child, scope))
    .join("");
}

function truncateSummary(text: string): string {
  return text.replace(/\s+/g, " ").trim().slice(0, CONTEXT_SUMMARY_MAX);
}

function isLinkableKind(kind: string | undefined): kind is ExtractedContentLink["targetKind"] {
  return Boolean(kind && LINKABLE_KINDS.has(kind));
}

const BLOCK_TARGET_ID_SEPARATOR = ":";

/**
 * `mega_content_links.target_id` is a single text column with no dedicated
 * "target doc" column, so a bare `blockId` alone is not a stable identity —
 * the same `blockId` string can exist on two different docs, which used to
 * make `listDocBacklinks` attribute a backlink to the wrong document (P1).
 * BLOCK targets are persisted as `${targetDocId}${BLOCK_TARGET_ID_SEPARATOR}${targetBlockId}`;
 * decode with `decodeBlockTargetId`. Least-invasive fix given the existing
 * schema — see EG-03 ER-05 review.
 */
export function encodeBlockTargetId(targetDocId: string, targetBlockId: string): string {
  return `${targetDocId}${BLOCK_TARGET_ID_SEPARATOR}${targetBlockId}`;
}

export function decodeBlockTargetId(encoded: string): { targetDocId: string; targetBlockId: string } | null {
  const index = encoded.indexOf(BLOCK_TARGET_ID_SEPARATOR);
  if (index <= 0 || index === encoded.length - 1) return null;
  return { targetDocId: encoded.slice(0, index), targetBlockId: encoded.slice(index + 1) };
}

function extractRefsWithSourceBlock(editorStateJSON: string): ExtractedContentLinkWithSourceBlock[] {
  let root: LexicalWalkNode;
  try {
    const parsed = JSON.parse(editorStateJSON) as { root?: LexicalWalkNode };
    root = parsed.root ?? {};
  } catch {
    return [];
  }

  const out: ExtractedContentLinkWithSourceBlock[] = [];

  const walk = (
    node: LexicalWalkNode,
    blockSummary: string | null,
    sourceBlockId: string | null,
  ): void => {
    if (node.type === "mega-block") {
      const summary = truncateSummary(collectPlainText(node, "block"));
      const nextSourceBlockId =
        typeof node.blockId === "string" && node.blockId.length > 0 ? node.blockId : null;
      for (const child of node.children ?? []) {
        walk(child, summary || null, nextSourceBlockId);
      }
      return;
    }

    if (node.type === "mega-ref" && node.ref?.targetId && isLinkableKind(node.ref.kind)) {
      // `kind: "block"` on mega-ref has no owning docId, so it cannot be
      // stored as an encoded `${docId}:${blockId}` identity. Clients must
      // use `mega-block-ref` (validated on write); skip legacy bare forms.
      if (node.ref.kind !== megaContentLinkTargetKinds.BLOCK) {
        out.push({
          targetKind: node.ref.kind,
          targetId: node.ref.targetId,
          contextSummary: blockSummary ?? truncateSummary(node.ref.targetTitle ?? node.ref.targetId),
          sourceBlockId,
        });
      }
    }

    if (
      node.type === "mega-block-ref" &&
      node.blockRef?.targetBlockId &&
      node.blockRef.targetDocId &&
      (!node.blockRef.status || node.blockRef.status === "ok")
    ) {
      out.push({
        targetKind: megaContentLinkTargetKinds.BLOCK,
        targetId: encodeBlockTargetId(node.blockRef.targetDocId, node.blockRef.targetBlockId),
        contextSummary:
          blockSummary ??
          truncateSummary(node.blockRef.label ?? node.blockRef.sourcePath ?? node.blockRef.targetBlockId),
        sourceBlockId,
      });
    }

    const embed = node.type === "mega-embed" && node.text && node.targetDocId
      ? parseRoamEmbed(node.text, node.targetDocId, node.label) : node.embed;
    if (node.type === "mega-embed" && embed?.targetDocId && embed.targetBlockId) {
      out.push({
        targetKind: megaContentLinkTargetKinds.BLOCK,
        targetId: encodeBlockTargetId(embed.targetDocId, embed.targetBlockId),
        contextSummary: blockSummary ?? embed.targetBlockId,
        sourceBlockId,
      });
    }

    for (const child of node.children ?? []) walk(child, blockSummary, sourceBlockId);
  };

  walk(root, null, null);

  return out
    .slice()
    .sort(
      (left, right) =>
        left.targetKind.localeCompare(right.targetKind) ||
        left.targetId.localeCompare(right.targetId) ||
        left.contextSummary.localeCompare(right.contextSummary),
    );
}

function toPublicExtractedLink(row: ExtractedContentLinkWithSourceBlock): ExtractedContentLink {
  return {
    targetKind: row.targetKind,
    targetId: row.targetId,
    contextSummary: row.contextSummary,
  };
}

/**
 * Headless walk of Lexical EditorState JSON collecting resolved mega-ref /
 * mega-block-ref nodes. Unresolved refs (missing targetId) are skipped —
 * they are not indexed until `resolveOrCreateDoc`.
 */
export function extractRefsFromEditorState(editorStateJSON: string): ExtractedContentLink[] {
  return extractRefsWithSourceBlock(editorStateJSON).map(toPublicExtractedLink);
}

function stableLinkId(sourceType: string, sourceId: string, row: ExtractedContentLink, index: number): string {
  return `lnk_${sourceType}_${sourceId}_${index}_${row.targetKind}_${row.targetId}`;
}

export interface LinkTargetRow {
  sourceType: string;
  sourceId: string;
  contextSummary: string | null;
  createdAt: Date;
}

export interface LinkSourceRow {
  targetKind: string;
  targetId: string;
  contextSummary: string | null;
}

export interface LinksRepo {
  rebuildForSource(sourceType: string, sourceId: string, bodyJson: string): Promise<ExtractedContentLink[]>;
  listByTarget(targetKind: string, targetId: string): Promise<LinkTargetRow[]>;
  listBySource(sourceType: string, sourceId: string): Promise<LinkSourceRow[]>;
  deleteForSource(sourceType: string, sourceId: string): Promise<void>;
}

/**
 * Delete+insert link rows for one source on an already-open transaction.
 * Used by `createLinksRepo.rebuildForSource` and by docs' serialized
 * derived-index rebuild (advisory-locked with blocks in one tx).
 */
export async function replaceLinksForSourceOnTx(
  tx: Database,
  sourceType: string,
  sourceId: string,
  bodyJson: string,
): Promise<ExtractedContentLink[]> {
  const extractedWithSourceBlock = extractRefsWithSourceBlock(bodyJson);
  await tx
    .delete(megaContentLinks)
    .where(and(eq(megaContentLinks.sourceType, sourceType), eq(megaContentLinks.sourceId, sourceId)));

  const isDocSource = sourceType === megaContentContainerTypes.DOC;
  if (extractedWithSourceBlock.length > 0) {
    const now = new Date();
    await tx.insert(megaContentLinks).values(
      extractedWithSourceBlock.map((row, index) => ({
        id: stableLinkId(sourceType, sourceId, row, index),
        sourceType,
        sourceId,
        sourceBlockId: isDocSource ? row.sourceBlockId : null,
        targetKind: row.targetKind,
        targetId: row.targetId,
        contextSummary: row.contextSummary,
        createdAt: now,
      })),
    );
  }
  return extractedWithSourceBlock.map(toPublicExtractedLink);
}

const ANCESTOR_BATCH_SIZE = 200;

/**
 * Module-private association between a pure 4-key `LinkTargetRow` returned by
 * the default `createLinksRepo(database).listByTarget` and its `source_block_id`
 * column fetched in the same single SQL query (RN-43).
 */
const rowSourceBlockIds = new WeakMap<LinkTargetRow, string | null>();

/**
 * GC-08 / ADR-CE-05: delete+insert link rows for one source container from
 * its body_json, run in its own transaction after the owning content write
 * commits (see `docs.ts` `afterDocBodyWrite`).
 */
export function createLinksRepo(database: Database): LinksRepo {
  return {
    async rebuildForSource(sourceType, sourceId, bodyJson) {
      return database.transaction(async (tx) => replaceLinksForSourceOnTx(tx, sourceType, sourceId, bodyJson));
    },

    async listByTarget(targetKind, targetId) {
      const rows = await database
        .select({
          sourceType: megaContentLinks.sourceType,
          sourceId: megaContentLinks.sourceId,
          contextSummary: megaContentLinks.contextSummary,
          createdAt: megaContentLinks.createdAt,
          sourceBlockId: megaContentLinks.sourceBlockId,
        })
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.targetKind, targetKind), eq(megaContentLinks.targetId, targetId)));

      return rows.map((row) => {
        const publicRow: LinkTargetRow = {
          sourceType: row.sourceType,
          sourceId: row.sourceId,
          contextSummary: row.contextSummary,
          createdAt: row.createdAt,
        };
        rowSourceBlockIds.set(publicRow, row.sourceBlockId ?? null);
        return publicRow;
      });
    },

    async listBySource(sourceType, sourceId) {
      return database
        .select({
          targetKind: megaContentLinks.targetKind,
          targetId: megaContentLinks.targetId,
          contextSummary: megaContentLinks.contextSummary,
        })
        .from(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, sourceType), eq(megaContentLinks.sourceId, sourceId)));
    },

    async deleteForSource(sourceType, sourceId) {
      await database
        .delete(megaContentLinks)
        .where(and(eq(megaContentLinks.sourceType, sourceType), eq(megaContentLinks.sourceId, sourceId)));
    },
  };
}

export async function rebuildDocLinks(
  repo: LinksRepo,
  docId: string,
  bodyJson: string,
): Promise<ExtractedContentLink[]> {
  return repo.rebuildForSource(megaContentContainerTypes.DOC, docId, bodyJson);
}

export async function deleteLinksForDoc(repo: LinksRepo, docId: string): Promise<void> {
  await repo.deleteForSource(megaContentContainerTypes.DOC, docId);
}

export type DocumentCLRow = {
  id: string;
  number: number;
  title: string;
  link: string | null;
  publicId: string;
  legacyPublicId: string | null;
  underscorePublicId: string | null;
};

export interface TitleIndexOptions {
  liveCls?: readonly TitleIndexCLInput[];
}

function mapJoinedDocumentCL(row: {
  localId: string | null;
  number: number;
  localTitle: string | null;
  localLink: string | null;
  liveLink: string | null;
  publicId: string;
  legacyPublicId: string | null;
  underscorePublicId: string | null;
}): DocumentCLRow {
  const link = row.liveLink ?? row.localLink ?? null;
  return {
    id: row.localId ?? (link ? `cl_m2_${link}` : String(row.number)),
    number: row.number,
    title: row.localTitle ?? (link ? `!${link}` : `CL #${row.number}`),
    link,
    publicId: row.publicId,
    legacyPublicId: row.legacyPublicId,
    underscorePublicId: row.underscorePublicId,
  };
}

function baseDocumentCLsQuery(database: Database) {
  return database
    .select({
      localId: megaCls.id,
      number: megaClPublicIds.number,
      localTitle: megaCls.title,
      localLink: megaCls.link,
      liveLink: megaClLinks.link,
      publicId: megaClPublicIds.publicId,
      legacyPublicId: megaClPublicIds.legacyPublicId,
      underscorePublicId: megaClPublicIds.underscorePublicId,
    })
    .from(megaClPublicIds)
    .leftJoin(megaCls, eq(megaCls.number, megaClPublicIds.number))
    .leftJoin(megaClLinks, eq(megaClLinks.number, megaClPublicIds.number));
}

/** CLs with locally stored content or live mega2 mappings, indexed by the workspace public IDs. */
export async function selectDocumentCLs(database: Database): Promise<DocumentCLRow[]> {
  const rows = await baseDocumentCLsQuery(database)
    .where(or(isNotNull(megaCls.id), isNotNull(megaClLinks.link)));
  return rows.map(mapJoinedDocumentCL);
}

/** All addresses that may be stored in a document or its derived link index. */
export function documentCLReferences(cl: {
  id: string;
  number: number;
  link?: string | null;
  publicId: string;
  legacyPublicId: string | null;
  underscorePublicId: string | null;
}): string[] {
  const refs = [cl.publicId, String(cl.number), cl.id];
  if (cl.link) {
    refs.push(cl.link, `cl_m2_${cl.link}`);
  }
  if (cl.legacyPublicId) refs.push(cl.legacyPublicId);
  if (cl.underscorePublicId) refs.push(cl.underscorePublicId);
  return [...new Set(refs)];
}

async function findDocumentCL(database: Database, ref: string): Promise<DocumentCLRow | undefined> {
  const trimmed = ref.trim().replace(/^!/, "");
  if (!trimmed) return undefined;
  const linkFromProjectedId =
    trimmed.startsWith("cl_m2_") && trimmed.length > "cl_m2_".length
      ? trimmed.slice("cl_m2_".length)
      : null;
  const [row] = await baseDocumentCLsQuery(database)
    .where(and(
      or(isNotNull(megaCls.id), isNotNull(megaClLinks.link)),
      or(
        matchesCLPublicId(trimmed),
        eq(megaCls.id, trimmed),
        eq(megaCls.link, trimmed),
        eq(megaClLinks.link, trimmed),
        linkFromProjectedId
          ? or(eq(megaCls.link, linkFromProjectedId), eq(megaClLinks.link, linkFromProjectedId))
          : undefined,
        isLegacyCLNumber(trimmed) ? eq(megaClPublicIds.number, Number(trimmed)) : undefined,
      ),
    ))
    .limit(1);
  return row ? mapJoinedDocumentCL(row) : undefined;
}

/**
 * GET title index — doc + issue + CL titles (no soft-deleted docs), read
 * directly off domain tables (plus optional live mega2 CL overrides). Doc
 * entries are filtered fail-closed against the actor's ACL read grant;
 * issue/CL ACL do not exist yet (EG-04/EG-05).
 */
async function readTitleIndex(
  database: Database,
  acl: AclService,
  actorUserId: string | null | undefined,
  options?: TitleIndexOptions,
) {
  const docRows = await database
    .select({ id: megaDocs.id, title: megaDocs.title })
    .from(megaDocs)
    .where(isNull(megaDocs.deletedAt));
  const readableDocs = await Promise.all(
    docRows.map(async (doc) => ((await acl.canRead(doc.id, actorUserId)).allow ? doc : null)),
  );
  const issueRows = await database
    .select({ number: megaIssues.number, publicId: megaIssues.publicId, title: megaIssues.title })
    .from(megaIssues);
  const clRows = await selectDocumentCLs(database);
  const dbClByPublicId = new Map(clRows.map((cl) => [cl.publicId, cl]));
  const clsForIndex: TitleIndexCLInput[] = options?.liveCls
    ? options.liveCls.map((live) => {
        const dbCl = dbClByPublicId.get(live.publicId);
        return {
          ...live,
          number: live.number ?? dbCl?.number,
          link: live.link ?? dbCl?.link,
          legacyPublicId: live.legacyPublicId ?? dbCl?.legacyPublicId,
          underscorePublicId: live.underscorePublicId ?? dbCl?.underscorePublicId,
        };
      })
    : clRows;
  const userRows = actorUserId
    ? await database
        .select({ id: user.id })
        .from(user)
        .where(sql`${user.banned} IS NOT TRUE`)
    : [];
  const profiles = userRows.length > 0
    ? await resolvePublicProfiles(database, userRows.map((row) => row.id))
    : new Map();
  const users = [...profiles.values()].map((profile) => ({
    username: profile.username,
    displayName: profile.displayName,
  }));

  const entries = buildTitleIndex({
    docs: readableDocs.filter((doc): doc is { id: string; title: string } => doc !== null),
    issues: issueRows,
    cls: clsForIndex,
    users,
  });
  return { entries, clRows };
}

export async function getTitleIndex(
  database: Database,
  acl: AclService,
  actorUserId: string | null | undefined,
  options?: TitleIndexOptions,
): Promise<TitleIndexEntry[]> {
  return (await readTitleIndex(database, acl, actorUserId, options)).entries;
}

export async function searchDocTitleIndex(
  database: Database,
  acl: AclService,
  actorUserId: string | null | undefined,
  query: string,
  limit = 8,
): Promise<TitleIndexEntry[]> {
  const index = await getTitleIndex(database, acl, actorUserId);
  return searchTitleIndex(index, query, limit);
}

export interface CreateEmptyDoc {
  (input: { title: string }, actorUserId: string): Promise<{ id: string; title: string; body: string }>;
}

/**
 * CE-41 wikilink resolve-or-create: find a live doc by title, or create it.
 * A live doc matching `title` is returned as "existing" when the signed-in
 * actor can read it under the workspace-default document policy.
 */
export async function resolveOrCreateDoc(
  database: Database,
  _linksRepo: LinksRepo,
  acl: AclService,
  createEmptyDoc: CreateEmptyDoc,
  titleInput: string,
  actorUserId: string,
): Promise<ResolveOrCreateResult> {
  const title = titleInput.trim();
  if (!title) throw new MegaBadRequestError("Document title is required");

  const lookupExisting = async (): Promise<ResolveOrCreateResult | null> => {
    const [hit] = await database
      .select({ id: megaDocs.id, title: megaDocs.title })
      .from(megaDocs)
      .where(and(eq(megaDocs.title, title), isNull(megaDocs.deletedAt)))
      .limit(1);
    if (!hit) return null;
    if (!(await acl.canRead(hit.id, actorUserId)).allow) return null;
    return { targetId: hit.id, title: hit.title, created: false };
  };

  const existing = await lookupExisting();
  if (existing) return existing;

  try {
    const created = await createEmptyDoc({ title }, actorUserId);
    // createDoc (and any injectee that mirrors it) rebuilds derived indexes
    // under the per-doc advisory lock — do not call rebuildDocLinks here with
    // the returned snapshot, or a concurrent body save can lose newer links.
    return { targetId: created.id, title: created.title, created: true };
  } catch (error) {
    // Concurrent create lost the title-unique race — return the winner when
    // the signed-in actor can read it, otherwise surface a generic conflict.
    if (error instanceof MegaTitleConflictError) {
      const winner = await lookupExisting();
      if (winner) return winner;
      throw new MegaConflictError("Unable to create document");
    }
    throw error;
  }
}

async function resolveSourcePresentation(
  database: Database,
  sourceType: string,
  sourceId: string,
): Promise<{ sourceTitle: string; href: string }> {
  switch (sourceType) {
    case megaContentContainerTypes.DOC: {
      const [doc] = await database
        .select({ id: megaDocs.id, title: megaDocs.title })
        .from(megaDocs)
        .where(eq(megaDocs.id, sourceId))
        .limit(1);
      return doc
        ? { sourceTitle: doc.title, href: `/docs/${encodeURIComponent(doc.id)}` }
        : { sourceTitle: sourceId, href: `/docs/${encodeURIComponent(sourceId)}` };
    }
    case megaContentContainerTypes.ISSUE: {
      const [issue] = await database
        .select({ number: megaIssues.number, title: megaIssues.title })
        .from(megaIssues)
        .where(or(
          eq(megaIssues.id, sourceId),
          isCLPublicId(sourceId) ? eq(megaIssues.publicId, sourceId) : undefined,
          isLegacyCLNumber(sourceId) ? eq(megaIssues.number, Number(sourceId)) : undefined,
        ))
        .limit(1);
      return issue
        ? { sourceTitle: issue.title, href: `/issues/${issue.number}` }
        : { sourceTitle: sourceId, href: "/issues" };
    }
    case megaContentContainerTypes.CL: {
      const cl = await findDocumentCL(database, sourceId);
      return cl
        ? { sourceTitle: cl.title, href: `/cls/${cl.publicId}` }
        : { sourceTitle: sourceId, href: "/cls" };
    }
    case megaContentContainerTypes.ISSUE_COMMENT: {
      const [comment] = await database
        .select({ issueNumber: megaIssueComments.issueNumber })
        .from(megaIssueComments)
        .where(eq(megaIssueComments.id, sourceId))
        .limit(1);
      if (!comment) return { sourceTitle: sourceId, href: "/issues" };
      const [issue] = await database
        .select({ title: megaIssues.title })
        .from(megaIssues)
        .where(eq(megaIssues.number, comment.issueNumber))
        .limit(1);
      const href = `/issues/${comment.issueNumber}#comment-${encodeURIComponent(sourceId)}`;
      return { sourceTitle: issue?.title ?? `#${comment.issueNumber}`, href };
    }
    case megaContentContainerTypes.CL_COMMENT: {
      const [comment] = await database
        .select({ clNumber: megaClComments.clNumber })
        .from(megaClComments)
        .where(eq(megaClComments.id, sourceId))
        .limit(1);
      if (comment) {
        const cl = await findDocumentCL(database, String(comment.clNumber));
        return cl
          ? { sourceTitle: cl.title, href: `/cls/${cl.publicId}#comment-${encodeURIComponent(sourceId)}` }
          : { sourceTitle: sourceId, href: "/cls" };
      }
      const colonIndex = sourceId.indexOf(":");
      if (colonIndex > 0 && colonIndex < sourceId.length - 1) {
        const clRef = sourceId.slice(0, colonIndex);
        const commentId = sourceId.slice(colonIndex + 1);
        const cl = await findDocumentCL(database, clRef);
        if (cl) {
          return { sourceTitle: cl.title, href: `/cls/${cl.publicId}#comment-${encodeURIComponent(commentId)}` };
        }
      }
      return { sourceTitle: sourceId, href: "/cls" };
    }
    case megaContentContainerTypes.DOC_COMMENT: {
      const [comment] = await database
        .select({ docId: megaDocComments.docId })
        .from(megaDocComments)
        .where(eq(megaDocComments.id, sourceId))
        .limit(1);
      if (!comment) return { sourceTitle: sourceId, href: "/docs" };
      const [doc] = await database
        .select({ title: megaDocs.title })
        .from(megaDocs)
        .where(eq(megaDocs.id, comment.docId))
        .limit(1);
      const href = `/docs/${encodeURIComponent(comment.docId)}#comment-${encodeURIComponent(sourceId)}`;
      return { sourceTitle: doc?.title ?? comment.docId, href };
    }
    default:
      return { sourceTitle: sourceId, href: "/docs" };
  }
}

type BacklinkRow = LinkTargetRow & { targetBlockId?: string; targetBlockSummary?: string };

async function backlinkTargetIds(
  database: Database,
  kind: BacklinkTargetKind,
  id: string,
): Promise<string[]> {
  switch (kind) {
    case "doc": {
      const [row] = await database
        .select({ id: megaDocs.id })
        .from(megaDocs)
        .where(and(eq(megaDocs.id, id), isNull(megaDocs.deletedAt)))
        .limit(1);
      if (!row) throw new MegaNotFoundError("Document", id);
      return [id];
    }
    case "issue": {
      const trimmed = id.trim().replace(/^#/, "");
      const [row] = trimmed
        ? await database
            .select({ id: megaIssues.id, number: megaIssues.number, publicId: megaIssues.publicId })
            .from(megaIssues)
            .where(or(
              isLegacyCLNumber(trimmed) ? eq(megaIssues.number, Number(trimmed)) : undefined,
              isCLPublicId(trimmed) ? eq(megaIssues.publicId, trimmed) : undefined,
              eq(megaIssues.id, trimmed),
            ))
            .limit(1)
        : [];
      if (!row) throw new MegaNotFoundError("Issue", id);
      return [...new Set([String(row.number), row.publicId, row.id])];
    }
    case "cl": {
      const cl = await findDocumentCL(database, id);
      if (!cl) throw new MegaNotFoundError("CL", id);
      return documentCLReferences(cl);
    }
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

function targetKindFor(kind: BacklinkTargetKind): ExtractedContentLink["targetKind"] {
  switch (kind) {
    case "doc":
      return megaContentLinkTargetKinds.DOC;
    case "issue":
      return megaContentLinkTargetKinds.ISSUE;
    case "cl":
      return megaContentLinkTargetKinds.CL;
    default: {
      const _exhaustive: never = kind;
      return _exhaustive;
    }
  }
}

async function presentBacklinks(database: Database, rows: readonly BacklinkRow[]): Promise<{ items: BacklinkItem[] }> {
  const uniqueKeys: BlockAncestorPathKey[] = [];
  const keySet = new Set<string>();
  const makeCompositeKey = (sourceId: string, sourceBlockId: string): string =>
    `${sourceId}\0${sourceBlockId}`;

  for (const row of rows) {
    if (row.sourceType !== megaContentContainerTypes.DOC) continue;
    const sourceBlockId = rowSourceBlockIds.get(row);
    if (!sourceBlockId) continue;
    const composite = makeCompositeKey(row.sourceId, sourceBlockId);
    if (!keySet.has(composite)) {
      keySet.add(composite);
      uniqueKeys.push({
        sourceType: megaContentContainerTypes.DOC,
        sourceId: row.sourceId,
        blockId: sourceBlockId,
      });
    }
  }

  const ancestorPathsByKey = new Map<string, string[] | null>();
  for (let offset = 0; offset < uniqueKeys.length; offset += ANCESTOR_BATCH_SIZE) {
    const batch = uniqueKeys.slice(offset, offset + ANCESTOR_BATCH_SIZE);
    const paths = await listBlockAncestorPaths(database, batch);
    for (let i = 0; i < batch.length; i += 1) {
      const key = batch[i]!;
      ancestorPathsByKey.set(makeCompositeKey(key.sourceId, key.blockId), paths[i] ?? null);
    }
  }

  const items: BacklinkItem[] = [];
  for (const row of rows) {
    const presentation = await resolveSourcePresentation(database, row.sourceType, row.sourceId);
    const item: BacklinkItem = {
      sourceType: row.sourceType,
      sourceId: row.sourceId,
      sourceTitle: presentation.sourceTitle,
      contextSummary: row.contextSummary,
      createdAt: row.createdAt.toISOString(),
      href: presentation.href,
      targetBlockId: row.targetBlockId,
      targetBlockSummary: row.targetBlockSummary,
    };
    if (row.sourceType === megaContentContainerTypes.DOC) {
      const sourceBlockId = rowSourceBlockIds.get(row);
      if (sourceBlockId) {
        const path = ancestorPathsByKey.get(makeCompositeKey(row.sourceId, sourceBlockId));
        if (path !== null && path !== undefined) {
          item.sourceBlockId = sourceBlockId;
          item.sourcePath = [...path];
          item.href = `/docs/${encodeURIComponent(row.sourceId)}?block=${encodeURIComponent(sourceBlockId)}`;
        }
      }
    }
    items.push(item);
  }
  return { items };
}

/**
 * P1 fix: backlink source rows attached to a doc (`sourceType === "doc"`)
 * are ACL-filtered fail-closed against the actor's read grant before being
 * presented — a private source doc must not leak its title/existence via
 * someone else's backlinks list. Issue/CL sources stay unfiltered (no ACL
 * model for those domains yet — EG-04/EG-05, registered omission).
 */
async function filterReadableSources<T extends { sourceType: string; sourceId: string }>(
  database: Database,
  acl: AclService,
  actorUserId: string | null | undefined,
  rows: readonly T[],
): Promise<T[]> {
  const out: T[] = [];
  const readableDocs = new Map<string, boolean>();
  const canReadDoc = async (docId: string): Promise<boolean> => {
    const cached = readableDocs.get(docId);
    if (cached !== undefined) return cached;
    const [liveDoc] = await database
      .select({ id: megaDocs.id })
      .from(megaDocs)
      .where(and(eq(megaDocs.id, docId), isNull(megaDocs.deletedAt)))
      .limit(1);
    if (!liveDoc) {
      readableDocs.set(docId, false);
      return false;
    }
    let allowed: boolean;
    try {
      allowed = (await acl.canRead(docId, actorUserId)).allow;
    } catch (error) {
      if (!(error instanceof MegaNotFoundError)) throw error;
      // A source can disappear between link-index lookup and permission check.
      allowed = false;
    }
    readableDocs.set(docId, allowed);
    return allowed;
  };
  for (const row of rows) {
    if (row.sourceType === megaContentContainerTypes.DOC) {
      if (await canReadDoc(row.sourceId)) out.push(row);
      continue;
    }
    if (row.sourceType === megaContentContainerTypes.DOC_COMMENT) {
      // Doc comments inherit the parent document's ACL — never surface a
      // private doc's title/comment URL via an issue/CL backlinks list.
      const [comment] = await database
        .select({ docId: megaDocComments.docId })
        .from(megaDocComments)
        .where(eq(megaDocComments.id, row.sourceId))
        .limit(1);
      if (comment && await canReadDoc(comment.docId)) out.push(row);
      continue;
    }
    // Issue/CL sources stay unfiltered (no ACL model yet — EG-04/EG-05).
    out.push(row);
  }
  return out;
}

/** Count only readable references to one block; hidden source docs never affect the visible number. */
export async function countReadableBlockReferences(
  database: Database,
  linksRepo: LinksRepo,
  acl: AclService,
  docId: string,
  blockId: string,
  actorUserId: string | null | undefined,
): Promise<number> {
  await acl.assert(docId, actorUserId, "read");
  const rows = await linksRepo.listByTarget(megaContentLinkTargetKinds.BLOCK, encodeBlockTargetId(docId, blockId));
  return (await filterReadableSources(database, acl, actorUserId, rows)).length;
}

/** General backlinks lookup for document, issue, and CL targets. */
export async function listBacklinks(
  database: Database,
  linksRepo: LinksRepo,
  blocksRepo: BlocksRepo,
  acl: AclService,
  kind: BacklinkTargetKind,
  id: string,
  actorUserId: string | null | undefined,
): Promise<{ items: BacklinkItem[] }> {
  if (kind === "doc") {
    return listDocBacklinks(database, linksRepo, blocksRepo, acl, id, actorUserId);
  }
  const ids = await backlinkTargetIds(database, kind, id);
  const rows = (await Promise.all(ids.map(ref => linksRepo.listByTarget(targetKindFor(kind), ref)))).flat();
  const readableRows = await filterReadableSources(database, acl, actorUserId, rows);
  return presentBacklinks(database, readableRows);
}

/**
 * Page- and block-scoped backlinks for a document. Always asserts the actor
 * can read `docId` — there is no public ACL-bypass flag (a prior
 * `targetAlreadyChecked` shortcut was removed after ER-05: callers could
 * pass `true` and read private-target relationships).
 */
export async function listDocBacklinks(
  database: Database,
  linksRepo: LinksRepo,
  blocksRepo: BlocksRepo,
  acl: AclService,
  docId: string,
  actorUserId: string | null | undefined,
): Promise<{ items: BacklinkItem[] }> {
  await backlinkTargetIds(database, "doc", docId);
  await acl.assert(docId, actorUserId, "read");
  const docLinkRows = await linksRepo.listByTarget(megaContentLinkTargetKinds.DOC, docId);

  const ownedBlocks = await listBlocksForDoc(blocksRepo, docId);
  const summaryById = new Map(ownedBlocks.map((row) => [row.blockId, row.textSummary ?? ""]));

  const blockLinkRows: BacklinkRow[] = [];
  for (const blockId of ownedBlocks.map((row) => row.blockId)) {
    // Query using the encoded `${docId}:${blockId}` identity (see
    // `encodeBlockTargetId`) so a same-named blockId on a different doc
    // never surfaces here.
    const rows = await linksRepo.listByTarget(megaContentLinkTargetKinds.BLOCK, encodeBlockTargetId(docId, blockId));
    for (const row of rows) {
      const blockRow: BacklinkRow = {
        ...row,
        targetBlockId: blockId,
        targetBlockSummary: summaryById.get(blockId),
      };
      const sourceBlockId = rowSourceBlockIds.get(row);
      if (sourceBlockId !== undefined) {
        rowSourceBlockIds.set(blockRow, sourceBlockId);
      }
      blockLinkRows.push(blockRow);
    }
  }

  const readableRows = await filterReadableSources(database, acl, actorUserId, [...docLinkRows, ...blockLinkRows]);
  return presentBacklinks(database, readableRows);
}

function bodyPlainText(editorStateJSON: string): string {
  try {
    const parsed = JSON.parse(editorStateJSON) as { root?: LexicalWalkNode };
    return collectPlainText(parsed.root ?? {}, "document").toLowerCase();
  } catch {
    return "";
  }
}

/** CE-42: entities mentioned in a doc's plain text but not yet `[[linked]]`. */
export async function listDocUnlinked(
  database: Database,
  acl: AclService,
  docBody: string,
  docId: string,
  actorUserId: string | null | undefined,
  options?: TitleIndexOptions,
): Promise<{ items: UnlinkedItem[] }> {
  const plain = bodyPlainText(docBody);
  const { entries, clRows } = await readTitleIndex(database, acl, actorUserId, options);
  const clAliases = new Map<string, string>();
  for (const cl of clRows) {
    for (const ref of documentCLReferences(cl)) clAliases.set(ref, cl.publicId);
  }
  if (options?.liveCls) {
    for (const live of options.liveCls) {
      clAliases.set(live.publicId, live.publicId);
      if (live.number !== undefined) clAliases.set(String(live.number), live.publicId);
      if (live.link) {
        clAliases.set(live.link, live.publicId);
        clAliases.set(`cl_m2_${live.link}`, live.publicId);
      }
    }
  }

  const linkedTargetIds = new Set<string>();
  for (const ref of extractRefsFromEditorState(docBody)) {
    const id = ref.targetKind === "cl" ? clAliases.get(ref.targetId) ?? ref.targetId : ref.targetId;
    linkedTargetIds.add(`${ref.targetKind}:${id}`);
  }

  const items: UnlinkedItem[] = [];
  for (const entry of entries) {
    if (entry.kind === "user") continue;
    if (entry.kind === "doc" && entry.targetId === docId) continue;
    const key = `${entry.kind}:${entry.targetId}`;
    if (linkedTargetIds.has(key)) continue;
    const needle = entry.targetTitle.trim().toLowerCase();
    if (needle.length < 2) continue;
    if (!plain.includes(needle)) continue;
    items.push({ kind: entry.kind, targetTitle: entry.targetTitle, targetId: entry.targetId });
  }
  return { items };
}
