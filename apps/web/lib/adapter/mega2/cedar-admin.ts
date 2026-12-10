// megaui-only: Mega2's structured Cedar ACL management API (`/api/v1/admin/cedar*`),
// the replacement of the retired `mega_group` admin API.
//
// - Cookie-forwarded through the shared write client (EG-11); Mega2's `ensure_admin`
//   authorizes, and the BFF additionally gates every call with `requireSystemCodeAdmin`.
// - The wire DTO speaks clean names (`fs_123`, `admin`, `/project`, no `User::""`
//   wrappers); this module maps it to camelCase domain types.
// - A Mega2 refusal keeps its detail: 409 becomes `Mega2CedarConflictError` (e.g. a group
//   still referenced by a repository, removing the last root admin, a stale
//   `expected_revision`) and 400/422 becomes `Mega2CedarRejectedError` (e.g. an unknown
//   group, an anti-lockout gate). 403 stays `MegaForbiddenError` and 503 stays
//   `Mega2UnavailableError`.

import { MegaBadRequestError, MegaConflictError } from "@megaui/engine";
import { z } from "zod";

import {
  deleteCommonResultJson,
  getCommonResultJson,
  postCommonResultJson,
  putCommonResultJson,
} from "./write-client";

export const CEDAR_ENFORCEMENT_MODES = ["off", "shadow", "enforce"] as const;
export type CedarEnforcement = (typeof CEDAR_ENFORCEMENT_MODES)[number];

/** The root repository path; Mega2 refuses to delete its rule. */
export const CEDAR_ROOT_REPO_PATH = "/";

const cedarAclSnapshotWireSchema = z.object({
  revision: z.string(),
  enforcement: z.enum(CEDAR_ENFORCEMENT_MODES),
  dirty: z.boolean(),
  root_admins: z.array(z.string()),
  users: z.array(z.object({ username: z.string(), groups: z.array(z.string()) })),
  user_groups: z.array(z.object({ name: z.string(), parents: z.array(z.string()) })),
  repos: z.array(z.object({
    path: z.string(),
    is_private: z.boolean(),
    admins: z.string(),
    maintainers: z.string(),
    readers: z.string(),
  })),
});
type CedarAclSnapshotWire = z.output<typeof cedarAclSnapshotWireSchema>;

export interface CedarUser {
  readonly username: string;
  readonly groups: readonly string[];
}

export interface CedarUserGroup {
  readonly name: string;
  readonly parents: readonly string[];
}

export interface CedarRepoRule {
  readonly path: string;
  readonly isPrivate: boolean;
  /** Group names (clean, e.g. `admin`). */
  readonly admins: string;
  readonly maintainers: string;
  readonly readers: string;
}

export interface CedarAclSnapshot {
  readonly revision: string;
  readonly enforcement: CedarEnforcement;
  readonly dirty: boolean;
  readonly rootAdmins: readonly string[];
  readonly users: readonly CedarUser[];
  readonly userGroups: readonly CedarUserGroup[];
  readonly repos: readonly CedarRepoRule[];
}

/** Mega2 answered 409: the change conflicts with the current ACL (message is Mega2's detail). */
export class Mega2CedarConflictError extends MegaConflictError {
  constructor(message: string) {
    super(message);
    this.name = "Mega2CedarConflictError";
  }
}

/** Mega2 answered 400/422: the change is invalid (message is Mega2's detail). */
export class Mega2CedarRejectedError extends MegaBadRequestError {
  constructor(message: string) {
    super(message);
    this.name = "Mega2CedarRejectedError";
  }
}

function toSnapshot(wire: CedarAclSnapshotWire): CedarAclSnapshot {
  return {
    revision: wire.revision,
    enforcement: wire.enforcement,
    dirty: wire.dirty,
    rootAdmins: wire.root_admins,
    users: wire.users,
    userGroups: wire.user_groups,
    repos: wire.repos.map(repo => ({
      path: repo.path,
      isPrivate: repo.is_private,
      admins: repo.admins,
      maintainers: repo.maintainers,
      readers: repo.readers,
    })),
  };
}

function toRepoWire(repo: CedarRepoRule) {
  return {
    path: repo.path,
    is_private: repo.isPrivate,
    admins: repo.admins,
    maintainers: repo.maintainers,
    readers: repo.readers,
  };
}

/** `{ expected_revision }` only when one is given (Mega2 then answers 409 on a stale revision). */
function revisionField(expectedRevision: string | undefined): { expected_revision?: string } {
  return expectedRevision === undefined ? {} : { expected_revision: expectedRevision };
}

async function cedarCall(call: () => Promise<CedarAclSnapshotWire>): Promise<CedarAclSnapshot> {
  try {
    return toSnapshot(await call());
  } catch (error) {
    if (error instanceof Mega2CedarConflictError || error instanceof Mega2CedarRejectedError) throw error;
    if (error instanceof MegaConflictError) throw new Mega2CedarConflictError(error.message);
    if (error instanceof MegaBadRequestError) throw new Mega2CedarRejectedError(error.message);
    throw error;
  }
}

const ADMIN_CEDAR_PATH = "/api/v1/admin/cedar";

/** `GET /api/v1/admin/cedar`. */
export function readCedarAcl(headers: Headers): Promise<CedarAclSnapshot> {
  return cedarCall(() => getCommonResultJson(ADMIN_CEDAR_PATH, cedarAclSnapshotWireSchema, { headers }));
}

export interface ReplaceCedarAclInput {
  readonly expectedRevision?: string;
  readonly users: readonly CedarUser[];
  readonly userGroups: readonly CedarUserGroup[];
  readonly repos: readonly CedarRepoRule[];
  readonly commitMessage?: string;
}

/** `PUT /api/v1/admin/cedar`: replaces the whole ACL. */
export function replaceCedarAcl(headers: Headers, input: ReplaceCedarAclInput): Promise<CedarAclSnapshot> {
  return cedarCall(() => putCommonResultJson(ADMIN_CEDAR_PATH, {
    ...revisionField(input.expectedRevision),
    users: input.users,
    user_groups: input.userGroups,
    repos: input.repos.map(toRepoWire),
    ...(input.commitMessage === undefined ? {} : { commit_message: input.commitMessage }),
  }, cedarAclSnapshotWireSchema, { headers }));
}

/** `POST /api/v1/admin/cedar/root-admins`. */
export function addCedarRootAdmin(
  headers: Headers,
  input: { readonly username: string; readonly expectedRevision?: string },
): Promise<CedarAclSnapshot> {
  return cedarCall(() => postCommonResultJson(`${ADMIN_CEDAR_PATH}/root-admins`, {
    username: input.username,
    ...revisionField(input.expectedRevision),
  }, cedarAclSnapshotWireSchema, { headers }));
}

/** `DELETE /api/v1/admin/cedar/root-admins/{username}`. */
export function removeCedarRootAdmin(
  headers: Headers,
  input: { readonly username: string; readonly expectedRevision?: string },
): Promise<CedarAclSnapshot> {
  return cedarCall(() => deleteCommonResultJson(
    `${ADMIN_CEDAR_PATH}/root-admins/${encodeURIComponent(input.username)}`,
    cedarAclSnapshotWireSchema,
    { headers, searchParams: { expected_revision: input.expectedRevision } },
  ));
}

/** `PUT /api/v1/admin/cedar/groups/{name}`: creates or updates a group and its exact members. */
export function putCedarGroup(
  headers: Headers,
  input: {
    readonly name: string;
    readonly parents: readonly string[];
    readonly members: readonly string[];
    readonly expectedRevision?: string;
  },
): Promise<CedarAclSnapshot> {
  return cedarCall(() => putCommonResultJson(`${ADMIN_CEDAR_PATH}/groups/${encodeURIComponent(input.name)}`, {
    parents: input.parents,
    members: input.members,
    ...revisionField(input.expectedRevision),
  }, cedarAclSnapshotWireSchema, { headers }));
}

/** `DELETE /api/v1/admin/cedar/groups/{name}` (Mega2 answers 409 while the group is referenced). */
export function deleteCedarGroup(
  headers: Headers,
  input: { readonly name: string; readonly expectedRevision?: string },
): Promise<CedarAclSnapshot> {
  return cedarCall(() => deleteCommonResultJson(
    `${ADMIN_CEDAR_PATH}/groups/${encodeURIComponent(input.name)}`,
    cedarAclSnapshotWireSchema,
    { headers, searchParams: { expected_revision: input.expectedRevision } },
  ));
}

/** `PUT /api/v1/admin/cedar/repos`: upserts one directory rule. */
export function putCedarRepo(
  headers: Headers,
  input: CedarRepoRule & { readonly expectedRevision?: string },
): Promise<CedarAclSnapshot> {
  return cedarCall(() => putCommonResultJson(`${ADMIN_CEDAR_PATH}/repos`, {
    ...toRepoWire(input),
    ...revisionField(input.expectedRevision),
  }, cedarAclSnapshotWireSchema, { headers }));
}

/** `DELETE /api/v1/admin/cedar/repos?path=…` (the root rule `/` cannot be deleted). */
export function deleteCedarRepo(
  headers: Headers,
  input: { readonly path: string; readonly expectedRevision?: string },
): Promise<CedarAclSnapshot> {
  return cedarCall(() => deleteCommonResultJson(
    `${ADMIN_CEDAR_PATH}/repos`,
    cedarAclSnapshotWireSchema,
    { headers, searchParams: { path: input.path, expected_revision: input.expectedRevision } },
  ));
}
