import { getPool } from "@megaui/database";
import { MegaForbiddenError, MegaUnauthorizedError } from "@megaui/engine";

import { describeWebAccess, type WebActor } from "@/lib/enterprise-session";

export type { WebActor };
import { getMega2AdminStatus } from "@/lib/adapter/mega2/admin";

export class SystemAdminGateUnavailableError extends Error {
  readonly status = 503;
  constructor() {
    super("SYSTEM_ADMIN_GATE_UNAVAILABLE");
    this.name = "SystemAdminGateUnavailableError";
  }
}

export interface SystemAdminMe {
  readonly systemAdmin: boolean;
  readonly systemAdminCredential?: "missing";
  readonly mega2CodeAdmin?: boolean;
  readonly mega2CodeAdminStatus?: "unavailable";
}

interface AdminRow {
  readonly role: string | null;
  readonly banned: boolean | null;
  readonly banExpires: Date | null;
  readonly credential: boolean;
}

export function isEffectiveSystemAdmin(row: Pick<AdminRow, "role" | "banned" | "banExpires">, now = new Date()): boolean {
  if (row.role !== "system_admin") return false;
  if (row.banned !== true) return true;
  return row.banExpires !== null && row.banExpires.getTime() < now.getTime();
}

export async function requireSystemAdmin(headers: Headers): Promise<WebActor> {
  const access = await describeWebAccess(headers);
  if (access.status === "unavailable") throw new SystemAdminGateUnavailableError();
  if (access.status === "impersonated") throw new MegaForbiddenError("SYSTEM_ADMIN_IMPERSONATED");
  if (access.status !== "actor") throw new MegaUnauthorizedError("A signed-in session is required");
  const row = await readAdminRow(access.actor.userId, access.actor.sessionId);
  if (!isEffectiveSystemAdmin(row) || !row.credential) {
    throw new MegaForbiddenError("SYSTEM_ADMIN_REQUIRED");
  }
  return access.actor;
}

export async function readSystemAdminMe(headers: Headers): Promise<SystemAdminMe> {
  const access = await describeWebAccess(headers);
  if (access.status === "unavailable") throw new SystemAdminGateUnavailableError();
  if (access.status === "impersonated") throw new MegaForbiddenError("SYSTEM_ADMIN_IMPERSONATED");
  if (access.status !== "actor") throw new MegaUnauthorizedError("A signed-in session is required");
  const row = await readAdminRow(access.actor.userId, access.actor.sessionId);
  const systemAdmin = isEffectiveSystemAdmin(row) && row.credential;
  const body: {
    systemAdmin: boolean;
    systemAdminCredential?: "missing";
    mega2CodeAdmin?: boolean;
    mega2CodeAdminStatus?: "unavailable";
  } = { systemAdmin };
  if (row.role === "system_admin" && !row.credential && row.banned !== true) {
    body.systemAdminCredential = "missing";
  }
  try {
    const probe = await getMega2AdminStatus(headers);
    body.mega2CodeAdmin = probe.isAdmin;
  } catch {
    body.mega2CodeAdminStatus = "unavailable";
  }
  return body;
}

async function readAdminRow(userId: string, sessionId: string): Promise<AdminRow> {
  try {
    const result = await getPool().query<{
      role: string | null;
      banned: boolean | null;
      ban_expires: Date | null;
      credential: string | null;
    }>(
      `select account.role, account.banned, account.ban_expires,
              credential.session_id as credential
         from "user" account
         left join system_admin_session credential
           on credential.session_id = $2 and credential.user_id = account.id
        where account.id = $1`,
      [userId, sessionId],
    );
    const row = result.rows[0];
    if (!row) throw new SystemAdminGateUnavailableError();
    return {
      role: row.role,
      banned: row.banned,
      banExpires: row.ban_expires,
      credential: row.credential !== null,
    };
  } catch (error) {
    if (error instanceof SystemAdminGateUnavailableError) throw error;
    throw new SystemAdminGateUnavailableError();
  }
}
