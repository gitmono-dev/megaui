import { describe, expect, it, vi } from "vitest";
import { MegaForbiddenError, MegaUnauthorizedError } from "../../errors";
import type { AclRole, AclService } from "../acl";
import { createCollabAuthzService, isUserBanActive, type CollabUserBanState } from "./authz";

function fakeAclFor(role: AclRole): Pick<AclService, "resolveDocRole"> {
  return {
    resolveDocRole: async () => role,
  };
}

const DOC_ID = "doc_1";
const USER_ID = "usr_1";

describe("createCollabAuthzService (EG-13)", () => {
  it("mirrors the EG-02 role×action matrix for doc room read/write access", () => {
    const cases: Array<{
      role: AclRole;
      allow: boolean;
      readOnly: boolean;
      reason: string;
    }> = [
      { role: "anonymous", allow: false, readOnly: true, reason: "unauthenticated" },
      { role: "none", allow: false, readOnly: true, reason: "no_access" },
      { role: "member", allow: true, readOnly: true, reason: "read_only" },
      { role: "admin", allow: true, readOnly: false, reason: "editor" },
      { role: "owner", allow: true, readOnly: false, reason: "editor" },
    ];

    return Promise.all(
      cases.map(async ({ role, allow, readOnly, reason }) => {
        const authz = createCollabAuthzService(fakeAclFor(role));
        const access = await authz.resolveDocAccess(DOC_ID, USER_ID);
        expect(access, role).toEqual({ allow, readOnly, role, reason });
      }),
    );
  });

  it("assertCanJoin rejects unauthenticated with 401 and non-members with 403 (fail closed)", async () => {
    const anon = createCollabAuthzService(fakeAclFor("anonymous"));
    await expect(anon.assertCanJoin(DOC_ID, null)).rejects.toBeInstanceOf(
      MegaUnauthorizedError,
    );

    const none = createCollabAuthzService(fakeAclFor("none"));
    await expect(none.assertCanJoin(DOC_ID, USER_ID)).rejects.toBeInstanceOf(
      MegaForbiddenError,
    );
  });

  it("assertCanJoin resolves for member/admin/owner", async () => {
    for (const role of ["member", "admin", "owner"] as const) {
      const authz = createCollabAuthzService(fakeAclFor(role));
      await expect(authz.assertCanJoin(DOC_ID, USER_ID)).resolves.toMatchObject({
        allow: true,
        role,
      });
    }
  });

  it("EG-13 AC2: a member can join (mint succeeds elsewhere) but write is denied fail-closed", async () => {
    const authz = createCollabAuthzService(fakeAclFor("member"));
    await expect(authz.assertCanJoin(DOC_ID, USER_ID)).resolves.toMatchObject({
      allow: true,
      readOnly: true,
    });
    await expect(authz.assertCanWrite(DOC_ID, USER_ID)).rejects.toBeInstanceOf(
      MegaForbiddenError,
    );
  });

  it("assertCanWrite resolves for admin/owner and still fail-closed for anonymous/none", async () => {
    for (const role of ["admin", "owner"] as const) {
      const authz = createCollabAuthzService(fakeAclFor(role));
      await expect(authz.assertCanWrite(DOC_ID, USER_ID)).resolves.toMatchObject({
        allow: true,
        readOnly: false,
      });
    }

    const anon = createCollabAuthzService(fakeAclFor("anonymous"));
    await expect(anon.assertCanWrite(DOC_ID, null)).rejects.toBeInstanceOf(
      MegaUnauthorizedError,
    );

    const none = createCollabAuthzService(fakeAclFor("none"));
    await expect(none.assertCanWrite(DOC_ID, USER_ID)).rejects.toBeInstanceOf(
      MegaForbiddenError,
    );
  });
});

describe("ADM-21 banned users are denied collab access", () => {
  const NOW = new Date("2026-12-10T12:00:00Z");
  const DENIED = { allow: false, readOnly: true, role: "none", reason: "no_access" };

  function authzWithBan(role: AclRole, ban: CollabUserBanState | null) {
    const resolveDocRole = vi.fn(async () => role);
    const readUserBan = vi.fn(async () => ban);
    const authz = createCollabAuthzService({ resolveDocRole }, { readUserBan, now: () => NOW });
    return { authz, resolveDocRole, readUserBan };
  }

  it("isUserBanActive: banned with no expiry or a future expiry; never otherwise", () => {
    expect(isUserBanActive({ banned: true, banExpires: null }, NOW)).toBe(true);
    expect(isUserBanActive({ banned: true, banExpires: new Date(NOW.getTime() + 1) }, NOW)).toBe(true);
    expect(isUserBanActive({ banned: true, banExpires: NOW }, NOW)).toBe(false);
    expect(isUserBanActive({ banned: true, banExpires: new Date(NOW.getTime() - 1) }, NOW)).toBe(false);
    expect(isUserBanActive({ banned: false, banExpires: null }, NOW)).toBe(false);
    expect(isUserBanActive({ banned: null, banExpires: null }, NOW)).toBe(false);
    expect(isUserBanActive(null, NOW)).toBe(false);
  });

  it("denies an owner with an active ban using the existing no_access shape, before the doc lookup", async () => {
    for (const banExpires of [null, new Date(NOW.getTime() + 60_000)]) {
      const { authz, resolveDocRole, readUserBan } = authzWithBan("owner", { banned: true, banExpires });
      expect(await authz.resolveDocAccess(DOC_ID, USER_ID)).toEqual(DENIED);
      expect(readUserBan).toHaveBeenCalledWith(USER_ID);
      expect(resolveDocRole).not.toHaveBeenCalled();
      await expect(authz.assertCanJoin(DOC_ID, USER_ID)).rejects.toBeInstanceOf(MegaForbiddenError);
      await expect(authz.assertCanWrite(DOC_ID, USER_ID)).rejects.toBeInstanceOf(MegaForbiddenError);
    }
  });

  it("keeps access for an expired ban, an unbanned user, and a missing user row", async () => {
    for (const ban of [
      { banned: true, banExpires: new Date(NOW.getTime() - 60_000) },
      { banned: false, banExpires: null },
      null,
    ]) {
      const { authz } = authzWithBan("admin", ban);
      expect(await authz.resolveDocAccess(DOC_ID, USER_ID)).toEqual({ allow: true, readOnly: false, role: "admin", reason: "editor" });
    }
  });

  it("does not read a ban for an anonymous caller", async () => {
    const { authz, readUserBan } = authzWithBan("anonymous", { banned: true, banExpires: null });
    expect(await authz.resolveDocAccess(DOC_ID, null)).toEqual({ allow: false, readOnly: true, role: "anonymous", reason: "unauthenticated" });
    expect(await authz.resolveDocAccess(DOC_ID, "  ")).toMatchObject({ reason: "unauthenticated" });
    expect(readUserBan).not.toHaveBeenCalled();
  });

  it("fails closed when the ban lookup fails", async () => {
    const authz = createCollabAuthzService(fakeAclFor("owner"), {
      readUserBan: async () => {
        throw new Error("database unavailable");
      },
    });
    await expect(authz.resolveDocAccess(DOC_ID, USER_ID)).rejects.toThrow("database unavailable");
  });
});
