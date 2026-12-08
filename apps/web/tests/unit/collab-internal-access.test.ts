import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";

import { POST } from "@/app/api/internal/collab/access/route";
import { authMiddleware } from "@/middlewares/auth";

const resolveDocAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/engine", () => ({ getCollabDomain: () => ({ authz: { resolveDocAccess } }) }));

afterEach(() => { vi.unstubAllEnvs(); vi.clearAllMocks(); });

it("requires a bridge bearer before consulting the document ACL", async () => {
  vi.stubEnv("MEGA_COLLAB_INTERNAL_TOKEN", "test-secret");
  const req = new NextRequest("http://website/api/internal/collab/access", { method: "POST" });
  expect(await authMiddleware(req)).toBeUndefined();
  expect((await POST(req)).status).toBe(401);
  expect(resolveDocAccess).not.toHaveBeenCalled();
});

it("passes the ticket identity and document to the authoritative ACL", async () => {
  vi.stubEnv("MEGA_COLLAB_INTERNAL_TOKEN", "test-secret");
  const access = { allow: true, role: "viewer", readOnly: true, reason: "read_only" };
  resolveDocAccess.mockResolvedValue(access);
  const response = await POST(new Request("http://website/api/internal/collab/access", {
    method: "POST", headers: { authorization: "Bearer test-secret" },
    body: JSON.stringify({ userId: "u", docId: "doc" }),
  }));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(access);
  expect(resolveDocAccess).toHaveBeenCalledWith("doc", "u");
});
