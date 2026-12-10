// megaui-only: visual Cedar ACL management for system code admins (replaces the retired
// `mega_group` admin API). Mega2's `/.mega_cedar.json` is the single source of truth
// (GC-02); this layer gates every call with `requireSystemCodeAdmin`, validates names
// before they reach Mega2, resolves principals to local users for display, and writes one
// `system_admin_audit` row per change attempt (success, Mega2 refusal or failure).
import { MegaBadRequestError } from "@megaui/engine";

import {
  addCedarRootAdmin,
  CEDAR_ROOT_REPO_PATH,
  deleteCedarGroup,
  deleteCedarRepo,
  putCedarGroup,
  putCedarRepo,
  readCedarAcl,
  removeCedarRootAdmin,
  type CedarAclSnapshot,
  type CedarRepoRule,
} from "../adapter/mega2/cedar-admin";
import { readCodeAdmins, requireSystemCodeAdmin, type SystemCodeActor } from "../adapter/mega2/code-gate";
import { auditOutcomeOfError, writeSystemAdminAudit } from "./audit-write";
import { readUserMega2Principal, resolveMega2Principals, type ResolvedMega2Principal } from "./principal-lookup";

export const CEDAR_AUDIT_ACTIONS = {
  rootAdminAdd: "mega2.cedar.root_admin.add",
  rootAdminRemove: "mega2.cedar.root_admin.remove",
  groupPut: "mega2.cedar.group.put",
  groupDelete: "mega2.cedar.group.delete",
  repoPut: "mega2.cedar.repo.put",
  repoDelete: "mega2.cedar.repo.delete",
} as const;

/** The unauthenticated Mega2 principal; it can never be granted anything. */
const ANONYMOUS_PRINCIPAL = "__anonymous__";
const GROUP_NAME = /^[A-Za-z0-9][A-Za-z0-9._-]{0,63}$/;
// eslint-disable-next-line no-control-regex
const UNSAFE_CHARACTERS = /["\\\x00-\x1f\x7f]/;

export function assertCedarPrincipal(value: string): string {
  const principal = value.trim();
  if (!principal || principal.length > 255 || UNSAFE_CHARACTERS.test(principal) || /\s/.test(principal)
    || principal.includes("::") || principal === ANONYMOUS_PRINCIPAL) {
    throw new MegaBadRequestError("Invalid Mega2 user name");
  }
  return principal;
}

export function assertCedarGroupName(value: string): string {
  const name = value.trim();
  if (!GROUP_NAME.test(name)) {
    throw new MegaBadRequestError("Group names use letters, digits, '.', '_' or '-' (at most 64)");
  }
  return name;
}

/** A canonical directory path: `/` or `/a/b` without empty, `.` or `..` segments. */
export function assertCedarRepoPath(value: string): string {
  const raw = value.trim();
  if (!raw.startsWith("/") || raw.length > 1024 || UNSAFE_CHARACTERS.test(raw)) {
    throw new MegaBadRequestError("Directory paths start with '/'");
  }
  const segments = raw.split("/").filter(Boolean);
  if (segments.some(segment => segment === "." || segment === ".." || /\s/.test(segment))) {
    throw new MegaBadRequestError("Directory paths may not contain '.', '..' or whitespace segments");
  }
  return segments.length === 0 ? CEDAR_ROOT_REPO_PATH : `/${segments.join("/")}`;
}

export interface CedarAclView extends CedarAclSnapshot {
  /** Every principal named by the ACL (root admins and users), resolved to local users. */
  readonly resolvedUsers: readonly ResolvedMega2Principal[];
}

async function withResolvedUsers(snapshot: CedarAclSnapshot): Promise<CedarAclView> {
  const resolvedUsers = await resolveMega2Principals([
    ...snapshot.rootAdmins,
    ...snapshot.users.map(user => user.username),
  ]);
  return { ...snapshot, resolvedUsers };
}

export async function readCedarAclForAdmin(headers: Headers): Promise<CedarAclView> {
  await requireSystemCodeAdmin(headers);
  return withResolvedUsers(await readCedarAcl(headers));
}

/** `GET system-admin/code-admins`: the raw list plus who each admin is locally. */
export async function readCodeAdminsForAdmin(headers: Headers): Promise<{
  readonly admins: readonly string[];
  readonly adminEntries: readonly ResolvedMega2Principal[];
}> {
  const { admins } = await readCodeAdmins(headers);
  return { admins, adminEntries: await resolveMega2Principals(admins) };
}

/** Call Mega2 for a gated actor, audit the attempt either way, and answer the updated ACL view. */
async function mutate(input: {
  readonly actor: SystemCodeActor;
  readonly action: string;
  readonly targetRef: string;
  readonly targetUserId?: string | null;
  readonly successCode: string;
  readonly call: () => Promise<CedarAclSnapshot>;
}): Promise<CedarAclView> {
  const audit = {
    actorUserId: input.actor.systemActor.userId,
    action: input.action,
    targetUserId: input.targetUserId ?? null,
    targetRef: input.targetRef,
  };
  let snapshot: CedarAclSnapshot;
  try {
    snapshot = await input.call();
  } catch (error) {
    await writeSystemAdminAudit({ ...audit, ...auditOutcomeOfError(error) });
    throw error;
  }
  await writeSystemAdminAudit({ ...audit, result: "success", reasonCode: input.successCode });
  return withResolvedUsers(snapshot);
}

/** Adds a root admin given either a local user ID (resolved here) or a raw principal. */
export async function addCedarRootAdminForAdmin(
  headers: Headers,
  input: { readonly userId?: string; readonly principal?: string; readonly expectedRevision?: string },
): Promise<CedarAclView> {
  const actor = await requireSystemCodeAdmin(headers);
  const target = input.userId !== undefined
    ? await readUserMega2Principal(input.userId)
    : { userId: null, principal: assertCedarPrincipal(input.principal ?? "") };
  const username = assertCedarPrincipal(target.principal);
  return mutate({
    actor,
    action: CEDAR_AUDIT_ACTIONS.rootAdminAdd,
    targetRef: username,
    targetUserId: target.userId,
    successCode: "ADD",
    call: () => addCedarRootAdmin(headers, { username, expectedRevision: input.expectedRevision }),
  });
}

export async function removeCedarRootAdminForAdmin(
  headers: Headers,
  input: { readonly username: string; readonly expectedRevision?: string },
): Promise<CedarAclView> {
  const actor = await requireSystemCodeAdmin(headers);
  const username = assertCedarPrincipal(input.username);
  return mutate({
    actor,
    action: CEDAR_AUDIT_ACTIONS.rootAdminRemove,
    targetRef: username,
    successCode: "REMOVE",
    call: () => removeCedarRootAdmin(headers, { username, expectedRevision: input.expectedRevision }),
  });
}

export async function putCedarGroupForAdmin(
  headers: Headers,
  input: {
    readonly name: string;
    readonly parents: readonly string[];
    readonly members: readonly string[];
    readonly expectedRevision?: string;
  },
): Promise<CedarAclView> {
  const actor = await requireSystemCodeAdmin(headers);
  const name = assertCedarGroupName(input.name);
  const parents = [...new Set(input.parents.map(assertCedarGroupName))];
  if (parents.includes(name)) throw new MegaBadRequestError("A group cannot be its own parent");
  const members = [...new Set(input.members.map(assertCedarPrincipal))];
  return mutate({
    actor,
    action: CEDAR_AUDIT_ACTIONS.groupPut,
    targetRef: name,
    successCode: `PUT:parents=${parents.length},members=${members.length}`,
    call: () => putCedarGroup(headers, { name, parents, members, expectedRevision: input.expectedRevision }),
  });
}

export async function deleteCedarGroupForAdmin(
  headers: Headers,
  input: { readonly name: string; readonly expectedRevision?: string },
): Promise<CedarAclView> {
  const actor = await requireSystemCodeAdmin(headers);
  const name = assertCedarGroupName(input.name);
  return mutate({
    actor,
    action: CEDAR_AUDIT_ACTIONS.groupDelete,
    targetRef: name,
    successCode: "DELETE",
    call: () => deleteCedarGroup(headers, { name, expectedRevision: input.expectedRevision }),
  });
}

export async function putCedarRepoForAdmin(
  headers: Headers,
  input: CedarRepoRule & { readonly expectedRevision?: string },
): Promise<CedarAclView> {
  const actor = await requireSystemCodeAdmin(headers);
  const rule: CedarRepoRule = {
    path: assertCedarRepoPath(input.path),
    isPrivate: input.isPrivate,
    admins: assertCedarGroupName(input.admins),
    maintainers: assertCedarGroupName(input.maintainers),
    readers: assertCedarGroupName(input.readers),
  };
  return mutate({
    actor,
    action: CEDAR_AUDIT_ACTIONS.repoPut,
    targetRef: rule.path,
    successCode: `PUT:${rule.isPrivate ? "private" : "public"}`,
    call: () => putCedarRepo(headers, { ...rule, expectedRevision: input.expectedRevision }),
  });
}

export async function deleteCedarRepoForAdmin(
  headers: Headers,
  input: { readonly path: string; readonly expectedRevision?: string },
): Promise<CedarAclView> {
  const actor = await requireSystemCodeAdmin(headers);
  const path = assertCedarRepoPath(input.path);
  if (path === CEDAR_ROOT_REPO_PATH) throw new MegaBadRequestError("The root directory rule '/' cannot be deleted");
  return mutate({
    actor,
    action: CEDAR_AUDIT_ACTIONS.repoDelete,
    targetRef: path,
    successCode: "DELETE",
    call: () => deleteCedarRepo(headers, { path, expectedRevision: input.expectedRevision }),
  });
}
