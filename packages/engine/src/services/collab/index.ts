import { eq } from "drizzle-orm";
import { user, type Database } from "@megaui/database";
import { createAclService, type AclService } from "../acl";
import {
  createCollabAuthzService,
  type CollabAuthzService,
  type CollabUserBanState,
} from "./authz";
import {
  createCollabTokenService,
  type CollabTokenConfig,
  type CollabTokenService,
} from "./token";

export {
  createCollabTokenService,
  type CollabTokenConfig,
  type CollabTokenEnv,
  type CollabTokenService,
  type MintedCollabToken,
} from "./token";
export {
  createCollabAuthzService,
  isUserBanActive,
  type CollabAuthzOptions,
  type CollabAuthzService,
  type CollabDocAccessReason,
  type CollabDocAccessResult,
  type CollabUserBanState,
} from "./authz";
export {
  createCollabInternalBridge,
  isCollabBridgeConfigured,
  resolveCollabInternalToken,
  resolveCollabInternalUrl,
  verifyInternalBridgeToken,
  type CollabBridgeEnv,
  type CollabInternalBridge,
  type CollabInternalBridgeConfig,
  type CollabInternalBridgeResult,
  type CollabInternalJsonOptions,
  type CollabInternalJsonResult,
  type CollabInternalRetryConfig,
} from "./internal-bridge";
export {
  acquireRoomLock,
  DEFAULT_ROOM_LOCK_TIMEOUT_MS,
  DEFAULT_ROOM_LOCK_TTL_MS,
  releaseRoomLock,
  verifyRoomLock,
  type AcquireRoomLockClientResult,
  type ReleaseRoomLockClientResult,
} from "./room-lock-client";

export interface CollabDomain {
  acl: AclService;
  token: CollabTokenService;
  authz: CollabAuthzService;
}

/** ADM-21: the `"user"` ban columns of `userId`, or `null` when there is no such user. */
export function createCollabUserBanReader(database: Database) {
  return async (userId: string): Promise<CollabUserBanState | null> => {
    const [row] = await database
      .select({ banned: user.banned, banExpires: user.banExpires })
      .from(user)
      .where(eq(user.id, userId))
      .limit(1);
    return row ?? null;
  };
}

/** Wires the collab-domain services against one `Database` (EG-13). */
export function createCollabDomain(
  database: Database,
  tokenConfig?: CollabTokenConfig,
): CollabDomain {
  const acl = createAclService(database);
  const token = createCollabTokenService(tokenConfig);
  const authz = createCollabAuthzService(acl, { readUserBan: createCollabUserBanReader(database) });
  return { acl, token, authz };
}
