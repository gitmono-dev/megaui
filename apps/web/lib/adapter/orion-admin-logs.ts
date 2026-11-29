import { isOrion2Configured, openAttemptLogStream, OrionConfigError } from "@megaui/engine/services/orion2";

import { requireSystemAdmin } from "@/lib/system-admin/gate";

export async function followOrionLogsForSystemAdmin(input: {
  readonly headers: Headers;
  readonly attemptId: string;
  readonly after?: string;
  readonly signal?: AbortSignal;
}): Promise<Response> {
  await requireSystemAdmin(input.headers);
  if (!isOrion2Configured()) {
    throw new OrionConfigError("ORION2_BASE_URL is not configured");
  }
  const controller = new AbortController();
  if (input.signal?.aborted) controller.abort();
  else input.signal?.addEventListener("abort", () => controller.abort(), { once: true });
  const response = await openAttemptLogStream(input.attemptId, {
    after: input.after,
    signal: controller.signal,
  });

  // Once the stream is established, revoke must stop the upstream within 20s even if the browser cookie remains.
  const roleCheck = setInterval(() => {
    void requireSystemAdmin(input.headers).catch(() => {
      clearInterval(roleCheck);
      controller.abort();
    });
  }, 5_000);
  setTimeout(() => clearInterval(roleCheck), 20_000);
  return response;
}
