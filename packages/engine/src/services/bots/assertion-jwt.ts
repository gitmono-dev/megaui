// megaui-only (BOT-07 / ADR-BOT-03 / DEP-SPB-06): 60s HS256 JWT assertion signer for megaui -> mega2 delegated bot calls.
import { createHmac, randomUUID } from "node:crypto";
import { MegaBadRequestError } from "../../errors";
import { isMega2BotScope, normalizeBotPathPrefixes, normalizeBotSlug } from "./bots";
import {
  BOT_MAX_PATH_PREFIXES,
  BotPathDeniedError,
  BotScopeDeniedError,
  type BotMega2Scope,
  type BotScope,
} from "./types";

export const MEGA2_BOT_ASSERTION_TTL_SECONDS = 60;
export const MEGA2_BOT_ASSERTION_MIN_SECRET_BYTES = 32;
export const MEGA2_BOT_ASSERTION_MAX_BYTES = 4096;
export const MEGA2_BOT_ASSERTION_MAX_ID_LEN = 128;
export const MEGA2_BOT_ASSERTION_ISSUER = "megaui";
export const MEGA2_BOT_ASSERTION_AUDIENCE = "mega2";
export const MEGA2_RESERVED_ANONYMOUS_USER = "__anonymous__";

// eslint-disable-next-line no-control-regex
const CONTROL_CHAR_REGEX = /[\x00-\x1f\x7f]/;
const WHITESPACE_REGEX = /\s/;

export interface SignMega2ServiceAssertionInput {
  secret: string;
  kid: string;
  botId: string;
  botSlug: string;
  delegatorUsername: string;
  grantId: string;
  effectiveScopes: readonly (BotScope | string)[];
  effectivePathPrefixes: readonly string[];
  issuer?: string;
  audience?: string;
  jti?: string;
  nowMs?: number;
}

export interface SignedMega2ServiceAssertion {
  token: string;
  jti: string;
  iat: number;
  exp: number;
  kid: string;
  scopes: BotMega2Scope[];
  pathPrefixes: string[];
}

function assertBoundedIdentifier(name: string, value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new MegaBadRequestError(`${name} must be a non-empty string`);
  }
  if (
    value !== value.trim() ||
    CONTROL_CHAR_REGEX.test(value) ||
    value.length > MEGA2_BOT_ASSERTION_MAX_ID_LEN
  ) {
    throw new MegaBadRequestError(
      `${name} must be 1..${MEGA2_BOT_ASSERTION_MAX_ID_LEN} chars without surrounding whitespace or control characters`,
    );
  }
  return value;
}

function assertDelegatorUsername(value: unknown): string {
  if (typeof value !== "string" || value.length === 0) {
    throw new MegaBadRequestError("delegatorUsername must be a non-empty string");
  }
  if (
    WHITESPACE_REGEX.test(value) ||
    CONTROL_CHAR_REGEX.test(value) ||
    value === MEGA2_RESERVED_ANONYMOUS_USER
  ) {
    throw new MegaBadRequestError(
      "delegatorUsername must be a valid non-anonymous username without whitespace or control characters",
    );
  }
  return value;
}

function base64UrlEncodeJson(value: unknown): string {
  return Buffer.from(JSON.stringify(value), "utf8").toString("base64url");
}

export function signMega2ServiceAssertion(
  input: SignMega2ServiceAssertionInput,
): SignedMega2ServiceAssertion {
  if (
    typeof input.secret !== "string" ||
    Buffer.byteLength(input.secret, "utf8") < MEGA2_BOT_ASSERTION_MIN_SECRET_BYTES
  ) {
    throw new MegaBadRequestError(
      `Assertion HMAC secret must be at least ${MEGA2_BOT_ASSERTION_MIN_SECRET_BYTES} bytes`,
    );
  }

  const kid = assertBoundedIdentifier("kid", input.kid);
  const botId = assertBoundedIdentifier("botId", input.botId);
  const grantId = assertBoundedIdentifier("grantId", input.grantId);
  const jti = assertBoundedIdentifier("jti", input.jti ?? randomUUID());
  const botSlug = normalizeBotSlug(input.botSlug);
  const delegatorUsername = assertDelegatorUsername(input.delegatorUsername);

  // Intersect effectiveScopes strictly with the 4-scope Mega2 allowlist (strips docs:write / channels:write)
  const seenScopes = new Set<BotMega2Scope>();
  const scopes: BotMega2Scope[] = [];
  for (const s of input.effectiveScopes ?? []) {
    if (typeof s === "string" && isMega2BotScope(s)) {
      const m2Scope = s as BotMega2Scope;
      if (!seenScopes.has(m2Scope)) {
        seenScopes.add(m2Scope);
        scopes.push(m2Scope);
      }
    }
  }
  if (scopes.length === 0) {
    throw new BotScopeDeniedError(
      "Cannot sign Mega2 assertion without at least one effective Mega2 scope",
    );
  }

  const pathPrefixes = normalizeBotPathPrefixes(input.effectivePathPrefixes);
  if (pathPrefixes.length === 0 || pathPrefixes.length > BOT_MAX_PATH_PREFIXES) {
    throw new BotPathDeniedError(
      `Cannot sign Mega2 assertion without 1..${BOT_MAX_PATH_PREFIXES} effective path prefixes`,
    );
  }

  const issuer = assertBoundedIdentifier(
    "issuer",
    input.issuer ?? MEGA2_BOT_ASSERTION_ISSUER,
  );
  const audience = assertBoundedIdentifier(
    "audience",
    input.audience ?? MEGA2_BOT_ASSERTION_AUDIENCE,
  );

  const iat = Math.floor((input.nowMs ?? Date.now()) / 1000);
  const exp = iat + MEGA2_BOT_ASSERTION_TTL_SECONDS;

  const header = {
    alg: "HS256",
    typ: "JWT",
    kid,
  };
  const claims = {
    iss: issuer,
    aud: audience,
    jti,
    iat,
    exp,
    bot_id: botId,
    bot_slug: botSlug,
    delegator_username: delegatorUsername,
    grant_id: grantId,
    scopes,
    path_prefixes: pathPrefixes,
  };

  const signingInput = `${base64UrlEncodeJson(header)}.${base64UrlEncodeJson(claims)}`;
  const signature = createHmac("sha256", Buffer.from(input.secret, "utf8"))
    .update(signingInput, "utf8")
    .digest("base64url");
  const token = `${signingInput}.${signature}`;

  if (Buffer.byteLength(token, "utf8") > MEGA2_BOT_ASSERTION_MAX_BYTES) {
    throw new MegaBadRequestError(
      `Signed Mega2 service assertion exceeds ${MEGA2_BOT_ASSERTION_MAX_BYTES}-byte DEP-SPB-06 limit`,
    );
  }

  return {
    token,
    jti,
    iat,
    exp,
    kid,
    scopes,
    pathPrefixes,
  };
}
