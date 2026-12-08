import { afterEach, expect, it, vi } from "vitest";
import { createRemoteDocAccessResolver } from "./auth.js";

const resolve = createRemoteDocAccessResolver("http://website/api/internal/collab/access");
afterEach(() => { vi.unstubAllEnvs(); vi.unstubAllGlobals(); });

it.each([
  [{ allow: true, role: "owner", readOnly: false, reason: "editor" }, true, false],
  [{ allow: true, role: "viewer", readOnly: true, reason: "read_only" }, true, true],
  [{ allow: true, role: "viewer", reason: "read_only" }, false, true],
  [{ allow: false, role: "none", reason: "no_access" }, false, true],
] as const)("resolves the ACL response %j", async (reply, allow, readOnly) => {
  vi.stubEnv("MEGA_COLLAB_INTERNAL_TOKEN", "secret");
  const fetch = vi.fn(async () => Response.json(reply));
  vi.stubGlobal("fetch", fetch);
  expect(await resolve("d", "u")).toMatchObject({ allow, readOnly });
  expect(fetch).toHaveBeenCalledWith(expect.any(String), expect.objectContaining({
    body: JSON.stringify({ docId: "d", userId: "u" }),
    redirect: "error",
  }));
});
