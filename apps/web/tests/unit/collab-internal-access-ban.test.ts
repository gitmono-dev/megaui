// ADM-21: a collab ticket keeps its user ID after a ban, so the internal access check
// (`/api/internal/collab/access`, called by the collab server for every room join) must
// deny a banned user who previously had access. The route runs against the real collab
// authz service; only the ACL role and the ban columns are faked.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import type { CollabUserBanState } from "@megaui/engine";

const fake = vi.hoisted(() => ({
  bans: new Map<string, CollabUserBanState>(),
  resolveDocRole: vi.fn(async (_docId: string, userId: string | null | undefined) => (userId ? "owner" as const : "anonymous" as const)),
}));

vi.mock("@/lib/engine", async () => {
  const { createCollabAuthzService } = await import("@megaui/engine");
  const authz = createCollabAuthzService(
    { resolveDocRole: fake.resolveDocRole },
    { readUserBan: async userId => fake.bans.get(userId) ?? null },
  );
  return { getCollabDomain: () => ({ authz }) };
});

import { POST } from "@/app/api/internal/collab/access/route";

const TOKEN = "collab-internal-test-token";
const DENIED = { allow: false, readOnly: true, role: "none", reason: "no_access" };
const EDITOR = { allow: true, readOnly: false, role: "owner", reason: "editor" };

function access(userId: string, docId = "doc-1"): Promise<Response> {
  return POST(new Request("http://website/api/internal/collab/access", {
    method: "POST",
    headers: { authorization: `Bearer ${TOKEN}`, "content-type": "application/json" },
    body: JSON.stringify({ docId, userId }),
  }));
}

beforeEach(() => {
  vi.stubEnv("MEGA_COLLAB_INTERNAL_TOKEN", TOKEN);
  fake.bans.clear();
  fake.resolveDocRole.mockClear();
});

afterEach(() => {
  vi.unstubAllEnvs();
});

describe("/api/internal/collab/access for banned users", () => {
  it("denies a previously allowed user once banned, with the existing deny shape", async () => {
    const before = await access("user-1");
    expect(before.status).toBe(200);
    expect(await before.json()).toEqual(EDITOR);

    fake.bans.set("user-1", { banned: true, banExpires: null });
    const after = await access("user-1");
    expect(after.status).toBe(200);
    expect(await after.json()).toEqual(DENIED);
    expect(fake.resolveDocRole).toHaveBeenCalledTimes(1);
  });

  it("denies a ban that has not expired yet and allows one that has", async () => {
    fake.bans.set("user-1", { banned: true, banExpires: new Date(Date.now() + 60 * 60_000) });
    expect(await (await access("user-1")).json()).toEqual(DENIED);

    fake.bans.set("user-1", { banned: true, banExpires: new Date(Date.now() - 60_000) });
    expect(await (await access("user-1")).json()).toEqual(EDITOR);
  });

  it("only affects the banned user", async () => {
    fake.bans.set("user-1", { banned: true, banExpires: null });
    expect(await (await access("user-1")).json()).toEqual(DENIED);
    expect(await (await access("user-2")).json()).toEqual(EDITOR);
  });

  it("still requires the bridge bearer before reading any ban", async () => {
    fake.bans.set("user-1", { banned: true, banExpires: null });
    const response = await POST(new Request("http://website/api/internal/collab/access", {
      method: "POST",
      body: JSON.stringify({ docId: "doc-1", userId: "user-1" }),
    }));
    expect(response.status).toBe(401);
  });
});
