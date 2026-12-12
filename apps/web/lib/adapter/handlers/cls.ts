// megaui:apps/next-app/lib/mega-api.ts@0ff3a9d (cls segments)
//
// Diff vs upstream (GC-03 / WA-04 + WA-09):
// - Attachments/revisions/checks via `createClsDomain` (EG-06).
// - WA-09: `GET cls/[n]/commits` resolves `mega_cls.link` → EG-11 `fetchClCommits`
//   (empty array when link is unset; 404 when CL number missing).

import { eq } from "drizzle-orm";
import { parseRefs } from "@megaui/core";
import { getDb, megaClLinks, megaCls, megaContentContainerTypes } from "@megaui/database";
import {
  diffNewMentionedUsers,
  fetchClCommits,
  fetchMega2ClMergeBox,
  MegaBadRequestError,
  MegaUnauthorizedError,
  normalizeCLDescriptionJson,
  normalizeCommentBodyJson,
  notifyMentionedUsers,
  resolveCLNumber,
  resolveMentionedUsers,
  resolvePublicProfiles,
  summarizeMentionSnippet,
  type CLChecksView,
  type CLDependencyGraphResult,
  type CLDescriptionPayload,
} from "@megaui/engine";
import { isOrion2Configured } from "@megaui/engine/services/orion2";
import { z } from "zod";

import { getClsDomain, getDocsDomain, getNotificationsDomain } from "@/lib/engine";
import { resolveWebActor } from "@/lib/enterprise-session";
import { listWorkspaceCLs } from "../cl-list";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import {
  addLiveMega2ClComment,
  getLiveMega2ClDetail,
  isMega2ClBackendEnabled,
  listLiveMega2ClComments,
  resolveMegaClLinkByNumber,
  transitionLiveMega2Cl,
} from "../mega2/cl-projection";
import { getOrionBackedClChecks } from "../orion-checks";
import { resolveActorUserId } from "../session";
import {
  clStateSchema,
  filterSchema,
  invalidRoute,
  only,
  readJsonQuery,
  segmentText,
} from "./shared";

type LexicalJsonNode = Record<string, unknown> & {
  type?: unknown;
  text?: unknown;
  format?: unknown;
  children?: unknown;
};

const INLINE_CODE_FORMAT = 16;

function promotePlainRefsInLexicalNode(node: LexicalJsonNode): LexicalJsonNode[] {
  const type = typeof node.type === "string" ? node.type : "";
  if (
    type === "mega-code-block" ||
    type === "mega-ref" ||
    type === "mega-block-ref" ||
    type === "mega-embed"
  ) {
    return [node];
  }
  if (type === "text" && typeof node.text === "string") {
    const format = typeof node.format === "number" ? node.format : 0;
    if ((format & INLINE_CODE_FORMAT) !== 0) return [node];
    const tokens = parseRefs(node.text);
    if (!tokens.some((token) => token.kind === "cl" || token.kind === "issue")) {
      return [node];
    }
    return tokens.map((token) => {
      if (token.kind === "cl") {
        return {
          type: "mega-ref",
          version: 1,
          ref: {
            kind: "cl",
            targetId: token.publicId ?? String(token.number),
            targetTitle: token.raw,
          },
        };
      }
      if (token.kind === "issue") {
        return {
          type: "mega-ref",
          version: 1,
          ref: {
            kind: "issue",
            targetId: String(token.number),
            targetTitle: token.raw,
          },
        };
      }
      return { ...node, text: token.raw };
    });
  }
  if (!Array.isArray(node.children)) return [node];
  const nextChildren: unknown[] = [];
  for (const child of node.children) {
    if (child && typeof child === "object" && !Array.isArray(child)) {
      nextChildren.push(...promotePlainRefsInLexicalNode(child as LexicalJsonNode));
    } else {
      nextChildren.push(child);
    }
  }
  return [{ ...node, children: nextChildren }];
}

function buildClLinkIndexBodyJson(rawBody: string, rawBodyJson?: string): string {
  const trimmedJson = rawBodyJson?.trim();
  if (trimmedJson) {
    try {
      const parsed = JSON.parse(trimmedJson) as { root?: unknown };
      if (
        parsed &&
        typeof parsed === "object" &&
        parsed.root &&
        typeof parsed.root === "object" &&
        Array.isArray((parsed.root as { children?: unknown }).children)
      ) {
        const [promotedRoot] = promotePlainRefsInLexicalNode(parsed.root as LexicalJsonNode);
        return JSON.stringify({ root: promotedRoot });
      }
    } catch {
      // Fall back to plain-text ref extraction below.
    }
  }
  return normalizeCommentBodyJson(rawBody);
}

async function dispatchClsGet(context: MegaDispatchContext): Promise<unknown> {
  const { segments, searchParams, headers } = context;
  const actor = await resolveWebActor(headers);
  const actorUserId = actor?.userId ?? null;

  if (!actorUserId) throw new MegaUnauthorizedError("Authentication required");

  if (only(segments, ["cls"])) {
    const filter = filterSchema.parse(readJsonQuery(searchParams.get("filter"), {}));
    return listWorkspaceCLs(filter, actorUserId, headers);
  }

  const database = getDb();
  const number = await resolveCLNumber(database, segments[1] ?? "");
  if (isMega2ClBackendEnabled()) {
    if (segments[0] === "cls" && segments[2] === "commits" && segments.length === 3) {
      const link = await resolveMegaClLinkByNumber(database, number);
      return fetchClCommits(link, { headers });
    }
    if (segments[0] === "cls" && segments[2] === "comments" && segments.length === 3) {
      return listLiveMega2ClComments(database, number, { headers });
    }
    if (segments[0] === "cls" && segments[2] === "description" && segments.length === 3) {
      const link = await resolveMegaClLinkByNumber(database, number);
      await fetchMega2ClMergeBox(link, { headers });
      return {
        body: normalizeCLDescriptionJson(null),
      } satisfies CLDescriptionPayload;
    }
    if (segments[0] === "cls" && segments[2] === "inline-comments" && segments.length === 3) {
      const link = await resolveMegaClLinkByNumber(database, number);
      await fetchMega2ClMergeBox(link, { headers });
      return [];
    }
    if (segments[0] === "cls" && segments[2] === "checks" && segments.length === 3) {
      const link = await resolveMegaClLinkByNumber(database, number);
      if (isOrion2Configured()) {
        return getOrionBackedClChecks({
          actor,
          clLink: link,
          headers,
          db: database,
        });
      }
      await fetchMega2ClMergeBox(link, { headers });
      return {
        pipeline: [],
        runner: "",
        checks: [],
        logTail: [],
        benchmarks: [],
      } satisfies CLChecksView;
    }
    if (segments[0] === "cls" && segments[2] === "dependency-graph" && segments.length === 3) {
      const link = await resolveMegaClLinkByNumber(database, number);
      await fetchMega2ClMergeBox(link, { headers });
      return {
        nodes: [],
        edges: [],
        apiChanges: [],
        relatedCLs: [],
        symbolUsage: [],
        cycles: [],
      } satisfies CLDependencyGraphResult;
    }
    if (segments[0] === "cls" && segments.length === 2) {
      return getLiveMega2ClDetail(database, number, {
        headers,
        view: searchParams.get("view") === "overview" ? "overview" : "full",
      });
    }
    return invalidRoute(segments);
  }

  const { cls } = getClsDomain();

  if (segments[0] === "cls" && segments[2] === "description" && segments.length === 3) {
    return cls.getCLDescription(number);
  }
  if (segments[0] === "cls" && segments[2] === "commits" && segments.length === 3) {
    // Ensure the CL exists (404) before looking up the mega2 link.
    await cls.getCL(number);
    const [row] = await database
      .select({ link: megaCls.link })
      .from(megaCls)
      .where(eq(megaCls.number, number))
      .limit(1);
    const link = row?.link?.trim();
    if (!link) return [];
    return fetchClCommits(link, { headers });
  }
  if (segments[0] === "cls" && segments.length === 2) {
    return cls.getCL(number);
  }
  if (segments[0] === "cls" && segments[2] === "inline-comments" && segments.length === 3) {
    return cls.listInlineComments(number);
  }
  if (segments[0] === "cls" && segments[2] === "comments" && segments.length === 3) {
    return cls.listCLComments(number);
  }
  if (segments[0] === "cls" && segments[2] === "checks" && segments.length === 3) {
    if (isOrion2Configured()) {
      await cls.getCL(number);
      const [mapped] = await database
        .select({ link: megaClLinks.link })
        .from(megaClLinks)
        .where(eq(megaClLinks.number, number))
        .limit(1);
      let link = mapped?.link?.trim();
      if (!link) {
        const [row] = await database
          .select({ link: megaCls.link })
          .from(megaCls)
          .where(eq(megaCls.number, number))
          .limit(1);
        link = row?.link?.trim();
      }
      if (link) {
        return getOrionBackedClChecks({
          actor,
          clLink: link,
          headers,
          db: database,
        });
      }
    }
    return cls.getCLChecks(number);
  }
  if (segments[0] === "cls" && segments[2] === "dependency-graph" && segments.length === 3) {
    return cls.getCLDependencyGraph(number);
  }

  return invalidRoute(segments);
}

async function dispatchClsPost(context: MegaDispatchContext): Promise<unknown> {
  const { segments, body, headers } = context;
  const actorUserId = await resolveActorUserId(headers);

  if (!actorUserId) throw new MegaUnauthorizedError("Authentication required");

  const live = isMega2ClBackendEnabled();
  if (only(segments, ["cls"])) {
    if (live) throw new MegaBadRequestError("CL mutation is not supported in live mega2 backend mode");
    const input = z.object({
      title: z.string().trim().min(1),
      packageId: z.string().trim().min(1),
      branch: z.string().trim().min(1),
    }).parse(body);
    return getClsDomain().cls.createCL(input, actorUserId);
  }

  const database = getDb();
  const number = await resolveCLNumber(database, segments[1] ?? "");
  if (live) {
    if (segments[0] === "cls" && segments[2] === "transition" && segments.length === 3) {
      const state = z.object({ state: clStateSchema }).parse(body).state;
      return transitionLiveMega2Cl(database, number, state, { headers });
    }
    if (segments[0] === "cls" && segments[2] === "comments" && segments.length === 3) {
      const parsed = z.object({ body: z.string().trim().min(1), bodyJson: z.string().optional() }).parse(body);
      const comment = await addLiveMega2ClComment(database, number, parsed.body, {
        headers,
        actorUserId,
      });
      try {
        await getDocsDomain().linksRepo.rebuildForSource(
          megaContentContainerTypes.CL_COMMENT,
          `${number}:${comment.id}`,
          buildClLinkIndexBodyJson(parsed.body, parsed.bodyJson),
        );
      } catch {
        // Best-effort link indexing in live mega2 mode.
      }
      try {
        const mentioned = await resolveMentionedUsers(database, {
          body: parsed.body,
          bodyJson: parsed.bodyJson,
          excludeUserId: actorUserId,
        });
        if (mentioned.length > 0) {
          const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? comment.author.displayName;
          const snippet = summarizeMentionSnippet(parsed.bodyJson ?? parsed.body);
          await notifyMentionedUsers(getNotificationsDomain().notifications, {
            recipients: mentioned,
            entityType: "cl_comment",
            entityId: String(number),
            url: `/workspace/cls/${encodeURIComponent(segments[1] ?? String(number))}#comment-${encodeURIComponent(comment.id)}`,
            summary: `${actorName} mentioned you on CL #${number}${snippet ? `: ${snippet}` : ""}`,
            idempotencyScope: `cl-comment:${comment.id}`,
          });
        }
      } catch {
        // Best-effort mention fanout in live mega2 mode.
      }
      return comment;
    }
    throw new MegaBadRequestError(
      "CL mutation is not supported in live mega2 backend mode",
    );
  }

  const { cls } = getClsDomain();

  if (segments[0] === "cls" && segments[2] === "viewed" && segments.length === 3) {
    const input = z
      .object({ path: z.string().trim().min(1), viewed: z.boolean() })
      .parse(body);
    return cls.setCLFileViewed(
      number,
      input.path,
      input.viewed,
      actorUserId,
    );
  }
  if (segments[0] === "cls" && segments[2] === "description" && segments.length === 3) {
    const parsed = z.object({ body: z.string().trim().min(1), bodyJson: z.string().optional() }).parse(body);
    const previousDescription = await cls.getCLDescription(number).catch(() => null);
    const saved = await cls.saveCLDescription(number, parsed.body, actorUserId);
    if (parsed.bodyJson?.trim()) {
      try {
        const [clRow] = await database
          .select({ id: megaCls.id })
          .from(megaCls)
          .where(eq(megaCls.number, number))
          .limit(1);
        if (clRow) {
          await getDocsDomain().linksRepo.rebuildForSource(
            megaContentContainerTypes.CL,
            clRow.id,
            buildClLinkIndexBodyJson(parsed.body, parsed.bodyJson),
          );
        }
      } catch {
        // Best-effort supplemental link indexing from Lexical bodyJson.
      }
    }
    try {
      const added = await diffNewMentionedUsers(database, {
        previousBody: previousDescription?.body,
        nextBody: parsed.body,
        nextBodyJson: parsed.bodyJson,
        excludeUserId: actorUserId,
      });
      if (added.length > 0) {
        const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? "Someone";
        await notifyMentionedUsers(getNotificationsDomain().notifications, {
          recipients: added,
          entityType: "cl",
          entityId: String(number),
          url: `/workspace/cls/${encodeURIComponent(segments[1] ?? String(number))}`,
          summary: `${actorName} mentioned you in CL #${number}`,
          idempotencyScope: `cl-desc:${number}:${Date.now()}`,
        });
      }
    } catch {
      // Best-effort mention fanout.
    }
    return saved;
  }
  if (segments[0] === "cls" && segments[2] === "inline-comments" && segments.length === 3) {
    const input = z
      .object({
        filePath: z.string().trim().min(1),
        line: z.number().int().positive(),
        body: z.string().trim().min(1),
        bodyJson: z.string().optional(),
        side: z.enum(["additions", "deletions"]).optional(),
      })
      .parse(body);
    const created = await cls.addInlineComment(number, input, actorUserId);
    try {
      const mentioned = await resolveMentionedUsers(database, {
        body: input.body,
        bodyJson: input.bodyJson,
        excludeUserId: actorUserId,
      });
      if (mentioned.length > 0) {
        const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? created.author.displayName;
        const snippet = summarizeMentionSnippet(input.bodyJson ?? input.body);
        await notifyMentionedUsers(getNotificationsDomain().notifications, {
          recipients: mentioned,
          entityType: "cl_comment",
          entityId: String(number),
          url: `/workspace/cls/${encodeURIComponent(segments[1] ?? String(number))}#comment-${encodeURIComponent(created.id)}`,
          summary: `${actorName} mentioned you on CL #${number}${snippet ? `: ${snippet}` : ""}`,
          idempotencyScope: `cl-inline:${created.id}`,
        });
      }
    } catch {
      // Best-effort mention fanout.
    }
    return created;
  }
  if (
    segments[0] === "cls" &&
    segments[2] === "inline-comments" &&
    segments[4] === "reply" &&
    segments.length === 5
  ) {
    const parentId = segmentText(segments[3]);
    const parsed = z.object({ body: z.string().trim().min(1), bodyJson: z.string().optional() }).parse(body);
    const created = await cls.replyInlineComment(parentId, parsed.body, actorUserId, number);
    try {
      const mentioned = await resolveMentionedUsers(database, {
        body: parsed.body,
        bodyJson: parsed.bodyJson,
        excludeUserId: actorUserId,
      });
      if (mentioned.length > 0) {
        const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? created.author.displayName;
        const snippet = summarizeMentionSnippet(parsed.bodyJson ?? parsed.body);
        await notifyMentionedUsers(getNotificationsDomain().notifications, {
          recipients: mentioned,
          entityType: "cl_comment",
          entityId: String(number),
          url: `/workspace/cls/${encodeURIComponent(segments[1] ?? String(number))}#comment-${encodeURIComponent(created.id)}`,
          summary: `${actorName} mentioned you on CL #${number}${snippet ? `: ${snippet}` : ""}`,
          idempotencyScope: `cl-inline-reply:${created.id}`,
        });
      }
    } catch {
      // Best-effort mention fanout.
    }
    return created;
  }
  if (
    segments[0] === "cls" &&
    segments[2] === "inline-comments" &&
    segments[4] === "resolve" &&
    segments.length === 5
  ) {
    return cls.resolveInlineComment(segmentText(segments[3]), actorUserId, number);
  }
  if (segments[0] === "cls" && segments[2] === "transition" && segments.length === 3) {
    const state = z.object({ state: clStateSchema }).parse(body).state;
    return cls.transitionCLState(number, state, actorUserId);
  }
  if (segments[0] === "cls" && segments[2] === "subscribe" && segments.length === 3) {
    return cls.toggleCLSubscription(number, actorUserId);
  }
  if (segments[0] === "cls" && segments[2] === "comments" && segments.length === 3) {
    const parsed = z.object({ body: z.string().trim().min(1), bodyJson: z.string().optional() }).parse(body);
    const created = await cls.addCLComment(number, parsed.body, actorUserId);
    if (parsed.bodyJson?.trim()) {
      try {
        await getDocsDomain().linksRepo.rebuildForSource(
          megaContentContainerTypes.CL_COMMENT,
          created.id,
          buildClLinkIndexBodyJson(parsed.body, parsed.bodyJson),
        );
      } catch {
        // Best-effort supplemental link indexing from Lexical bodyJson.
      }
    }
    try {
      const mentioned = await resolveMentionedUsers(database, {
        body: parsed.body,
        bodyJson: parsed.bodyJson,
        excludeUserId: actorUserId,
      });
      if (mentioned.length > 0) {
        const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? created.author.displayName;
        const snippet = summarizeMentionSnippet(parsed.bodyJson ?? parsed.body);
        await notifyMentionedUsers(getNotificationsDomain().notifications, {
          recipients: mentioned,
          entityType: "cl_comment",
          entityId: String(number),
          url: `/workspace/cls/${encodeURIComponent(segments[1] ?? String(number))}#comment-${encodeURIComponent(created.id)}`,
          summary: `${actorName} mentioned you on CL #${number}${snippet ? `: ${snippet}` : ""}`,
          idempotencyScope: `cl-comment:${created.id}`,
        });
      }
    } catch {
      // Best-effort mention fanout.
    }
    return created;
  }

  return invalidRoute(segments);
}

registerMegaRoute({
  match: (_method, segments) => segments[0] === "cls",
  handle: async (context) => {
    switch (context.method) {
      case "GET":
        return dispatchClsGet(context);
      case "POST":
        return dispatchClsPost(context);
      default:
        return invalidRoute(context.segments);
    }
  },
});
