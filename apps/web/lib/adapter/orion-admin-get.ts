import { isOrion2Configured, getTask, OrionConfigError } from "@megaui/engine/services/orion2";

import { requireSystemAdmin } from "@/lib/system-admin/gate";

export async function getOrionTaskForSystemAdmin(headers: Headers, taskId: string) {
  await requireSystemAdmin(headers);
  if (!isOrion2Configured()) {
    throw new OrionConfigError("ORION2_BASE_URL is not configured");
  }
  // System admin uses task.read, never authorizeClRead. The response carries no Authorization or secret.
  return getTask(taskId);
}
