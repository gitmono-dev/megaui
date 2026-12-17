/**
 * Hocuspocus collab server factory (CS-01).
 */

import { randomUUID } from "node:crypto";
import { setTimeout as delay } from "node:timers/promises";
import { Server, type Hocuspocus } from "@hocuspocus/server";

import {
  allowAuthenticatedEditor,
  authenticateCollabConnection,
  CollabAuthError,
  createRemoteDocAccessResolver,
  denyAllDocAccess,
  isFeishuCollabMode,
  type CollabAuthContext,
  type ResolveDocAccess,
} from "./auth.js";
import { handleInternalRequest } from "./internal-api.js";
import { DocRoomLockManager } from "./room-lock.js";
import { parseRoomName } from "./rooms.js";

class CollabRejectionReasonError extends Error {
  readonly reason: "room-write-locked" | "doc-epoch-stale";

  constructor(reason: "room-write-locked" | "doc-epoch-stale", message: string) {
    super(message);
    this.name = "CollabRejectionReasonError";
    this.reason = reason;
  }
}

interface InternalCollabAuthContext extends CollabAuthContext {
  releaseAdmissionOnce?: () => void;
}

export interface CollabServerOptions {
  port?: number;
  quiet?: boolean;
  debounce?: number;
  maxDebounce?: number;
  resolveDocAccess?: ResolveDocAccess;
  /** Override ticket secret (tests). */
  ticketSecret?: string;
  maxDocuments?: number;
  maxConnections?: number;
}

export interface CollabServerHandle {
  server: Server;
  hocuspocus: Hocuspocus;
  port: number;
  listen: () => Promise<void>;
  destroy: () => Promise<void>;
  /** Live document count (GC-09). */
  documentCount: () => number;
  /** Live connection count across documents. */
  connectionCount: () => number;
}

function resolvePort(explicit?: number): number {
  if (explicit != null) return explicit;
  const fromEnv = Number(process.env.MEGA_COLLAB_PORT ?? process.env.PORT ?? 7002);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : 7002;
}

function resolveDebounce(explicit?: number): number {
  if (explicit != null) return explicit;
  const fromEnv = Number(process.env.MEGA_COLLAB_STORE_DEBOUNCE_MS ?? 2000);
  return Number.isFinite(fromEnv) && fromEnv >= 0 ? fromEnv : 2000;
}

function resolveLimit(envName: string, fallback: number, explicit?: number): number {
  if (explicit != null) return explicit;
  const fromEnv = Number(process.env[envName] ?? fallback);
  return Number.isFinite(fromEnv) && fromEnv > 0 ? fromEnv : fallback;
}

function resolveDefaultAuthz(explicit?: ResolveDocAccess): ResolveDocAccess {
  if (explicit) return explicit;
  const endpoint = process.env.MEGA_COLLAB_AUTHZ_URL?.trim();
  if (endpoint) return createRemoteDocAccessResolver(endpoint);
  if (process.env.MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED === "1") {
    return allowAuthenticatedEditor;
  }
  return denyAllDocAccess;
}

export function createCollabServer(options: CollabServerOptions = {}): CollabServerHandle {
  if (
    process.env.NODE_ENV === "production" &&
    process.env.MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED === "1"
  ) {
    throw new Error("COLLAB_DEV_AUTH_FORBIDDEN_IN_PRODUCTION");
  }

  const port = resolvePort(options.port);
  const debounce = resolveDebounce(options.debounce);
  const maxDebounce = options.maxDebounce ?? Math.max(debounce * 5, 10_000);
  const maxDocuments = resolveLimit("MEGA_COLLAB_MAX_DOCUMENTS", 512, options.maxDocuments);
  const maxConnections = resolveLimit(
    "MEGA_COLLAB_MAX_CONNECTIONS",
    1024,
    options.maxConnections,
  );
  const resolveDocAccess = resolveDefaultAuthz(options.resolveDocAccess);
  const ticketSecret = options.ticketSecret;
  // FSL-134: the mode is resolved once, here, by the shared rule set
  // (`resolveAuthMode` via `isFeishuCollabMode`). A pair it refuses throws its
  // `AuthModeError`, so the server is never built. Feishu and legacy then check
  // every connection the same way: an ordinary collab ticket, no enterprise
  // metadata, no policy reads.
  const feishuMode = isFeishuCollabMode({
    AUTH_MODE: process.env.AUTH_MODE,
    AUTH_PROVIDER: process.env.AUTH_PROVIDER,
  });

  let hocuspocusRef: Hocuspocus | null = null;
  let listening = false;
  let shutdown: Promise<void> | undefined;
  let connectionTotal = 0;
  const roomLocks = new DocRoomLockManager();

  const documentCount = (): number => hocuspocusRef?.documents.size ?? 0;
  const connectionCount = (): number => connectionTotal;

  const server = new Server<InternalCollabAuthContext>({
    name: "megaui-collab",
    port,
    address: process.env.MEGA_COLLAB_BIND?.trim() || "127.0.0.1",
    quiet: options.quiet ?? process.env.MEGA_COLLAB_QUIET === "1",
    stopOnSignals: false,
    debounce,
    maxDebounce,
    unloadImmediately: true,
    timeout: 60_000,
    async onUpgrade({ socket }) {
      if (shutdown) {
        // A transport disconnect is retryable. Rejecting authentication
        // would send a permanent permission denial to the editor.
        socket.destroy();
        return Promise.reject();
      }
    },
    async onAuthenticate(data) {
      const parsedRoom = parseRoomName(data.documentName);
      let admissionId: string | null = null;
      let admissionReleased = false;
      const releaseAdmissionOnce = () => {
        if (admissionReleased || !admissionId || !parsedRoom || parsedRoom.kind !== "container") {
          return;
        }
        admissionReleased = true;
        roomLocks.endAdmission(parsedRoom.containerId, admissionId);
      };

      try {
        if (connectionTotal >= maxConnections) {
          throw new Error("Collab connection limit reached");
        }
        if (documentCount() >= maxDocuments && !hocuspocusRef?.documents.has(data.documentName)) {
          throw new Error("Collab document limit reached");
        }

        // Pre-auth lock & epoch floor gate + per-connection admission registration (BOT-28)
        if (parsedRoom?.kind === "container") {
          if (parsedRoom.botWriteEpoch < roomLocks.getMinBotWriteEpoch(parsedRoom.containerId)) {
            throw new CollabRejectionReasonError(
              "doc-epoch-stale",
              `Document epoch ${parsedRoom.botWriteEpoch} is stale`,
            );
          }
          const candidateAdmissionId = randomUUID();
          const admission = roomLocks.beginAdmission(
            parsedRoom.containerId,
            candidateAdmissionId,
          );
          if (!admission.ok) {
            throw new CollabRejectionReasonError(
              "room-write-locked",
              `Document ${parsedRoom.containerId} is write-locked`,
            );
          }
          admissionId = candidateAdmissionId;
        }

        const context = await authenticateCollabConnection({
          documentName: data.documentName,
          token: data.token,
          secret: ticketSecret,
          resolveDocAccess,
        });

        // Post-auth synchronous re-check against lock & monotonic epoch floor (BOT-28)
        if (context.room.kind === "container") {
          if (
            context.room.botWriteEpoch < roomLocks.getMinBotWriteEpoch(context.room.containerId)
          ) {
            releaseAdmissionOnce();
            throw new CollabRejectionReasonError(
              "doc-epoch-stale",
              `Document epoch ${context.room.botWriteEpoch} is stale`,
            );
          }
          if (roomLocks.hasActiveLock(context.room.containerId)) {
            releaseAdmissionOnce();
            throw new CollabRejectionReasonError(
              "room-write-locked",
              `Document ${context.room.containerId} is write-locked`,
            );
          }
        }

        if (context.readOnly) {
          data.connectionConfig.readOnly = true;
        }
        // Count only after successful auth — Hocuspocus does not call
        // onDisconnect when onAuthenticate throws (failed auth leak).
        connectionTotal += 1;
        return {
          ...context,
          releaseAdmissionOnce,
        };
      } catch (error) {
        releaseAdmissionOnce();
        if (error instanceof CollabRejectionReasonError) {
          // Preserve error.reason verbatim for @hocuspocus/server wire protocol (BOT-28).
          throw error;
        }
        if (error instanceof CollabAuthError) {
          // Rewrap as a generic Error for the Hocuspocus boundary, but keep
          // the original as `cause` (ER-10 error contract / lint rule).
          throw new Error(error.message, { cause: error });
        }
        throw error;
      }
    },
    async connected({ context }) {
      context?.releaseAdmissionOnce?.();
    },
    async onDisconnect({ context }) {
      context?.releaseAdmissionOnce?.();
      connectionTotal = Math.max(0, connectionTotal - 1);
    },
    async onRequest({ request, response }) {
      const handled = await handleInternalRequest(request, response, {
        isReady: () => listening && !shutdown,
        getToken: () => ticketSecret ?? process.env.MEGA_COLLAB_INTERNAL_TOKEN,
        getHocuspocus: () => {
          if (!hocuspocusRef) throw new Error("Hocuspocus not ready");
          return hocuspocusRef;
        },
        getStats: () => ({
          documents: documentCount(),
          connections: connectionCount(),
        }),
        roomLocks,
      });
      if (handled) {
        return Promise.reject();
      }
    },
  });

  hocuspocusRef = server.hocuspocus;

  const destroy = (): Promise<void> => {
    // Hocuspocus closes the HTTP listener as soon as destroy starts.
    // Leave a short window for a final readiness probe before closing it.
    shutdown ??= (async () => {
      if (listening) await delay(250);
      await server.destroy();
    })();
    return shutdown;
  };

  const listen = async (): Promise<void> => {
    if (shutdown) throw new Error("COLLAB_DRAINING");
    await server.listen();
    if (shutdown) return;
    listening = true;
    console.log(
      `[collab-server] listening on ${port} (mode=${feishuMode ? "feishu" : "legacy"} debounce=${debounce}ms maxDocs=${maxDocuments} maxConn=${maxConnections})`,
    );
  };

  return {
    server,
    hocuspocus: server.hocuspocus,
    port,
    listen,
    destroy,
    documentCount,
    connectionCount,
  };
}
