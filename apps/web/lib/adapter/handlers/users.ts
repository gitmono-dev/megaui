import type { WorkspaceUserPresence } from "@megaui/core";
import { getDb } from "@megaui/database";
import { listAllPublicProfiles, MegaUnauthorizedError } from "@megaui/engine";

import { deleteUserPresence, isUsersOnlineMap, upsertUserPresence } from "@/lib/presence/store";
import { registerMegaRoute, type MegaDispatchContext } from "../dispatch";
import { resolveActorUserId } from "../session";
import { invalidRoute, only } from "./shared";

export function sortWorkspaceUsersWithPresence(
  users: readonly WorkspaceUserPresence[],
): WorkspaceUserPresence[] {
  return [...users].sort((left, right) => {
    if (left.isSelf !== right.isSelf) return left.isSelf ? -1 : 1;
    if (left.online !== right.online) return left.online ? -1 : 1;
    const byName = left.displayName.localeCompare(right.displayName, undefined, {
      sensitivity: "base",
    });
    if (byName !== 0) return byName;
    return left.username.localeCompare(right.username, undefined, {
      sensitivity: "base",
    });
  });
}

async function handleUsersGet(context: MegaDispatchContext): Promise<WorkspaceUserPresence[]> {
  const { segments, headers } = context;
  if (!only(segments, ["users"])) return invalidRoute(segments);
  const actorUserId = await resolveActorUserId(headers);
  if (!actorUserId) throw new MegaUnauthorizedError("Authentication required");

  const db = getDb();
  const profiles = await listAllPublicProfiles(db);
  const online = await isUsersOnlineMap(profiles.map(profile => profile.id), db);
  const mapped: WorkspaceUserPresence[] = profiles.map((profile) => ({
    ...profile,
    online: online.get(profile.id) ?? false,
    isSelf: profile.id === actorUserId,
  }));
  return sortWorkspaceUsersWithPresence(mapped);
}

async function handlePresencePost(context: MegaDispatchContext): Promise<unknown> {
  const { segments, headers } = context;
  const actorUserId = await resolveActorUserId(headers);
  if (!actorUserId) throw new MegaUnauthorizedError("Authentication required");

  if (only(segments, ["presence", "heartbeat"])) {
    await upsertUserPresence(actorUserId, getDb());
    return { ok: true, userId: actorUserId, online: true };
  }
  if (only(segments, ["presence", "offline"])) {
    await deleteUserPresence(actorUserId, getDb());
    return { ok: true, userId: actorUserId, online: false };
  }
  return invalidRoute(segments);
}

registerMegaRoute({
  match: (_method, segments) => segments[0] === "users" || segments[0] === "presence",
  handle: async (context) => {
    if (context.method === "GET" && context.segments[0] === "users") {
      return handleUsersGet(context);
    }
    if (context.method === "POST" && context.segments[0] === "presence") {
      return handlePresencePost(context);
    }
    return invalidRoute(context.segments);
  },
});
