/**
 * collab-server CLI entry (CS-01): Hocuspocus on MEGA_COLLAB_PORT (default 7002).
 */

export type { CollabServerHandle, CollabServerOptions } from "./server.js";

async function main(): Promise<void> {
  const { createCollabServer } = await import("./server.js");
  const handle = createCollabServer();

  const configured = Number(process.env.MEGA_COLLAB_SHUTDOWN_TIMEOUT_MS);
  const timeoutMs = Number.isInteger(configured) && configured >= 500 && configured <= 60_000
    ? configured
    : 10_000;
  let stopping = false;
  const shutdown = async (signal: string) => {
    if (stopping) return;
    stopping = true;
    process.exitCode = 1;
    const deadline = setTimeout(() => {
      console.error("[collab-server] shutdown timed out");
      process.exit(1);
    }, timeoutMs);
    deadline.unref();
    console.log(`[collab-server] ${signal} received, shutting down…`);
    try {
      await handle.destroy();
    } catch (error) {
      console.error("[collab-server] shutdown error", error);
      process.exit(1);
    } finally {
      clearTimeout(deadline);
    }
    process.exit(0);
  };

  process.on("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.on("SIGTERM", () => {
    void shutdown("SIGTERM");
  });

  await handle.listen();
}

main().catch((error) => {
  console.error("[collab-server] fatal", error);
  process.exit(1);
});
