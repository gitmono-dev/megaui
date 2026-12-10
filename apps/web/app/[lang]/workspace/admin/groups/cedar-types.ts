// megaui-only: client-side shapes of `GET /api/mega/system-admin/cedar` (the BFF's
// `CedarAclView`), kept here so client components import no server module.

export type CedarEnforcement = "off" | "shadow" | "enforce";

export interface CedarRepoRule {
  readonly path: string;
  readonly isPrivate: boolean;
  readonly admins: string;
  readonly maintainers: string;
  readonly readers: string;
}

export interface CedarResolvedUser {
  readonly principal: string;
  readonly userId: string | null;
  readonly displayName: string | null;
  readonly email: string | null;
}

export interface CedarAclView {
  readonly revision: string;
  readonly enforcement: CedarEnforcement;
  readonly dirty: boolean;
  readonly rootAdmins: readonly string[];
  readonly users: readonly { readonly username: string; readonly groups: readonly string[] }[];
  readonly userGroups: readonly { readonly name: string; readonly parents: readonly string[] }[];
  readonly repos: readonly CedarRepoRule[];
  readonly resolvedUsers: readonly CedarResolvedUser[];
}

/** Runs one change against the BFF and reports the updated ACL (or throws). */
export type CedarMutate = (change: (revision: string) => Promise<CedarAclView>) => Promise<boolean>;

export const ROOT_REPO_PATH = "/";
