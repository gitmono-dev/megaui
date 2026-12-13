import { MEGA_ERROR_CODES, MegaForbiddenError } from "@megaui/engine";
import { z } from "zod";

import { requireSystemAdmin, type WebActor } from "@/lib/system-admin/gate";
import { getMega2AdminStatus } from "./admin";
import { getCommonResultJson } from "./write-client";

export class Mega2CodeAdminRequiredError extends MegaForbiddenError {
  readonly code = MEGA_ERROR_CODES.MEGA2_CODE_ADMIN_REQUIRED;
  readonly status = 403;
  constructor() { super(MEGA_ERROR_CODES.MEGA2_CODE_ADMIN_REQUIRED); }
}

export class CodeAdminApiUnavailableError extends Error {
  readonly status = 503;
  readonly code = "CODE_ADMIN_API_UNAVAILABLE";
  constructor(message = "CODE_ADMIN_API_UNAVAILABLE") {
    super(message);
    // `mapMegaErrorToHttpResponse` maps this error to 503 by name.
    this.name = "CodeAdminApiUnavailableError";
  }
}

export class Mega2CodeAdminUnavailableError extends MegaForbiddenError {
  readonly code = MEGA_ERROR_CODES.MEGA2_CODE_ADMIN_UNAVAILABLE;
  readonly status = 403;
  constructor() { super(MEGA_ERROR_CODES.MEGA2_CODE_ADMIN_UNAVAILABLE); }
}

export interface SystemCodeActor {
  readonly systemActor: WebActor;
  readonly subject: string;
}

/** ADM-08: a system admin may manage code only through a Feishu session. */
export async function requireSystemCodeAdmin(headers: Headers): Promise<SystemCodeActor> {
  const systemActor = await requireSystemAdmin(headers);
  if (systemActor.kind !== "feishu") throw new Mega2CodeAdminUnavailableError();
  await requireCodeAdminAccess(headers);
  return { systemActor, subject: `fs_${systemActor.userId}` };
}

export async function requireCodeAdminAccess(headers: Headers): Promise<void> {
  let probe;
  try {
    probe = await getMega2AdminStatus(headers);
  } catch {
    throw new CodeAdminApiUnavailableError();
  }
  if (!probe.isAdmin) throw new Mega2CodeAdminRequiredError();
}

export async function readCodeAdmins(headers: Headers): Promise<{ readonly admins: readonly string[] }> {
  const actor = await requireSystemCodeAdmin(headers);
  void actor;
  return getCommonResultJson("/api/v1/admin/list", z.object({ admins: z.array(z.string()) }), { headers });
}
