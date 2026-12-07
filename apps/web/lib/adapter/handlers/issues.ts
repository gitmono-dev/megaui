// megaui:apps/next-app/lib/mega-api.ts@0ff3a9d (issues segments)
//
// Diff vs upstream (GC-03 / WA-04):
// - Issue/comment reaction POSTs persist ReactionRow via engine (RX-02 / ADR-RX-01).
// - GET getIssue / listIssueComments pass the session actor so reactedByMe matches listIssues.

import { getDb } from "@megaui/database";
import {
  diffNewMentionedUsers,
  notifyMentionedUsers,
  resolveMentionedUsers,
  resolvePublicProfiles,
  summarizeMentionSnippet,
} from "@megaui/engine";

import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { resolveActorUserId } from "../session";
import { getIssuesDomain, getNotificationsDomain } from "@/lib/engine";
import {
  createIssueSchema,
  filterSchema,
  invalidRoute,
  only,
  readJsonQuery,
  segmentText,
  updateIssueSchema,
} from "./shared";
import { z } from "zod";

const reactionEmojiSchema = z.object({ emoji: z.string().trim().min(1) });

async function dispatchIssuesGet(context: MegaDispatchContext): Promise<unknown> {
  const { segments, searchParams, headers } = context;
  const actorUserId = await resolveActorUserId(headers);
  const { issues } = getIssuesDomain();

  if (only(segments, ["issues"])) {
    const offsetRaw = searchParams.get("offset");
    const limitRaw = searchParams.get("limit");
    return issues.listIssues(
      {
        filter: filterSchema.parse(readJsonQuery(searchParams.get("filter"), {})),
        pagination: {
          offset: offsetRaw == null || offsetRaw === "" ? undefined : Number(offsetRaw),
          limit: limitRaw == null || limitRaw === "" ? undefined : Number(limitRaw),
        },
      },
      actorUserId,
    );
  }
  if (only(segments, ["issues", "property-options"])) {
    return issues.listPropertyOptions(actorUserId);
  }
  if (segments[0] === "issues" && segments.length === 2) {
    return issues.getIssue(await issues.resolveIssueNumber(segmentText(segments[1])), actorUserId);
  }
  if (segments[0] === "issues" && segments[2] === "body" && segments.length === 3) {
    return issues.getIssueBody(await issues.resolveIssueNumber(segmentText(segments[1])));
  }
  if (segments[0] === "issues" && segments[2] === "comments" && segments.length === 3) {
    return issues.listIssueComments(await issues.resolveIssueNumber(segmentText(segments[1])), actorUserId);
  }

  return invalidRoute(segments);
}

async function dispatchIssuesPost(context: MegaDispatchContext): Promise<unknown> {
  const { segments, body, headers } = context;
  const actorUserId = await resolveActorUserId(headers);
  const { issues } = getIssuesDomain();

  if (only(segments, ["issues"])) {
    const parsed = createIssueSchema.parse(body);
    const created = await issues.createIssue(parsed, actorUserId);
    if ((parsed.body || parsed.bodyJson) && actorUserId) {
      try {
        const database = getDb();
        const mentioned = await resolveMentionedUsers(database, {
          body: parsed.body,
          bodyJson: parsed.bodyJson,
          excludeUserId: actorUserId,
        });
        if (mentioned.length > 0) {
          const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? created.author.displayName;
          const refSegment = created.publicId ?? String(created.number);
          await notifyMentionedUsers(getNotificationsDomain().notifications, {
            recipients: mentioned,
            entityType: "issue",
            entityId: String(created.number),
            url: `/workspace/issues/${encodeURIComponent(refSegment)}`,
            summary: `${actorName} mentioned you in issue #${created.number}: ${created.title}`,
            idempotencyScope: `issue-create:${created.id}`,
          });
        }
      } catch {
        // Best-effort mention fanout.
      }
    }
    return created;
  }
  if (segments[0] === "issues" && segments[2] === "body" && segments.length === 3) {
    const refSegment = segmentText(segments[1]);
    const issueNumber = await issues.resolveIssueNumber(refSegment);
    const parsed = z.object({ body: z.string().trim().min(1), bodyJson: z.string().optional() }).parse(body);
    const previous = await issues.getIssueBody(issueNumber).catch(() => null);
    const saved = await issues.saveIssueBody(issueNumber, parsed.body, actorUserId, parsed.bodyJson);
    if (actorUserId) {
      try {
        const database = getDb();
        const added = await diffNewMentionedUsers(database, {
          previousBody: previous?.body,
          previousBodyJson: previous?.bodyJson,
          nextBody: parsed.body,
          nextBodyJson: parsed.bodyJson,
          excludeUserId: actorUserId,
        });
        if (added.length > 0) {
          const issue = await issues.getIssue(issueNumber, actorUserId).catch(() => null);
          const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? "Someone";
          await notifyMentionedUsers(getNotificationsDomain().notifications, {
            recipients: added,
            entityType: "issue",
            entityId: String(issueNumber),
            url: `/workspace/issues/${encodeURIComponent(issue?.publicId ?? String(issueNumber))}`,
            summary: `${actorName} mentioned you in issue #${issueNumber}${issue?.title ? `: ${issue.title}` : ""}`,
            idempotencyScope: `issue-body:${issueNumber}:${Date.now()}`,
          });
        }
      } catch {
        // Best-effort mention fanout.
      }
    }
    return saved;
  }
  if (segments[0] === "issues" && segments[2] === "comments" && segments.length === 3) {
    const refSegment = segmentText(segments[1]);
    const issueNumber = await issues.resolveIssueNumber(refSegment);
    const parsed = z.object({ body: z.string().trim().min(1), bodyJson: z.string().optional() }).parse(body);
    const comment = await issues.addIssueComment(issueNumber, parsed.body, actorUserId, parsed.bodyJson);
    if (actorUserId) {
      try {
        const database = getDb();
        const mentioned = await resolveMentionedUsers(database, {
          body: parsed.body,
          bodyJson: parsed.bodyJson,
          excludeUserId: actorUserId,
        });
        if (mentioned.length > 0) {
          const issue = await issues.getIssue(issueNumber, actorUserId).catch(() => null);
          const actorName = (await resolvePublicProfiles(database, [actorUserId])).get(actorUserId)?.displayName ?? comment.author.displayName;
          const snippet = summarizeMentionSnippet(parsed.bodyJson ?? parsed.body);
          await notifyMentionedUsers(getNotificationsDomain().notifications, {
            recipients: mentioned,
            entityType: "issue_comment",
            entityId: String(issueNumber),
            url: `/workspace/issues/${encodeURIComponent(issue?.publicId ?? String(issueNumber))}#comment-${encodeURIComponent(comment.id)}`,
            summary: `${actorName} mentioned you on issue #${issueNumber}${snippet ? `: ${snippet}` : ""}`,
            idempotencyScope: `issue-comment:${comment.id}`,
          });
        }
      } catch {
        // Best-effort mention fanout.
      }
    }
    return comment;
  }
  if (segments[0] === "issues" && segments[2] === "reactions" && segments.length === 3) {
    return issues.toggleIssueReaction(
      await issues.resolveIssueNumber(segmentText(segments[1])),
      reactionEmojiSchema.parse(body).emoji,
      actorUserId,
    );
  }
  if (segments[0] === "issue-comments" && segments[2] === "reactions" && segments.length === 3) {
    return issues.toggleIssueCommentReaction(
      segmentText(segments[1]),
      reactionEmojiSchema.parse(body).emoji,
      actorUserId,
    );
  }
  if (segments[0] === "issues" && segments[2] === "close" && segments.length === 3) {
    return issues.closeIssue(await issues.resolveIssueNumber(segmentText(segments[1])), actorUserId);
  }
  if (segments[0] === "issues" && segments[2] === "reopen" && segments.length === 3) {
    return issues.reopenIssue(await issues.resolveIssueNumber(segmentText(segments[1])), actorUserId);
  }
  if (segments[0] === "issues" && segments[2] === "watch" && segments.length === 3) {
    return issues.toggleIssueWatch(await issues.resolveIssueNumber(segmentText(segments[1])), actorUserId);
  }

  return invalidRoute(segments);
}

function matchesIssueRoutes(segments: readonly string[]): boolean {
  if (segments.length === 0) return false;
  const head = segments[0];
  return head === "issues" || head === "issue-comments";
}

async function dispatchIssuesPatch(context: MegaDispatchContext): Promise<unknown> {
  const { segments, body, headers } = context;
  const actorUserId = await resolveActorUserId(headers);
  const { issues } = getIssuesDomain();

  if (segments[0] === "issues" && segments.length === 2) {
    const issueNumber = await issues.resolveIssueNumber(segmentText(segments[1]));
    const patch = updateIssueSchema.parse(body);
    return issues.updateIssue(issueNumber, patch, actorUserId);
  }

  return invalidRoute(segments);
}

registerMegaRoute({
  match: (_method, segments) => matchesIssueRoutes(segments),
  handle: async (context) => {
    switch (context.method) {
      case "GET":
        return dispatchIssuesGet(context);
      case "POST":
        return dispatchIssuesPost(context);
      case "PATCH":
        return dispatchIssuesPatch(context);
      default:
        return invalidRoute(context.segments);
    }
  },
});
