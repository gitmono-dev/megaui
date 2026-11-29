import { z } from "zod";

import { requireSystemCodeAdmin } from "./code-gate";
import { getCommonResultJson } from "./write-client";

export async function readPushQueue(headers: Headers): Promise<{
  readonly snapshot: unknown;
  readonly metrics: unknown;
}> {
  await requireSystemCodeAdmin(headers);
  // Both reads must succeed. A failed read never keeps the other's old page state.
  const [snapshot, metrics] = await Promise.all([
    getCommonResultJson("/api/v1/push-queue/snapshot", z.unknown(), { headers }),
    getCommonResultJson("/api/v1/push-queue/metrics", z.unknown(), { headers }),
  ]);
  return { snapshot, metrics };
}
