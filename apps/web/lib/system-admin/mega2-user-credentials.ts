// Self-service uses only the caller's personal endpoints. Other targets and bulk
// revocations require live authorization from both systems.
import {
  MegaBadRequestError,
  MegaConflictError,
  MegaForbiddenError,
  MegaInternalError,
  MegaUpstreamUnknownError,
} from "@megaui/engine";

import { requireSystemAdmin } from "./gate";
import { deletePersonalAccessToken, deleteSshKey, listPersonalAccessTokens, listSshKeys } from "../adapter/mega2/user-credentials";
import { requireCodeAdminAccess } from "../adapter/mega2/code-gate";
import {
  deleteAdminMega2UserSshKey,
  deleteAdminMega2UserToken,
  listAdminMega2UserCredentials,
  revokeAllMega2UserCredentials,
  type AdminMega2SshKey,
  type AdminMega2Token,
} from "../adapter/mega2/user-credentials-admin";
import { auditOutcomeOfError, writeSystemAdminAudit } from "./audit-write";
import { MEGA2_CREDENTIAL_REVOCATION_ACTION, mega2CredentialRevocationAudit } from "./ban";
import { readUserMega2Principal } from "./principal-lookup";

export const MEGA2_USER_TOKEN_REVOKE_ACTION = "mega2.user.token.revoke";
export const MEGA2_USER_SSH_REVOKE_ACTION = "mega2.user.ssh.revoke";

/** Mega2 credential ids are decimal integers. */
function credentialId(value: string, kind: "token" | "SSH key"): string {
  if (!/^\d{1,19}$/.test(value)) throw new MegaBadRequestError(`The ${kind} id must be a decimal integer`);
  return value;
}

export async function listUserMega2CredentialsForAdmin(headers: Headers, userId: string): Promise<{
  readonly userId: string;
  readonly principal: string;
  readonly personal?: boolean;
  readonly tokens: readonly AdminMega2Token[];
  readonly sshKeys: readonly AdminMega2SshKey[];
}> {
  const actor = await requireSystemAdmin(headers);
  const personal = actor.userId === userId;
  if (!personal) await requireCodeAdminAccess(headers);
  const { principal } = await readUserMega2Principal(userId);
  if (personal) {
    const [tokens, sshKeys] = await Promise.all([listPersonalAccessTokens(headers), listSshKeys(headers)]);
    return { userId, principal, tokens, sshKeys, personal };
  }
  const credentials = await listAdminMega2UserCredentials(headers, principal);
  return { userId, principal, ...credentials };
}

async function revokeOne(input: {
  readonly headers: Headers;
  readonly userId: string;
  readonly id: string;
  readonly kind: "token" | "ssh";
}): Promise<{ readonly deleted: boolean }> {
  const actor = await requireSystemAdmin(input.headers);
  const personal = actor.userId === input.userId;
  if (!personal) await requireCodeAdminAccess(input.headers);
  const id = credentialId(input.id, input.kind === "token" ? "token" : "SSH key");
  const { principal } = await readUserMega2Principal(input.userId);
  const action = input.kind === "token" ? MEGA2_USER_TOKEN_REVOKE_ACTION : MEGA2_USER_SSH_REVOKE_ACTION;
  const audit = {
    actorUserId: actor.userId,
    action,
    targetUserId: input.userId,
    targetRef: `${principal}/${input.kind === "token" ? "tokens" : "ssh"}/${id}`,
  };
  try {
    if (personal && !Number.isSafeInteger(Number(id))) throw new MegaBadRequestError("Invalid credential id");
    const result = personal
      ? await (input.kind === "token" ? deletePersonalAccessToken(Number(id), input.headers) : deleteSshKey(Number(id), input.headers))
      : input.kind === "token"
      ? await deleteAdminMega2UserToken(input.headers, principal, id)
      : await deleteAdminMega2UserSshKey(input.headers, principal, id);
    await writeSystemAdminAudit({
      ...audit,
      result: result.deleted ? "success" : "rejected",
      reasonCode: result.deleted ? "REVOKED" : "NOT_DELETED",
    });
    return result;
  } catch (error) {
    await writeSystemAdminAudit({ ...audit, ...auditOutcomeOfError(error) });
    throw error;
  }
}

export function revokeUserMega2TokenForAdmin(headers: Headers, userId: string, tokenId: string) {
  return revokeOne({ headers, userId, id: tokenId, kind: "token" });
}

export function revokeUserMega2SshKeyForAdmin(headers: Headers, userId: string, keyId: string) {
  return revokeOne({ headers, userId, id: keyId, kind: "ssh" });
}

/**
 * Revokes every Mega2 token and SSH key of the user (the same call a ban makes). A
 * revocation that did not complete is audited and then answered as an error.
 */
export async function revokeAllUserMega2CredentialsForAdmin(headers: Headers, userId: string): Promise<{
  readonly userId: string;
  readonly principal: string;
  readonly revokedTokens: number;
  readonly revokedSshKeys: number;
}> {
  const actor = await requireSystemAdmin(headers);
  await requireCodeAdminAccess(headers);
  const { principal } = await readUserMega2Principal(userId);
  const revocation = await revokeAllMega2UserCredentials(principal, { actorCookieHeaders: headers });
  await writeSystemAdminAudit({
    actorUserId: actor.userId,
    action: MEGA2_CREDENTIAL_REVOCATION_ACTION,
    targetUserId: userId,
    targetRef: principal,
    ...mega2CredentialRevocationAudit(revocation),
  });
  switch (revocation.status) {
    case "revoked":
      return { userId, principal, revokedTokens: revocation.revokedTokens, revokedSshKeys: revocation.revokedSshKeys };
    case "skipped":
      throw new MegaInternalError("Mega2 credential revocation is not configured");
    case "failed":
      if (revocation.code === "MEGA2_REJECTED" && revocation.statusCode === 403) throw new MegaForbiddenError(revocation.message);
      if (revocation.code === "MEGA2_REJECTED" && revocation.statusCode === 409) throw new MegaConflictError(revocation.message);
      if (revocation.code === "MEGA2_UNREACHABLE" || revocation.code === "MEGA2_INVALID_RESPONSE") {
        throw new MegaUpstreamUnknownError();
      }
      throw new MegaInternalError(revocation.message);
  }
}
