import { getDb, user, userPresence } from "@megaui/database";
import { eq, sql } from "drizzle-orm";

export const PRESENCE_TTL_MS = 45_000;

export async function upsertUserPresence(userId: string, db = getDb()): Promise<void> {
  if (!userId.trim()) return;
  // Keep the parent alive until the insert commits. A concurrent deletion either
  // removes this heartbeat by cascade or leaves the SELECT with no source row.
  await db.execute(sql`
    INSERT INTO ${userPresence} (user_id, last_seen_at)
    SELECT ${user.id}, statement_timestamp() FROM ${user}
    WHERE ${user.id} = ${userId}
    FOR KEY SHARE
    ON CONFLICT (user_id) DO UPDATE SET last_seen_at = EXCLUDED.last_seen_at
    WHERE ${userPresence.lastSeenAt} < EXCLUDED.last_seen_at
  `);
}

export async function deleteUserPresence(userId: string, db = getDb()): Promise<void> {
  if (!userId.trim()) return;
  await db.delete(userPresence).where(eq(userPresence.userId, userId));
}

export async function listOnlineUserIds(userIds: readonly string[], db = getDb()): Promise<string[]> {
  const ids = [...new Set(userIds.filter(id => id.trim()))];
  if (!ids.length) return [];
  const rows = await db.select({ userId: userPresence.userId }).from(userPresence).where(sql`
    ${userPresence.userId} = ANY(${sql.param(ids)}::text[])
    AND ${userPresence.lastSeenAt} >= statement_timestamp() - ${PRESENCE_TTL_MS} * interval '1 millisecond'
  `);
  return rows.map(row => row.userId);
}

export async function isUsersOnlineMap(userIds: readonly string[], db = getDb()): Promise<Map<string, boolean>> {
  const online = new Set(await listOnlineUserIds(userIds, db));
  return new Map(userIds.map(id => [id, online.has(id)]));
}
