// megaui:apps/next-app/lib/mega-api.ts@0ff3a9d (docs + links/embed/graph segments)
//
// Diff vs upstream (GC-03 / WA-04):
// - ACL enforced only in `@megaui/engine`; no route-layer `canRead`/`canWrite`.
// - Doc comments list+create via `domain.docs` (ADR-DC-01 / DC-02);
//   edit/delete/reactions, collaborators, and block search remain omitted.

import { getDb, type Database } from "@megaui/database";
import { BLOCK_ID_PATTERN, isCLPublicId, isLegacyCLNumber, type TitleIndexCLInput } from "@megaui/core";
import {
  countReadableBlockReferences,
  diffNewMentionedUsers,
  fetchMega2ClDetail,
  getContentLinkGraph,
  getTitleIndex,
  listBacklinks,
  listDocBacklinks,
  listDocUnlinked,
  MegaConflictError,
  MegaNotFoundError,
  MegaUnauthorizedError,
  notifyMentionedUsers,
  releaseRoomLock,
  resolveEmbed,
  resolveBlockReference,
  resolveMentionedUsers,
  resolveOrCreateDoc,
  resolvePublicProfiles,
  summarizeMentionSnippet,
  type BacklinkItem,
} from "@megaui/engine";
import { z } from "zod";

import { getDocsDomain, getNotificationsDomain } from "@/lib/engine";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import {
  ensureMegaClIdentity,
  isMega2ClBackendEnabled,
  listLiveMega2Cls,
  type ProjectedMega2CL,
} from "../mega2/cl-projection";
import { resolveActorUserId } from "../session";
import {
  backlinkTargetKindSchema,
  createDocSchema,
  invalidRoute,
  only,
  saveDocSchema,
  segmentText,
} from "./shared";

async function loadLiveMega2TitleCls(
  database: Database,
  actorUserId: string | null | undefined,
  headers: Headers,
): Promise<readonly ProjectedMega2CL[] | undefined> {
  if (!isMega2ClBackendEnabled() || !actorUserId?.trim()) return undefined;
  try {
    return await listLiveMega2Cls(database, {}, { headers, actorUserId });
  } catch {
    return undefined;
  }
}

function toTitleIndexCLs(cls: readonly ProjectedMega2CL[]): TitleIndexCLInput[] {
  return cls.map((cl) => ({
    publicId: cl.publicId,
    title: cl.title,
    number: cl.number,
    link: cl.link,
  }));
}

async function enrichLiveClBacklinks(
  database: Database,
  result: { items: BacklinkItem[] },
  actorUserId: string | null | undefined,
  headers: Headers,
): Promise<{ items: BacklinkItem[] }> {
  if (!isMega2ClBackendEnabled() || !actorUserId?.trim()) return result;
  const needsEnrichment = result.items.some(
    (item) => item.sourceType === "cl" || item.sourceType === "cl_comment",
  );
  if (!needsEnrichment) return result;

  const liveCls = await loadLiveMega2TitleCls(database, actorUserId, headers);
  if (!liveCls || liveCls.length === 0) return result;
  const titleByPublicId = new Map(liveCls.map((cl) => [cl.publicId, cl.title]));

  return {
    items: result.items.map((item) => {
      if (item.sourceType !== "cl" && item.sourceType !== "cl_comment") return item;
      const match = /^\/cls\/([^/#?]+)/.exec(item.href);
      const publicId = match?.[1];
      const liveTitle = publicId ? titleByPublicId.get(publicId) : undefined;
      return liveTitle ? { ...item, sourceTitle: liveTitle } : item;
    }),
  };
}

async function dispatchDocsGet(context: MegaDispatchContext): Promise<unknown> {
  const { segments, searchParams, headers } = context;
  const actorUserId = await resolveActorUserId(headers);
  const domain = getDocsDomain();
  const database = getDb();

  if (only(segments, ["docs", "attachment-base"])) {
    if (!actorUserId) throw new MegaUnauthorizedError("Sign in required");
    return { base: process.env.S3_PUBLIC_URL?.trim().replace(/\/+$/, "") ?? "" };
  }
  if (only(segments, ["docs", "trash"])) return domain.docs.listTrash(actorUserId);
  if (only(segments, ["docs", "desk"])) return domain.docs.desk(actorUserId);
  if (
    segments.length === 4 &&
    segments[0] === "docs" &&
    (segments[2] === "activity" || segments[2] === "board")
  ) {
    const block = segments[2] === "board" && segments[3] === "document" ? "document" : z.string().regex(BLOCK_ID_PATTERN).parse(segments[3]);
    return domain.docs[segments[2]](segmentText(segments[1]), block, actorUserId);
  }
  if (only(segments, ["docs"])) {
    return domain.docs.listDocs(actorUserId);
  }
  if (only(segments, ["docs", "title-index"])) {
    const liveCls = await loadLiveMega2TitleCls(database, actorUserId, headers);
    return getTitleIndex(
      database,
      domain.acl,
      actorUserId,
      liveCls ? { liveCls: toTitleIndexCLs(liveCls) } : undefined,
    );
  }
  if (segments[0] === "docs" && segments[2] === "backlinks" && segments.length === 3) {
    const docId = segmentText(segments[1]);
    const result = await listDocBacklinks(
      database,
      domain.linksRepo,
      domain.blocksRepo,
      domain.acl,
      docId,
      actorUserId,
    );
    return enrichLiveClBacklinks(database, result, actorUserId, headers);
  }
  if (segments[0] === "docs" && segments[2] === "comments" && segments.length === 3) {
    return domain.docs.listDocComments(segmentText(segments[1]), actorUserId);
  }
  if (segments[0] === "docs" && segments[2] === "session-state" && segments.length === 3) {
    return domain.docs.sessionState(segmentText(segments[1]), actorUserId);
  }
  if (segments[0] === "docs" && segments[2] === "mentions" && segments.length === 3) {
    return domain.docs.listIncomingMentions(segmentText(segments[1]), actorUserId);
  }
  if (segments[0] === "docs" && segments[2] === "unlinked" && segments.length === 3) {
    const docId = segmentText(segments[1]);
    const [doc, liveCls] = await Promise.all([
      domain.docs.getDoc(docId, actorUserId),
      loadLiveMega2TitleCls(database, actorUserId, headers),
    ]);
    return listDocUnlinked(
      database,
      domain.acl,
      doc.body,
      docId,
      actorUserId,
      liveCls ? { liveCls: toTitleIndexCLs(liveCls) } : undefined,
    );
  }
  if (segments[0] === "docs" && segments.length === 2) {
    return domain.docs.getDoc(segmentText(segments[1]), actorUserId);
  }
  if (only(segments, ["links", "backlinks"])) {
    const kind = backlinkTargetKindSchema.parse(searchParams.get("kind"));
    const id = segmentText(searchParams.get("id") ?? undefined);
    try {
      const result = await listBacklinks(
        database,
        domain.linksRepo,
        domain.blocksRepo,
        domain.acl,
        kind,
        id,
        actorUserId,
      );
      return enrichLiveClBacklinks(database, result, actorUserId, headers);
    } catch (error) {
      if (kind === "cl" && error instanceof MegaNotFoundError && isMega2ClBackendEnabled()) {
        const linkCandidate = id.trim().replace(/^!/, "").replace(/^cl_m2_/, "");
        if (linkCandidate && !isLegacyCLNumber(linkCandidate) && !isCLPublicId(linkCandidate)) {
          try {
            const detail = await fetchMega2ClDetail(linkCandidate, { headers });
            await ensureMegaClIdentity(database, detail.link);
            const result = await listBacklinks(
              database,
              domain.linksRepo,
              domain.blocksRepo,
              domain.acl,
              kind,
              id,
              actorUserId,
            );
            return enrichLiveClBacklinks(database, result, actorUserId, headers);
          } catch {
            // Preserve the original MegaNotFoundError when mega2 lookup fails.
          }
        }
      }
      throw error;
    }
  }
  if (only(segments, ["embed", "resolve"])) {
    const blockParam = searchParams.get("block");
    const docId = segmentText(searchParams.get("doc") ?? undefined);
    const resolved = await resolveEmbed(
      database,
      domain.acl,
      docId,
      blockParam && blockParam.trim() ? z.string().trim().regex(BLOCK_ID_PATTERN).parse(blockParam) : null,
      actorUserId,
    );
    if (resolved.status !== "ok" || !resolved.blockId) return resolved;
    const referenceCount = await countReadableBlockReferences(
      database, domain.linksRepo, domain.acl, resolved.docId, resolved.blockId, actorUserId,
    );
    return { ...resolved, referenceCount };
  }
  if (only(segments, ["blocks", "resolve"])) {
    const blockId = z.string().trim().regex(BLOCK_ID_PATTERN).parse(searchParams.get("block"));
    const docHint = z.string().trim().max(256).parse(searchParams.get("doc") ?? "");
    const exactDoc = z.enum(["true", "false"]).parse(searchParams.get("exact") ?? "false") === "true";
    return resolveBlockReference(database, domain.acl, blockId, docHint, actorUserId, exactDoc);
  }
  if (only(segments, ["graph"])) {
    return getContentLinkGraph(database, domain.acl, actorUserId);
  }

  return invalidRoute(segments);
}

const dailyTemplate = z.object({
  kind: z.literal("daily-template"),
  doc: z.string().min(1).max(160),
  block: z.string().regex(BLOCK_ID_PATTERN),
});

async function dispatchDocsPost(context: MegaDispatchContext): Promise<unknown> {
  const { segments, body, headers } = context;
  const actorUserId = await resolveActorUserId(headers);
  const domain = getDocsDomain();
  const database = getDb();

  if (segments.length === 3 && segments[0] === "docs" && segments[2] === "trash") {
    const input = z.object({ action: z.enum(["restore", "purge"]), title: z.string().trim().min(1).optional() }).parse(body);
    return domain.docs.updateTrash(segmentText(segments[1]), input.action, actorUserId, input.title);
  }
  if (segments.length === 3 && segments[0] === "docs" && segments[2] === "share") {
    const input = z.object({ recipient: z.string().min(1) }).parse(body);
    return domain.docs.shareDoc(segmentText(segments[1]), actorUserId, input.recipient);
  }
  if (only(segments, ["docs", "desk"])) {
    const item = z.discriminatedUnion("kind", [
      dailyTemplate,
      z.object({ kind: z.literal("disabled"), name: z.enum(["diagrams","boards","timers","reviewCards"]) }),
      z.object({ kind: z.literal("review"), due: z.iso.datetime(), interval: z.number().int().min(0).max(365) }),
      z.object({
        kind: z.literal("pin"),
        doc: z.string().min(1).max(160),
        block: z.string().regex(BLOCK_ID_PATTERN).optional(),
      }),
      z.object({
        kind: z.literal("set"),
        doc: z.string().min(1).max(160),
        panels: z.array(z.string().max(512)).max(20),
      }),
      z.object({
        kind: z.literal("keys"),
        bindings: z.partialRecord(
          z.enum(["find", "today", "graph", "desk", "pin", "save", "commands"]),
          z.string().max(48),
        ),
      }),
    ]);
    const { key, value } = z
      .object({ key: z.string().min(1).max(512), value: item.nullable() })
      .parse(body);
    return domain.docs.setDesk(actorUserId, key, value);
  }
  if (
    segments.length === 4 &&
    segments[0] === "docs" &&
    (segments[2] === "activity" || segments[2] === "board")
  ) {
    const doc = segmentText(segments[1]);
    const block = segments[2] === "board" && segments[3] === "document" ? "document" : z.string().regex(BLOCK_ID_PATTERN).parse(segments[3]);
    if (segments[2] === "activity") {
      const input = z
        .object({
          emoji: z.enum(["👍", "❤️", "🎉", "😄", "👀", "🚀", "👎", "😕"]),
          active: z.boolean(),
        })
        .parse(body);
      return domain.docs.react(doc, block, actorUserId, input.emoji, input.active);
    }
    const input = z
      .object({
        revision: z.number().int().nonnegative(),
        scene: z
          .array(
            z.looseObject({
              id: z.string().min(1),
              type: z.enum([
                "rectangle",
                "ellipse",
                "diamond",
                "line",
                "arrow",
                "text",
                "freedraw",
                "frame",
              ]),
              x: z.number(),
              y: z.number(),
              width: z.number(),
              height: z.number(),
              link: z.null().optional(),
            }),
          )
          .max(3000),
      })
      .refine((v) => JSON.stringify(v).length <= 1500000)
      .parse(body);
    return domain.docs.board(doc, block, actorUserId, input);
  }
  if (segments[0] === "docs" && segments.length === 3 && segments[2] === "mentions") {
    const input = z
      .object({
        id: z.string().min(1),
        title: z.string().min(1),
        revision: z.number().int().positive(),
        keys: z.array(z.string().min(1)).min(1),
      })
      .parse(body);
    return domain.docs.linkMentions(segmentText(segments[1]), input, actorUserId);
  }
  if (segments[0] === "docs" && segments.length === 3 && segments[2] === "undo-mentions") {
    const input = z
      .object({
        body: z.string().min(1),
        revision: z.number().int().positive(),
        epoch: z.number().int().positive(),
      })
      .parse(body);
    return domain.docs.undoMentions({ ...input, id: segmentText(segments[1]) }, actorUserId);
  }
  if (segments[0] === "docs" && segments.length === 3 && segments[2] === "rebuild-indexes") {
    return domain.docs.rebuildIndexes(segmentText(segments[1]), actorUserId);
  }
  if (only(segments, ["docs", "import"])) {
    const pages = z
      .array(
        z.object({
          id: z.string().min(1),
          title: z.string().trim().min(1),
          body: z.string().min(1),
        }),
      )
      .min(1)
      .max(100)
      .parse(body);
    return domain.docs.importDrafts(pages, actorUserId);
  }
  if (only(segments, ["docs", "resolve-or-create"])) {
    const input = z.object({ title: z.string().trim().min(1) }).parse(body);
    const authorId = actorUserId?.trim();
    if (!authorId) {
      throw new MegaUnauthorizedError("A signed-in session is required");
    }
    return resolveOrCreateDoc(
      database,
      domain.linksRepo,
      domain.acl,
      async (createInput, userId) => {
        if (z.iso.date().safeParse(createInput.title).success) {
          const entries = await domain.docs.desk(userId);
          const template = dailyTemplate.safeParse(
            entries.find((e) => e.key === "daily-template")?.value,
          );
          if (template.success)
            return domain.docs.createFromTemplate(createInput.title, template.data, userId);
        }
        return domain.docs.createEmptyDoc(createInput, userId);
      },
      input.title,
      authorId,
    );
  }
  if (only(segments, ["docs"])) {
    const { body: documentBody, ...documentInput } = createDocSchema.parse(body);
    if (documentBody === undefined) {
      return domain.docs.createEmptyDoc(documentInput, actorUserId);
    }
    const created = await domain.docs.createDoc({ ...documentInput, body: documentBody }, actorUserId);
    try {
      const mentioned = await resolveMentionedUsers(database, {
        body: created.body,
        excludeUserId: actorUserId,
      });
      if (mentioned.length > 0 && actorUserId) {
        const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? created.author.displayName;
        await notifyMentionedUsers(getNotificationsDomain().notifications, {
          recipients: mentioned,
          entityType: "doc",
          entityId: created.id,
          url: `/workspace/docs/${encodeURIComponent(created.id)}`,
          summary: `${actorName} mentioned you in doc "${created.title}"`,
          idempotencyScope: `doc-create:${created.id}`,
        });
      }
    } catch {
      // Best-effort mention fanout.
    }
    return created;
  }
  if (segments[0] === "docs" && segments[2] === "comments" && segments.length === 3) {
    const docId = segmentText(segments[1]);
    const parsed = z.object({ blockId: z.string().regex(BLOCK_ID_PATTERN).optional(), body: z.string().trim().min(1), bodyJson: z.string().optional() }).parse(body);
    const comment = await domain.docs.addDocComment(docId, parsed.body, actorUserId, parsed.bodyJson, parsed.blockId);
    try {
      const mentioned = await resolveMentionedUsers(database, {
        body: parsed.body,
        bodyJson: parsed.bodyJson,
        excludeUserId: actorUserId,
      });
      if (mentioned.length > 0 && actorUserId) {
        const doc = await domain.docs.getDoc(docId, actorUserId).catch(() => null);
        const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? comment.author.displayName;
        const snippet = summarizeMentionSnippet(parsed.bodyJson ?? parsed.body);
        await notifyMentionedUsers(getNotificationsDomain().notifications, {
          recipients: mentioned,
          entityType: "doc_comment",
          entityId: comment.id,
          url: `/workspace/docs/${encodeURIComponent(docId)}#comment-${encodeURIComponent(comment.id)}`,
          summary: `${actorName} mentioned you in doc "${doc?.title ?? docId}"${snippet ? `: ${snippet}` : ""}`,
          idempotencyScope: `doc-comment:${comment.id}`,
        });
      }
    } catch {
      // Best-effort mention fanout.
    }
    return comment;
  }
  if (segments[0] === "docs" && segments[2] === "save" && segments.length === 3) {
    const docId = segmentText(segments[1]);
    const input = saveDocSchema.parse(body);
    if (input.body !== undefined && input.expectedBotWriteEpoch === undefined) {
      // BOT-40 (Enforce): Legacy or unversioned body saves receive 409 MEGA_CONFLICT
      // so pre-upgrade DocWriter tabs hit their existing 409 conflict refresh flow.
      throw new MegaConflictError(
        "expectedBotWriteEpoch is required for document body saves",
      );
    }
    const previous =
      input.body !== undefined
        ? await domain.docs.getDoc(docId, actorUserId).catch(() => null)
        : undefined;
    const previousBody = previous?.body;
    const restoring = input.restoreVersion !== undefined;
    if (
      restoring &&
      (!previous ||
        !input.body ||
        !input.expectedBodyRevision ||
        previous.versions.find((item) => item.version === input.restoreVersion)?.body !==
          input.body)
    ) {
      throw new MegaConflictError("The source version is unavailable");
    }
    const saved = await domain.docs.saveDoc(
      docId,
      restoring ? { ...input, replaceExternalBody: true } : input,
      actorUserId,
    );
    if (restoring) await releaseRoomLock(docId, "doc-restore", saved.botWriteEpoch);
    if (input.body !== undefined && actorUserId) {
      try {
        const addedMentions = await diffNewMentionedUsers(database, {
          previousBody,
          nextBody: saved.body,
          excludeUserId: actorUserId,
        });
        if (addedMentions.length > 0) {
          const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? saved.author.displayName;
          await notifyMentionedUsers(getNotificationsDomain().notifications, {
            recipients: addedMentions,
            entityType: "doc",
            entityId: saved.id,
            url: `/workspace/docs/${encodeURIComponent(saved.id)}`,
            summary: `${actorName} mentioned you in doc "${saved.title}"`,
            idempotencyScope: `doc-save:${saved.id}:${saved.updatedAt}`,
          });
        }
      } catch {
        // Best-effort mention fanout.
      }
    }
    return saved;
  }
  if (segments[0] === "docs" && segments[2] === "rename" && segments.length === 3) {
    const input = z.object({ title: z.string().trim().min(1) }).parse(body);
    return domain.docs.renameDoc(segmentText(segments[1]), input.title, actorUserId);
  }
  if (segments[0] === "docs" && segments[2] === "toggle-star" && segments.length === 3) {
    return domain.docs.toggleDocStar(segmentText(segments[1]), actorUserId);
  }
  if (segments[0] === "docs" && segments[2] === "view" && segments.length === 3) {
    return domain.docs.registerDocView(segmentText(segments[1]), actorUserId);
  }
  if (segments[0] === "docs" && segments[2] === "delete" && segments.length === 3) {
    const docId = segmentText(segments[1]);
    const result = await domain.docs.deleteDoc(docId, actorUserId);
    // Best-effort collab epoch eviction so stale Yjs rooms / IndexedDB caches
    // for the deleted doc and any referring docs reload the unlinked body from PG.
    await Promise.allSettled([
      releaseRoomLock(result.deletedId, "doc-delete", result.deletedBotWriteEpoch),
      ...result.unlinkedDocs.map((entry) =>
        releaseRoomLock(entry.docId, "doc-delete-unlink", entry.botWriteEpoch),
      ),
    ]);
    return {
      deleted: true,
      unlinkedDocIds: result.unlinkedDocs.map((entry) => entry.docId),
      unlinkedReferenceCount: result.unlinkedReferenceCount,
    };
  }

  return invalidRoute(segments);
}

function matchesDocsRoutes(method: string, segments: readonly string[]): boolean {
  if (segments.length === 0) return false;
  const head = segments[0];
  if (head === "docs") return true;
  if (method === "GET" && only(segments, ["links", "backlinks"])) return true;
  if (method === "GET" && only(segments, ["embed", "resolve"])) return true;
  if (method === "GET" && only(segments, ["blocks", "resolve"])) return true;
  if (method === "GET" && only(segments, ["graph"])) return true;
  return false;
}

registerMegaRoute({
  match: (method, segments) => matchesDocsRoutes(method, segments),
  handle: async (context) => {
    switch (context.method) {
      case "GET":
        return dispatchDocsGet(context);
      case "POST":
        return dispatchDocsPost(context);
      default:
        return invalidRoute(context.segments);
    }
  },
});
