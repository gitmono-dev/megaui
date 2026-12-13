import { getDb } from "@megaui/database";
import { getMega2CommonResult, mega2FilesChangedPageSchema, MegaInternalError, normalizeRepoPath, treeCommitItemsWireSchema } from "@megaui/engine";
import { z } from "zod";

import { getReleasesDomain } from "@/lib/engine";
import { ensureMegaClIdentity } from "./mega2/cl-projection";
import { postCommonResultJson } from "./mega2/write-client";

export const commitId = z.string().trim().toLowerCase().regex(/^(?:[a-f0-9]{40}|[a-f0-9]{64})$/).refine(sha => !/^0+$/.test(sha));

function timestamp(value?: string) {
  if (!value?.trim()) return null;
  const ms = Number.isFinite(Number(value)) ? Number(value) * 1000 : Date.parse(value);
  return ms > 0 && Number.isFinite(new Date(ms).getTime()) ? new Date(ms).toISOString() : null;
}

const commitSchema = z.object({
  sha: commitId,
  short_message: z.string(),
  author: z.string(),
  committer: z.string().optional(),
  date: z.string().optional(),
  parents: z.array(commitId).optional(),
  change_list: z.object({
    link: z.string().min(1), title: z.string(), author: z.string().trim(),
  }).optional(),
});

function projectCommit(commit: z.infer<typeof commitSchema>) {
  const { sha, author, short_message: message, change_list: cl } = commit;
  const generated = author === "mega" && (message === "cl merge generated commit" ||
    (message === "Init Mega Directory" && !commit.parents?.length));
  return {
    sha,
    message: cl?.title || message,
    author: cl?.author || (generated ? "" : author.trim()),
    date: timestamp(commit.date),
  };
}

export async function getCommitHistory(headers: Headers, limit = 100, pageNumber = 1) {
  const page = await postCommonResultJson(
    "/api/v1/commits/history",
    { pagination: { page: pageNumber, per_page: limit }, additional: { path: "/", refs: process.env.MEGA_CODE_REFS?.trim() ?? "" } },
    z.object({
      total: z.number().int().nonnegative().optional(),
      items: z.array(commitSchema),
    }),
    { headers },
  );
  return { total: page.total, items: page.items.map(projectCommit) };
}

export async function getCommitDetail(headers: Headers, sha: string, page: number) {
  const limit = 5;
  const data = await postCommonResultJson(
    "/api/v1/commits/" + sha + "/files-changed",
    { page, per_page: limit },
    mega2FilesChangedPageSchema.extend({ commit: commitSchema }),
    { headers, searchParams: { path: "/" }, timeoutMs: 60_000 },
  );
  const commit = data.commit;
  if (commit.sha !== sha) throw new MegaInternalError("Commit SHA mismatch");
  const changeList = commit.change_list && await ensureMegaClIdentity(getDb(), commit.change_list.link);
  return {
    ...projectCommit(commit),
    changeList,
    gitAuthor: commit.author,
    gitMessage: commit.short_message,
    committer: commit.committer,
    parents: commit.parents ?? [],
    files: data.page.items,
    total: data.page.total,
    limit,
  };
}

export async function getDirectoryChanges(path: string, headers: Headers) {
  const items = await getMega2CommonResult("/api/v1/tree/commit-info", treeCommitItemsWireSchema, {
    headers, searchParams: { path: normalizeRepoPath(path), refs: process.env.MEGA_CODE_REFS?.trim() || undefined },
  });
  return items.map(item => ({
    name: item.name, lastCommitMessage: item.commit_message, updatedAt: timestamp(item.date),
  }));
}

async function getGitTags(headers: Headers) {
  const schema = z.object({
    total: z.number().int().nonnegative(),
    items: z.array(z.object({ name: z.string(), created_at: z.string() })),
  });
  const load = (limit: number) => getMega2CommonResult("/api/v1/tags/list", schema, {
    headers, searchParams: { path: "/", page: "1", per_page: String(limit) },
  });
  // Mega2 sorts by name and only appends lightweight refs to a non-full page.
  const first = await load(100);
  return first.total > first.items.length ? load(first.total) : first;
}

export async function getRecentTags(headers: Headers) {
  const [git, releases] = await Promise.allSettled([
    getGitTags(headers),
    getReleasesDomain().releases.recentPublishedTags(),
  ]);
  const tags = [
    ...(git.status === "fulfilled" ? git.value.items.map(item => ({ name: item.name, date: timestamp(item.created_at) })) : []),
    ...(releases.status === "fulfilled" ? releases.value.map(item => ({ name: item.name, date: item.date?.toISOString() ?? null })) : []),
  ].sort((a, b) => (b.date ?? "").localeCompare(a.date ?? ""));
  if (!tags.length && git.status === "rejected") throw git.reason;
  if (!tags.length && releases.status === "rejected") throw releases.reason;
  const recent: typeof tags = [];
  for (const tag of tags) {
    if (!recent.some(item => item.name === tag.name)) recent.push(tag);
    if (recent.length === 3) break;
  }
  return recent;
}
