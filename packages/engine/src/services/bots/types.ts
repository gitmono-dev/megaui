// megaui-only (BOT-02 / ADR-BOT-01 / DEP-SPB-06): Bot domain types, allowlists, and errors.
import type { MegaBotStatus } from "@megaui/database";
import {
  MegaForbiddenError,
  MegaStableConflictError,
  type MegaErrorCode,
} from "../../errors";

export const BOT_MEGA2_SCOPES = [
  "code:read",
  "cl:read",
  "cl:collab_write",
  "traces:read",
] as const;

export const BOT_APP_SCOPES = [
  "docs:write",
  "channels:write",
] as const;

export const BOT_SCOPES = [
  ...BOT_MEGA2_SCOPES,
  ...BOT_APP_SCOPES,
] as const;

export type BotMega2Scope = (typeof BOT_MEGA2_SCOPES)[number];
export type BotAppScope = (typeof BOT_APP_SCOPES)[number];
export type BotScope = (typeof BOT_SCOPES)[number];

/** Matches `mega2` DEP-SPB-06 `bot_slug` strict receiver bound. */
export const BOT_SLUG_REGEX = /^[a-z0-9][a-z0-9._-]{1,62}$/;

/** Matches `mega2` DEP-SPB-06 `path_prefixes` max item count. */
export const BOT_MAX_PATH_PREFIXES = 64;

export const BOT_ERROR_CODES = {
  SLUG_CONFLICT: "BOT_SLUG_CONFLICT",
  DISABLED: "BOT_DISABLED",
  TOKEN_LIMIT_REACHED: "BOT_TOKEN_LIMIT_REACHED",
  SCOPE_DENIED: "BOT_SCOPE_DENIED",
  PATH_DENIED: "BOT_PATH_DENIED",
  DM_FORBIDDEN: "BOT_DM_FORBIDDEN",
} as const;

export type BotErrorCode =
  (typeof BOT_ERROR_CODES)[keyof typeof BOT_ERROR_CODES];

export class BotSlugConflictError extends MegaStableConflictError {
  constructor(slug: string) {
    super(BOT_ERROR_CODES.SLUG_CONFLICT as unknown as MegaErrorCode);
    this.message = `Bot slug already exists: ${slug}`;
  }
}

export class BotDisabledError extends MegaStableConflictError {
  constructor(botId: string) {
    super(BOT_ERROR_CODES.DISABLED as unknown as MegaErrorCode);
    this.message = `Bot is disabled: ${botId}`;
  }
}

export class BotTokenLimitReachedError extends MegaStableConflictError {
  constructor(botId: string) {
    super(BOT_ERROR_CODES.TOKEN_LIMIT_REACHED as unknown as MegaErrorCode);
    this.message = `Bot active token limit (2) reached: ${botId}`;
  }
}

export class BotScopeDeniedError extends MegaForbiddenError {
  override readonly code =
    BOT_ERROR_CODES.SCOPE_DENIED as unknown as MegaErrorCode;

  constructor(message = "Bot grant lacks required scope") {
    super(message);
  }
}

export class BotPathDeniedError extends MegaForbiddenError {
  override readonly code =
    BOT_ERROR_CODES.PATH_DENIED as unknown as MegaErrorCode;

  constructor(message = "Bot grant lacks allowed repository path prefix") {
    super(message);
  }
}

export class BotDmForbiddenError extends MegaForbiddenError {
  override readonly code =
    BOT_ERROR_CODES.DM_FORBIDDEN as unknown as MegaErrorCode;

  constructor(message = "Bots are not permitted to access direct messages") {
    super(message);
  }
}

export interface BotRecord {
  id: string;
  slug: string;
  displayName: string;
  description: string | null;
  status: MegaBotStatus;
  allowedScopes: BotScope[];
  allowedPathPrefixes: string[];
  createdBy: string;
  disabledAt: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CreateBotInput {
  slug: string;
  displayName: string;
  description?: string | null;
  allowedScopes: readonly string[];
  allowedPathPrefixes?: readonly string[];
}

export interface UpdateBotInput {
  displayName?: string;
  description?: string | null;
  allowedScopes?: readonly string[];
  allowedPathPrefixes?: readonly string[];
}

export interface DeactivateBotResult {
  bot: BotRecord;
  revokedTokenCount: number;
  revokedGrantCount: number;
}

export const BOT_TOKEN_PREFIX = "mbot_";
export const BOT_MAX_ACTIVE_TOKENS = 2;

export interface BotTokenRecord {
  id: string;
  botId: string;
  label: string | null;
  tokenPrefix: string;
  createdBy: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface IssueBotTokenInput {
  label?: string | null;
}

export interface IssuedBotToken {
  token: BotTokenRecord;
  plaintextToken: string;
}

export interface VerifiedBotToken {
  token: BotTokenRecord;
  bot: BotRecord;
}

export const BOT_GRANT_PREFIX = "mgrant_";
export const BOT_GRANT_DEFAULT_TTL_SECONDS = 1800; // 30m
export const BOT_GRANT_MAX_TTL_SECONDS = 86400; // 24h

export interface IssueBotGrantInput {
  botId: string;
  label?: string | null;
  scopes: readonly string[];
  pathPrefixes?: readonly string[];
  resourceIds?: readonly string[];
  ttlSeconds?: number;
}

export interface ValidatedBotGrantRequest {
  bot: BotRecord;
  userId: string;
  label: string | null;
  scopes: BotScope[];
  pathPrefixes: string[];
  resourceIds: string[];
  ttlSeconds: number;
  expiresAt: Date;
}

export interface BotGrantRecord {
  id: string;
  botId: string;
  botSlug?: string;
  botDisplayName?: string;
  userId: string;
  label: string | null;
  grantPrefix: string;
  scopes: BotScope[];
  pathPrefixes: string[];
  resourceIds: string[];
  expiresAt: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

export interface IssuedBotGrant {
  grant: BotGrantRecord;
  plaintextGrant: string;
  ttlSeconds: number;
}
