import { MegaInternalError, resolveMega2BaseUrl } from "@megaui/engine";
import { z } from "zod";

import { requireSystemCodeAdmin } from "./code-gate";
import { pickForwardHeaders } from "./write-client";

const groupSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  name: z.string(),
  description: z.string().nullable().optional(),
});
const memberSchema = z.object({
  id: z.union([z.string(), z.number()]).transform(String),
  group_id: z.union([z.string(), z.number()]).transform(String),
  username: z.string(),
});
const pageSchema = <T extends z.ZodTypeAny>(item: T) => z.object({ total: z.number(), items: z.array(item) });

/** Preserve mega2's i64 ids as decimal strings at the BFF boundary. */
function stringifyIds(text: string): unknown {
  const normalized = text.replace(/"(id|group_id)"\s*:\s*(\d{16,})/g, '"$1":"$2"');
  return JSON.parse(normalized);
}

async function readGroup(path: string, headers: Headers, method: "GET" | "POST", body?: unknown): Promise<unknown> {
  const response = await fetch(`${resolveMega2BaseUrl()}${path}`, {
    method,
    headers: pickForwardHeaders(headers, body !== undefined),
    body: body === undefined ? undefined : JSON.stringify(body),
    signal: AbortSignal.timeout(15_000),
  });
  const envelope = z.object({
    req_result: z.boolean(),
    data: z.unknown().nullable(),
    err_message: z.string(),
  }).parse(stringifyIds(await response.text()));
  if (!envelope.req_result) throw new MegaInternalError(envelope.err_message);
  return envelope.data;
}

export async function listGroups(headers: Headers, pagination: { page: number; per_page: number }) {
  await requireSystemCodeAdmin(headers);
  const raw = await readGroup("/api/v1/admin/groups/list", headers, "POST", {
    pagination,
    additional: {},
  });
  return pageSchema(groupSchema).parse(raw);
}

export async function getGroup(headers: Headers, groupId: string) {
  await requireSystemCodeAdmin(headers);
  const raw = await readGroup(`/api/v1/admin/groups/${groupId}`, headers, "GET");
  return groupSchema.parse(raw);
}

export async function listGroupMembers(headers: Headers, groupId: string, pagination: { page: number; per_page: number }) {
  await requireSystemCodeAdmin(headers);
  const raw = await readGroup(`/api/v1/admin/groups/${groupId}/members/list`, headers, "POST", {
    pagination,
    additional: {},
  });
  return pageSchema(memberSchema).parse(raw);
}

export async function getUserGroups(headers: Headers, username: string) {
  await requireSystemCodeAdmin(headers);
  const raw = await readGroup(`/api/v1/admin/users/${encodeURIComponent(username)}/groups`, headers, "GET");
  return z.object({ username: z.string(), groups: z.array(groupSchema) }).parse(raw);
}
