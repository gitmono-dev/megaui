import { MegaNotFoundError } from "@megaui/engine";
import { NextRequest } from "next/server";
import { afterEach, expect, it, vi } from "vitest";

import { POST } from "@/app/api/internal/collab/access/route";
import { authMiddleware } from "@/middlewares/auth";

const resolveDocAccess = vi.hoisted(() => vi.fn());
vi.mock("@/lib/engine", () => ({ getCollabDomain: () => ({ authz: { resolveDocAccess } }) }));

afterEach(() => { vi.unstubAllEnvs(); resolveDocAccess.mockReset(); });

function accessRequest(docId: string) {
  vi.stubEnv("MEGA_COLLAB_INTERNAL_TOKEN", "test-secret");
  return new Request("http://website/api/internal/collab/access", {
    method: "POST", headers: { authorization: "Bearer test-secret" },
    body: JSON.stringify({ userId: "u", docId }),
  });
}

it("requires a bridge bearer before consulting the document ACL", async () => {
  vi.stubEnv("MEGA_COLLAB_INTERNAL_TOKEN", "test-secret");
  const req = new NextRequest("http://website/api/internal/collab/access", { method: "POST" });
  expect(await authMiddleware(req)).toBeUndefined();
  expect((await POST(req)).status).toBe(401);
  expect(resolveDocAccess).not.toHaveBeenCalled();
});

it("rejects an empty document ID before consulting the ACL", async () => {
  expect((await POST(accessRequest(""))).status).toBe(400);
  expect(resolveDocAccess).not.toHaveBeenCalled();
});

it("passes the ticket identity and document to the authoritative ACL", async () => {
  const access = { allow: true, role: "viewer", readOnly: true, reason: "read_only" };
  resolveDocAccess.mockResolvedValue(access);
  const response = await POST(accessRequest("doc"));
  expect(response.status).toBe(200);
  expect(await response.json()).toEqual(access);
  expect(resolveDocAccess).toHaveBeenCalledWith("doc", "u");
});

it.each(["missing-a", "missing-b"])("denies access to %s without exposing the lookup error", async (docId) => {
  resolveDocAccess.mockRejectedValueOnce(new MegaNotFoundError("Document", docId));
  const response = await POST(accessRequest(docId));
  expect(resolveDocAccess).toHaveBeenCalledWith(docId, "u");
  expect(response.status).toBe(200);
  expect(await response.json()).toStrictEqual({
    allow: false, readOnly: true, role: "none", reason: "no_access",
  });
});

it("propagates an unrelated error with the same code", async () => {
  const error = Object.assign(new Error("lookup failed"), { code: "MEGA_NOT_FOUND" });
  resolveDocAccess.mockRejectedValueOnce(error);
  await expect(POST(accessRequest("doc"))).rejects.toBe(error);
});

it("propagates database failures", async () => {
  const error = new Error("database unavailable");
  resolveDocAccess.mockRejectedValueOnce(error);
  await expect(POST(accessRequest("doc"))).rejects.toBe(error);
});
