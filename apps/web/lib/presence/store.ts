export const PRESENCE_TTL_MS = 45_000;

const STORE_KEY = Symbol.for("@megaui/presence/last-seen");

type PresenceGlobal = typeof globalThis & {
  [STORE_KEY]?: Map<string, number>;
};

function presenceMap(): Map<string, number> {
  const host = globalThis as PresenceGlobal;
  if (!host[STORE_KEY]) {
    host[STORE_KEY] = new Map<string, number>();
  }
  return host[STORE_KEY];
}

function pruneExpired(map: Map<string, number>, now: number): void {
  for (const [userId, lastSeen] of map.entries()) {
    if (now - lastSeen > PRESENCE_TTL_MS) {
      map.delete(userId);
    }
  }
}

export function markUserOnline(userId: string, now = Date.now()): void {
  if (!userId.trim()) return;
  const map = presenceMap();
  pruneExpired(map, now);
  map.set(userId, now);
}

export function markUserOffline(userId: string): void {
  if (!userId.trim()) return;
  presenceMap().delete(userId);
}

export function isUserOnline(userId: string, now = Date.now()): boolean {
  const map = presenceMap();
  const lastSeen = map.get(userId);
  if (lastSeen === undefined) return false;
  if (now - lastSeen > PRESENCE_TTL_MS) {
    map.delete(userId);
    return false;
  }
  return true;
}

export function getOnlineUserIds(now = Date.now()): string[] {
  const map = presenceMap();
  pruneExpired(map, now);
  return Array.from(map.keys());
}

export function resetPresenceStoreForTest(): void {
  presenceMap().clear();
}
