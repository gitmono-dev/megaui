import { spawn } from "node:child_process";
import { once } from "node:events";
import { performance } from "node:perf_hooks";

import { HocuspocusProvider } from "@hocuspocus/provider";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import * as Y from "yjs";

import { mintCollabTicket } from "@megaui/core/collab/ticket";

import { createCollabServer } from "./server";

beforeEach(() => {
  vi.stubEnv("AUTH_MODE", undefined);
  vi.stubEnv("AUTH_PROVIDER", undefined);
  vi.stubEnv("MEGA_COLLAB_BIND", "127.0.0.1");
  vi.stubEnv("MEGA_COLLAB_AUTHZ_URL", undefined);
  vi.stubEnv("MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED", undefined);
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.restoreAllMocks();
});

describe("collab deployment lifecycle", () => {
  it("rejects the production dev flag even if an authz endpoint is configured", () => {
    vi.stubEnv("NODE_ENV", "production");
    vi.stubEnv("MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED", "1");
    vi.stubEnv("MEGA_COLLAB_AUTHZ_URL", "http://127.0.0.1:1");
    expect(() => createCollabServer()).toThrow("COLLAB_DEV_AUTH_FORBIDDEN_IN_PRODUCTION");
  });

  it("keeps authenticated development access available", async () => {
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED", "1");
    const secret = "collab-lifecycle-fixture";
    const handle = createCollabServer({ port: 0, quiet: true, ticketSecret: secret });
    const document = new Y.Doc();
    let provider: HocuspocusProvider | undefined;
    try {
      await handle.listen();
      let authenticated = false;
      provider = new HocuspocusProvider({
        url: `ws://127.0.0.1:${handle.server.address.port}`,
        name: "container:doc:lifecycle",
        token: mintCollabTicket("dev-user", secret),
        document,
        onAuthenticated: () => { authenticated = true; },
      });
      await vi.waitFor(() => expect(authenticated).toBe(true), { timeout: 3000 });
    } finally {
      provider?.destroy();
      document.destroy();
      await handle.destroy();
    }
  });

  it("does not mark the transport ready until the application finishes listening", async () => {
    const handle = createCollabServer({ port: 0, quiet: true });
    const listen = handle.server.listen.bind(handle.server);
    vi.spyOn(handle.server, "listen").mockImplementation(async () => {
      const instance = await listen();
      const response = await fetch(`http://127.0.0.1:${handle.server.address.port}/readyz`);
      expect(response.status).toBe(503);
      expect(await response.json()).toEqual({ status: "draining" });
      return instance;
    });
    try {
      await handle.listen();
    } finally {
      await handle.destroy();
    }
  });

  it("reports readiness only while listening and shares one in-flight shutdown", async () => {
    const handle = createCollabServer({ port: 0, quiet: true });
    const close = vi.spyOn(handle.server, "destroy");
    const probe = (path: string) => fetch(`http://127.0.0.1:${handle.server.address.port}${path}`);
    try {
      await handle.listen();
      const ready = await probe("/readyz");
      expect(ready.status).toBe(200);
      expect(await ready.json()).toEqual({ status: "ready" });
      const first = handle.destroy();
      expect(handle.destroy()).toBe(first);
      const [drain, live, head] = await Promise.all([
        probe("/readyz"),
        probe("/health"),
        fetch(`http://127.0.0.1:${handle.server.address.port}/readyz`, { method: "HEAD" }),
      ]);
      expect(head.status).toBe(503);
      expect(await head.text()).toBe("");
      expect(drain.status).toBe(503);
      expect(await drain.json()).toEqual({ status: "draining" });
      expect(live.status).toBe(200);
      await first;
      expect(close).toHaveBeenCalledTimes(1);
    } finally {
      await handle.destroy();
    }
  });

  it("does not turn an in-flight authorization into a permanent denial", async () => {
    const secret = "in-flight-access-fixture";
    const handle: ReturnType<typeof createCollabServer> = createCollabServer({
      port: 0,
      quiet: true,
      ticketSecret: secret,
      resolveDocAccess: async () => {
        void handle.destroy();
        return { allow: true, readOnly: false, role: "owner", reason: "editor" };
      },
    });
    const document = new Y.Doc();
    const authorized = vi.fn();
    const rejected = vi.fn();
    let provider: HocuspocusProvider | undefined;
    try {
      await handle.listen();
      provider = new HocuspocusProvider({
        url: `ws://127.0.0.1:${handle.server.address.port}`,
        name: "container:doc:in-flight",
        token: mintCollabTicket("dev-user", secret),
        document,
        onAuthenticated: authorized,
        onAuthenticationFailed: rejected,
      });
      await vi.waitFor(() => expect(authorized).toHaveBeenCalled(), { timeout: 3000 });
      expect(rejected).not.toHaveBeenCalled();
    } finally {
      provider?.destroy();
      document.destroy();
      await handle.destroy();
    }
  });

  it("retries a draining endpoint without a permanent authentication failure", async () => {
    const secret = "lifecycle-retry-fixture";
    const options = { quiet: true, ticketSecret: secret };
    vi.stubEnv("NODE_ENV", "development");
    vi.stubEnv("MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED", "1");
    const handle = createCollabServer({ ...options, port: 0 });
    const document = new Y.Doc();
    const rejected = vi.fn();
    const synced = vi.fn();
    const disconnected = vi.fn();
    let provider: HocuspocusProvider | undefined;
    let replacement: ReturnType<typeof createCollabServer> | undefined;
    try {
      await handle.listen();
      const port = handle.server.address.port;
      const draining = handle.destroy();
      provider = new HocuspocusProvider({
        url: `ws://127.0.0.1:${port}`,
        name: "container:doc:retry",
        token: mintCollabTicket("dev-user", secret),
        document,
        onAuthenticationFailed: rejected,
        onSynced: synced,
        onClose: disconnected,
      });
      await draining;
      expect(synced).not.toHaveBeenCalled();
      expect(rejected).not.toHaveBeenCalled();
      replacement = createCollabServer({ ...options, port });
      await replacement.listen();
      await vi.waitFor(() => expect(synced).toHaveBeenCalled(), { timeout: 7000 });
      expect(disconnected).toHaveBeenCalled();
      expect(rejected).not.toHaveBeenCalled();
    } finally {
      provider?.destroy();
      document.destroy();
      await replacement?.destroy();
      await handle.destroy();
    }
  }, 10_000);

  it.each([false, true])("handles repeated signals with stalled cleanup = %s", async (stall) => {
    // Keep the real CLI signal handlers. Bind an ephemeral port and observe
    // the underlying close call, optionally holding it past the deadline.
    const program = `
      import { Server } from "@hocuspocus/server";
      const listen = Server.prototype.listen;
      const destroy = Server.prototype.destroy;
      Server.prototype.listen = function () {
        this.configuration.port = 0;
        return listen.call(this).then((result) => {
          console.log("fixture port " + this.address.port);
          return result;
        });
      };
      Server.prototype.destroy = function () {
        console.log("observed destroy");
        if (${stall}) return new Promise(() => {});
        return destroy.call(this);
      };
      await import("./src/index.ts");
    `;
    const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", program], {
      cwd: new URL("../", import.meta.url),
      env: {
        ...process.env,
        NODE_ENV: stall ? "production" : "test",
        MEGA_COLLAB_DEV_ALLOW_AUTHENTICATED: stall ? "0" : "1",
        MEGA_COLLAB_INTERNAL_TOKEN: "lifecycle-cli-fixture",
        MEGA_COLLAB_QUIET: "1",
        MEGA_COLLAB_SHUTDOWN_TIMEOUT_MS: stall ? "800" : "4000",
      },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let output = "";
    child.stdout.on("data", (chunk) => { output += chunk; });
    child.stderr.on("data", (chunk) => { output += chunk; });
    const closed = once(child, "close");
    const document = new Y.Doc();
    let provider: HocuspocusProvider | undefined;
    const watchdog = setTimeout(() => child.kill("SIGKILL"), 10_000);
    try {
      await vi.waitFor(() => expect(output).toContain("listening on"), { timeout: 5000 });
      if (!stall) {
        const port = /fixture port (\d+)/.exec(output)?.[1];
        expect(port).toBeDefined();
        const synced = vi.fn();
        provider = new HocuspocusProvider({
          url: `ws://127.0.0.1:${port}`,
          name: "container:doc:active",
          token: mintCollabTicket("dev-user", "lifecycle-cli-fixture"),
          document,
          onSynced: synced,
        });
        await vi.waitFor(() => expect(synced).toHaveBeenCalled(), { timeout: 3000 });
      }
      const start = performance.now();
      expect(child.kill("SIGTERM")).toBe(true);
      await vi.waitFor(() => expect(output).toContain("shutting down"));
      expect(child.kill("SIGINT")).toBe(true);
      expect(await closed).toEqual([stall ? 1 : 0, null]);
      expect(performance.now() - start).toBeLessThan(stall ? 2500 : 4000);
      expect(output.match(/shutting down/g)).toHaveLength(1);
      expect(output.match(/observed destroy/g)).toHaveLength(1);
      expect(output.includes("shutdown timed out")).toBe(stall);
    } finally {
      clearTimeout(watchdog);
      provider?.destroy();
      document.destroy();
      if (child.exitCode === null && child.signalCode === null) child.kill("SIGKILL");
      await closed;
    }
  }, 15_000);
});
