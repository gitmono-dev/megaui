// megaui-only: Mega2 admin management of another user's credentials (personal
// access tokens + SSH keys) under `/api/v1/admin/users/{username}/**`.
//
// - `revokeAllMega2UserCredentials` is the ban hook. It authenticates with the
//   internal admin Bearer (`MEGA2_INTERNAL_ADMIN_BEARER`) when configured and
//   otherwise forwards only the operator's `cookie`. It never throws: every
//   outcome is a `Mega2CredentialRevocation` value the caller records, because
//   it runs after the ban has already committed (GC-08).
// - The list / delete helpers are cookie-forwarded admin calls through the
//   shared write client (EG-11); Mega2's `ensure_admin` authorizes them.

import {
  commonResultWireSchema,
  DEFAULT_MEGA2_TIMEOUT_MS,
  resolveMega2BaseUrl,
} from "@megaui/engine";
import { z } from "zod";

import { getMega2InternalAdminBearer } from "../../env";

import {
  listSshKeyWireSchema,
  listTokenWireSchema,
  type PersonalAccessToken,
  type SshKey,
} from "./types";
import { mapListSSHKey, mapListToken } from "./user-mappers";
import { deleteCommonResultJson, getCommonResultJson } from "./write-client";

/** `/api/v1/admin/users/{username}/{suffix}` with the user name as one encoded path segment. */
export function mega2AdminUserPath(username: string, suffix: string): string {
  return `/api/v1/admin/users/${encodeURIComponent(username)}/${suffix}`;
}

const revokeAllWireSchema = z.object({
  revoked_tokens: z.number().int().nonnegative(),
  revoked_ssh_keys: z.number().int().nonnegative(),
});

const adminCredentialsWireSchema = z.object({
  tokens: z.array(listTokenWireSchema),
  ssh_keys: z.array(listSshKeyWireSchema),
});

const deletedWireSchema = z.object({ deleted: z.boolean() });

/** Why a revocation was not attempted. */
export type Mega2CredentialRevocationSkipReason = "unconfigured" | "no_principal";

/**
 * Why an attempted revocation did not complete:
 * - `MEGA2_ADMIN_BEARER_INVALID`: the Bearer is set but too short; nothing was sent.
 * - `MEGA2_REJECTED`: Mega2 answered with a non-2xx status or `req_result: false`.
 * - `MEGA2_UNREACHABLE`: no response (network error, timeout, redirect); outcome unknown.
 * - `MEGA2_INVALID_RESPONSE`: a 2xx response that is not the pinned contract; outcome unknown.
 */
export type Mega2CredentialRevocationFailureCode =
  | "MEGA2_ADMIN_BEARER_INVALID"
  | "MEGA2_REJECTED"
  | "MEGA2_UNREACHABLE"
  | "MEGA2_INVALID_RESPONSE";

export type Mega2CredentialRevocation =
  | {
    readonly status: "revoked";
    readonly revokedTokens: number;
    readonly revokedSshKeys: number;
  }
  | { readonly status: "skipped"; readonly reason: Mega2CredentialRevocationSkipReason }
  | {
    readonly status: "failed";
    readonly code: Mega2CredentialRevocationFailureCode;
    readonly message: string;
    /** The HTTP status Mega2 answered with, or `null` when there was no response. */
    readonly statusCode: number | null;
  };

export interface RevokeAllMega2UserCredentialsOptions {
  /** The operator's request headers; only `cookie` is forwarded, and only without a Bearer. */
  readonly actorCookieHeaders?: Headers;
  readonly env?: NodeJS.ProcessEnv;
  readonly timeoutMs?: number;
}

const MAX_MESSAGE_LENGTH = 200;

function failed(
  code: Mega2CredentialRevocationFailureCode,
  message: string,
  statusCode: number | null,
): Mega2CredentialRevocation {
  return { status: "failed", code, message: message.slice(0, MAX_MESSAGE_LENGTH), statusCode };
}

function parseJson(raw: string): unknown {
  try {
    return JSON.parse(raw) as unknown;
  } catch {
    return undefined;
  }
}

/**
 * Deletes every Mega2 personal access token and SSH key of `username`
 * (`POST /api/v1/admin/users/{username}/credentials/revoke-all`).
 *
 * Skips (`unconfigured`) when `MEGA2_PUBLIC_BASE_URL` is unset, or when neither
 * `MEGA2_INTERNAL_ADMIN_BEARER` nor an operator cookie is available. With a
 * Bearer the request carries `Authorization: Bearer …` and no cookie; without
 * one it carries only the operator's `cookie`.
 */
export async function revokeAllMega2UserCredentials(
  username: string,
  options: RevokeAllMega2UserCredentialsOptions = {},
): Promise<Mega2CredentialRevocation> {
  const env = options.env ?? process.env;
  if (username.trim() === "") {
    return { status: "skipped", reason: "no_principal" };
  }
  if (!env.MEGA2_PUBLIC_BASE_URL?.trim()) {
    return { status: "skipped", reason: "unconfigured" };
  }
  let bearer: string | null;
  try {
    bearer = getMega2InternalAdminBearer(env);
  } catch {
    return failed(
      "MEGA2_ADMIN_BEARER_INVALID",
      "MEGA2_INTERNAL_ADMIN_BEARER is set but shorter than 32 characters",
      null,
    );
  }
  const cookie = options.actorCookieHeaders?.get("cookie")?.trim();
  if (!bearer && !cookie) {
    return { status: "skipped", reason: "unconfigured" };
  }

  const path = mega2AdminUserPath(username, "credentials/revoke-all");
  const headers = new Headers({ accept: "application/json", "content-type": "application/json" });
  if (bearer) {
    headers.set("authorization", `Bearer ${bearer}`);
  } else if (cookie) {
    headers.set("cookie", cookie);
  }

  const timeoutMs = options.timeoutMs ?? DEFAULT_MEGA2_TIMEOUT_MS;
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);
  let response: Response;
  let raw: string;
  try {
    response = await fetch(`${resolveMega2BaseUrl(env)}${path}`, {
      method: "POST",
      headers,
      body: "{}",
      // Credentials are never replayed to another location.
      redirect: "error",
      signal: controller.signal,
    });
    raw = await response.text();
  } catch (error) {
    const timedOut = error instanceof Error && error.name === "AbortError";
    return failed(
      "MEGA2_UNREACHABLE",
      timedOut
        ? `mega2 revoke-all timed out after ${timeoutMs}ms`
        : "mega2 revoke-all request failed before a response",
      null,
    );
  } finally {
    clearTimeout(timeout);
  }

  const envelope = commonResultWireSchema(z.unknown()).safeParse(parseJson(raw));
  if (!response.ok) {
    const detail = envelope.success ? envelope.data.err_message.trim() : "";
    return failed(
      "MEGA2_REJECTED",
      detail || `mega2 revoke-all answered HTTP ${response.status}`,
      response.status,
    );
  }
  if (!envelope.success) {
    return failed(
      "MEGA2_INVALID_RESPONSE",
      "mega2 revoke-all response does not match CommonResult",
      response.status,
    );
  }
  if (!envelope.data.req_result) {
    return failed(
      "MEGA2_REJECTED",
      envelope.data.err_message.trim() || "mega2 revoke-all was rejected",
      response.status,
    );
  }
  const data = revokeAllWireSchema.safeParse(envelope.data.data);
  if (!data.success) {
    return failed(
      "MEGA2_INVALID_RESPONSE",
      "mega2 revoke-all data does not match the pinned contract",
      response.status,
    );
  }
  return {
    status: "revoked",
    revokedTokens: data.data.revoked_tokens,
    revokedSshKeys: data.data.revoked_ssh_keys,
  };
}

export type AdminMega2Token = PersonalAccessToken;

export type AdminMega2SshKey = SshKey;

export interface AdminMega2UserCredentials {
  readonly tokens: AdminMega2Token[];
  readonly sshKeys: AdminMega2SshKey[];
}

/** `GET /api/v1/admin/users/{username}/credentials` (masked tokens + SSH keys). */
export async function listAdminMega2UserCredentials(
  headers: Headers,
  username: string,
): Promise<AdminMega2UserCredentials> {
  const data = await getCommonResultJson(
    mega2AdminUserPath(username, "credentials"),
    adminCredentialsWireSchema,
    { headers },
  );
  return {
    tokens: data.tokens.map(mapListToken),
    sshKeys: data.ssh_keys.map(mapListSSHKey),
  };
}

/** `DELETE /api/v1/admin/users/{username}/tokens/{tokenId}`. */
export async function deleteAdminMega2UserToken(
  headers: Headers,
  username: string,
  tokenId: string,
): Promise<{ deleted: boolean }> {
  const data = await deleteCommonResultJson(
    mega2AdminUserPath(username, `tokens/${encodeURIComponent(tokenId)}`),
    deletedWireSchema,
    { headers },
  );
  return { deleted: data.deleted };
}

/** `DELETE /api/v1/admin/users/{username}/ssh/{keyId}`. */
export async function deleteAdminMega2UserSshKey(
  headers: Headers,
  username: string,
  keyId: string,
): Promise<{ deleted: boolean }> {
  const data = await deleteCommonResultJson(
    mega2AdminUserPath(username, `ssh/${encodeURIComponent(keyId)}`),
    deletedWireSchema,
    { headers },
  );
  return { deleted: data.deleted };
}
