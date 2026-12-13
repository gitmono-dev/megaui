// megaui:apps/next-app/lib/mega-api.ts@0ff3a9d (releases segments)

import { getMega2Json, latestCommitWireSchema, MegaBadRequestError } from "@megaui/engine";
import { z } from "zod";

import { getReleasesDomain } from "@/lib/engine";
import { commitId, getCommitHistory } from "../code-overview";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { resolveActorUserId } from "../session";
import { invalidRoute, only, segmentText } from "./shared";

async function resolveTarget(headers: Headers, sha?: string) {
  const commit = await getMega2Json(
    "/api/v1/latest-commit",
    z.union([latestCommitWireSchema, z.object({ req_result: z.literal(false) })]),
    { headers, searchParams: { path: "/", refs: sha ?? (process.env.MEGA_CODE_REFS?.trim() || undefined) } },
  );
  if (!("oid" in commit) || !commitId.safeParse(commit.oid).success || (sha && commit.oid !== sha)) {
    throw new MegaBadRequestError("Invalid release commit");
  }
  return { sha: commit.oid, message: commit.short_message, author: commit.author };
}

async function dispatchReleasesGet(context: MegaDispatchContext): Promise<unknown> {
  const { segments } = context;
  const { releases } = getReleasesDomain();

  if (only(segments, ["releases"])) {
    return releases.listReleases({
      query: context.searchParams.get("q") ?? undefined,
      pagination: { offset: context.searchParams.get("offset") },
    });
  }
  if (only(segments, ["releases", "targets"])) {
    const sha = context.searchParams.get("sha");
    if (sha !== null) return resolveTarget(context.headers, commitId.parse(sha));
    const history = await getCommitHistory(context.headers, 30);
    return history.items.map(({ sha, message, author }) => ({ sha, message, author }));
  }
  if (segments[0] === "releases" && segments.length === 2) {
    return releases.getRelease(segmentText(segments[1]));
  }

  return invalidRoute(segments);
}

async function dispatchReleasesPost(context: MegaDispatchContext): Promise<unknown> {
  const { segments, body, headers } = context;
  const actorUserId = await resolveActorUserId(headers);
  const { releases } = getReleasesDomain();

  if (only(segments, ["releases"])) {
    const input = z.object({
      tag: z.string().trim().min(1),
      title: z.string().trim().min(1),
      targetSha: commitId.optional(),
      notes: z.array(z.string()).optional(),
    }).parse(body);
    return releases.createDraftRelease(
      {
        tag: input.tag,
        title: input.title,
        targetSha: (await resolveTarget(headers, input.targetSha)).sha,
        notes: input.notes,
      },
      actorUserId,
    );
  }

  if (segments[0] === "releases" && segments[2] === "target" && segments.length === 3) {
    const { targetSha } = z.object({ targetSha: commitId }).parse(body);
    const target = await resolveTarget(headers, targetSha);
    return releases.bindDraftTarget(segmentText(segments[1]), target.sha, actorUserId);
  }

  if (segments[0] === "releases" && segments[2] === "publish" && segments.length === 3) {
    return releases.publishRelease(segmentText(segments[1]), actorUserId);
  }

  return invalidRoute(segments);
}

registerMegaRoute({
  match: (_method, segments) => segments[0] === "releases",
  handle: async (context) => {
    switch (context.method) {
      case "GET":
        return dispatchReleasesGet(context);
      case "POST":
        return dispatchReleasesPost(context);
      default:
        return invalidRoute(context.segments);
    }
  },
});
