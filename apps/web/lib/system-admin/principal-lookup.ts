// megaui-only: map local users to the Mega2 principal (`user.name` Mega2 sees) and back.
//
// A user acts in Mega2 as `fs_<user ID>` when they have a Feishu identity or the
// deployment runs in Feishu mode, otherwise as the `deriveMega2Actor` name
// (`mega2PrincipalOfUser`, GC-02). The reverse lookup resolves the principals of a Cedar
// ACL or of the code-admin list to the local users an admin recognizes.
import { getPool } from "@megaui/database";
import { MegaBadRequestError, MegaNotFoundError } from "@megaui/engine";

import { resolveWebSessionEntry } from "../enterprise-session";
import { mega2PrincipalOfUser } from "../mega2-session";

/** SQL: whether `"user"` row `alias` has a Feishu identity binding. */
export function feishuBoundSql(alias: string): string {
  return `exists(select 1 from feishu_identities as identity where identity.user_id = ${alias}.id)`;
}

export interface PrincipalUserRow {
  readonly id: string;
  readonly name: string;
  readonly email: string | null;
  readonly feishu_bound: boolean;
}

export function isFeishuMode(): boolean {
  return resolveWebSessionEntry() === "feishu";
}

/** The Mega2 principal of one user row, or null when none can be derived. */
export function principalOfUserRow(row: PrincipalUserRow, feishuMode: boolean): string | null {
  return mega2PrincipalOfUser({
    userId: row.id,
    name: row.name,
    email: row.email,
    feishu: row.feishu_bound === true || feishuMode,
  }) ?? null;
}

export interface UserMega2Principal {
  readonly userId: string;
  readonly principal: string;
  readonly feishuBound: boolean;
}

/** The Mega2 principal of `userId`; 404 for an unknown user, 400 when none can be derived. */
export async function readUserMega2Principal(userId: string): Promise<UserMega2Principal> {
  const result = await getPool().query<PrincipalUserRow>(
    `select account.id, account.name, account.email, ${feishuBoundSql("account")} as feishu_bound
       from "user" as account where account.id = $1`,
    [userId],
  );
  const row = result.rows[0];
  if (!row) throw new MegaNotFoundError("User", userId);
  const principal = principalOfUserRow(row, isFeishuMode());
  if (!principal) throw new MegaBadRequestError("This user has no Mega2 user name");
  return { userId: row.id, principal, feishuBound: row.feishu_bound === true };
}

export interface ResolvedMega2Principal {
  readonly principal: string;
  /** The local user, or null when no single local user derives this principal. */
  readonly userId: string | null;
  readonly displayName: string | null;
  readonly email: string | null;
}

const MAX_RESOLVED_PRINCIPALS = 2_000;

/**
 * Resolves principals to local users in one query. A principal maps to a user only when
 * exactly one user derives it; an unknown or ambiguous principal stays unresolved (null
 * fields) rather than being attributed to the wrong person. Order follows the input,
 * duplicates removed.
 */
export async function resolveMega2Principals(principals: readonly string[]): Promise<ResolvedMega2Principal[]> {
  const unique = [...new Set(principals.filter(principal => principal.trim() !== ""))].slice(0, MAX_RESOLVED_PRINCIPALS);
  if (unique.length === 0) return [];
  const feishuIds = unique.filter(principal => principal.startsWith("fs_")).map(principal => principal.slice(3));
  const result = await getPool().query<PrincipalUserRow>(
    `select account.id, account.name, account.email, ${feishuBoundSql("account")} as feishu_bound
       from "user" as account
      where account.id = any($1::text[])
         or account.name = any($2::text[])
         or lower(trim(split_part(account.email, '@', 1))) = any($3::text[])`,
    [feishuIds, unique, unique.map(principal => principal.trim().toLowerCase())],
  );
  const feishuMode = isFeishuMode();
  const byPrincipal = new Map<string, PrincipalUserRow[]>();
  for (const row of result.rows) {
    const principal = principalOfUserRow(row, feishuMode);
    if (principal === null) continue;
    byPrincipal.set(principal, [...(byPrincipal.get(principal) ?? []), row]);
  }
  return unique.map(principal => {
    const matches = byPrincipal.get(principal) ?? [];
    const user = matches.length === 1 ? matches[0]! : null;
    return {
      principal,
      userId: user?.id ?? null,
      displayName: user?.name ?? null,
      email: user?.email ?? null,
    };
  });
}
