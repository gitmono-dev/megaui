// megaui-only: Cedar ACL management BFF (replaces the retired `mega_group` routes).
//
//   GET    system-admin/cedar
//   POST   system-admin/cedar/root-admins            { userId | principal, expectedRevision? }
//   DELETE system-admin/cedar/root-admins/{username} ?expectedRevision= | { expectedRevision? }
//   PUT    system-admin/cedar/groups/{name}          { parents, members, expectedRevision? }
//   DELETE system-admin/cedar/groups/{name}          ?expectedRevision= | { expectedRevision? }
//   PUT    system-admin/cedar/repos                  { path, isPrivate, admins, maintainers, readers, expectedRevision? }
//   DELETE system-admin/cedar/repos                  ?path=&expectedRevision= | { path, expectedRevision? }
import { z } from "zod";

import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { only } from "./shared";
import {
  addCedarRootAdminForAdmin,
  deleteCedarGroupForAdmin,
  deleteCedarRepoForAdmin,
  putCedarGroupForAdmin,
  putCedarRepoForAdmin,
  readCedarAclForAdmin,
  removeCedarRootAdminForAdmin,
} from "../../system-admin/cedar-acl";

const revisionSchema = z.string().trim().min(1).max(200).optional();
const nameListSchema = z.array(z.string().max(255)).max(1_000);

const rootAdminAddSchema = z.object({
  userId: z.string().trim().min(1).max(256).optional(),
  principal: z.string().trim().min(1).max(255).optional(),
  expectedRevision: revisionSchema,
}).strict().refine(value => (value.userId === undefined) !== (value.principal === undefined), {
  message: "Give exactly one of userId or principal",
});
const groupPutSchema = z.object({
  parents: nameListSchema,
  members: nameListSchema,
  expectedRevision: revisionSchema,
}).strict();
const repoPutSchema = z.object({
  path: z.string().max(1024),
  isPrivate: z.boolean(),
  admins: z.string().max(64),
  maintainers: z.string().max(64),
  readers: z.string().max(64),
  expectedRevision: revisionSchema,
}).strict();
const deleteBodySchema = z.object({
  path: z.string().max(1024).optional(),
  expectedRevision: revisionSchema,
}).strict();

/** A DELETE takes its options from the query string or, now that DELETE bodies are read, a JSON body. */
function deleteOptions(context: MegaDispatchContext): { readonly path?: string; readonly expectedRevision?: string } {
  const body = deleteBodySchema.parse(context.body ?? {});
  return {
    path: context.searchParams.get("path") ?? body.path,
    expectedRevision: revisionSchema.parse(context.searchParams.get("expectedRevision") ?? undefined) ?? body.expectedRevision,
  };
}

function cedarSegments(segments: readonly string[], kind: string): boolean {
  return segments.length === 4 && segments[0] === "system-admin" && segments[1] === "cedar"
    && segments[2] === kind && (segments[3] ?? "") !== "";
}

registerMegaRoute({
  match: (method, segments) => method === "GET" && only(segments, ["system-admin", "cedar"]),
  handle: async (context) => readCedarAclForAdmin(context.headers),
});

registerMegaRoute({
  match: (method, segments) => method === "POST" && only(segments, ["system-admin", "cedar", "root-admins"]),
  handle: async (context) => addCedarRootAdminForAdmin(context.headers, rootAdminAddSchema.parse(context.body ?? {})),
});

registerMegaRoute({
  match: (method, segments) => method === "DELETE" && cedarSegments(segments, "root-admins"),
  handle: async (context) => removeCedarRootAdminForAdmin(context.headers, {
    username: context.segments[3]!,
    expectedRevision: deleteOptions(context).expectedRevision,
  }),
});

registerMegaRoute({
  match: (method, segments) => method === "PUT" && cedarSegments(segments, "groups"),
  handle: async (context) => putCedarGroupForAdmin(context.headers, {
    name: context.segments[3]!,
    ...groupPutSchema.parse(context.body ?? {}),
  }),
});

registerMegaRoute({
  match: (method, segments) => method === "DELETE" && cedarSegments(segments, "groups"),
  handle: async (context) => deleteCedarGroupForAdmin(context.headers, {
    name: context.segments[3]!,
    expectedRevision: deleteOptions(context).expectedRevision,
  }),
});

registerMegaRoute({
  match: (method, segments) => method === "PUT" && only(segments, ["system-admin", "cedar", "repos"]),
  handle: async (context) => putCedarRepoForAdmin(context.headers, repoPutSchema.parse(context.body ?? {})),
});

registerMegaRoute({
  match: (method, segments) => method === "DELETE" && only(segments, ["system-admin", "cedar", "repos"]),
  handle: async (context) => {
    const options = deleteOptions(context);
    return deleteCedarRepoForAdmin(context.headers, { path: options.path ?? "", expectedRevision: options.expectedRevision });
  },
});
