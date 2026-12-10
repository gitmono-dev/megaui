// Cedar ACL service: gate first (a refused gate calls nothing and audits nothing), names
// validated before Mega2 is called, principals resolved to local users (an ambiguous one
// stays unresolved), and one audit row per change attempt with the right outcome.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MegaBadRequestError, MegaForbiddenError } from "@megaui/engine";

const gate = vi.hoisted(() => ({ refuse: null as Error | null, calls: 0 }));
vi.mock("@/lib/adapter/mega2/code-gate", () => ({
  requireSystemCodeAdmin: async () => {
    gate.calls += 1;
    if (gate.refuse) throw gate.refuse;
    return { systemActor: { kind: "feishu", userId: "admin-1", sessionId: "s-1" }, subject: "fs_admin-1" };
  },
  readCodeAdmins: async () => ({ admins: ["fs_u-1", "ghost", "dup"] }),
}));

const db = vi.hoisted(() => ({
  users: [] as { id: string; name: string; email: string | null; feishu_bound: boolean }[],
  audits: [] as unknown[][],
  failAudit: false,
}));
vi.mock("@megaui/database", async importOriginal => ({
  ...(await importOriginal<typeof import("@megaui/database")>()),
  getPool: () => ({
    query: async (sql: string, params: unknown[] = []) => {
      const text = sql.replace(/\s+/g, " ").trim();
      if (text.startsWith("insert into system_admin_audit")) {
        if (db.failAudit) throw new Error("audit unavailable");
        db.audits.push(params);
        return { rowCount: 1, rows: [] };
      }
      if (text.includes("where account.id = $1")) {
        return { rowCount: 1, rows: db.users.filter(user => user.id === params[0]) };
      }
      if (text.startsWith("select account.id, account.name, account.email")) {
        return { rowCount: db.users.length, rows: db.users };
      }
      throw new Error(`unexpected query: ${text}`);
    },
  }),
}));

import {
  addCedarRootAdminForAdmin,
  assertCedarRepoPath,
  CEDAR_AUDIT_ACTIONS,
  deleteCedarGroupForAdmin,
  deleteCedarRepoForAdmin,
  putCedarGroupForAdmin,
  putCedarRepoForAdmin,
  readCedarAclForAdmin,
  readCodeAdminsForAdmin,
  removeCedarRootAdminForAdmin,
} from "@/lib/system-admin/cedar-acl";

const BASE = "http://mega2.test";
const headers = new Headers({ cookie: "better-auth.session_token=op" });
const fetchMock = vi.fn<typeof fetch>();
const WIRE = {
  revision: "rev-1",
  enforcement: "shadow",
  dirty: true,
  root_admins: ["fs_u-1"],
  users: [{ username: "fs_u-1", groups: ["admin"] }, { username: "ghost", groups: ["reader"] }, { username: "dup", groups: [] }],
  user_groups: [{ name: "admin", parents: [] }, { name: "reader", parents: [] }],
  repos: [{ path: "/", is_private: false, admins: "admin", maintainers: "admin", readers: "reader" }],
};

function ok(): Response {
  return new Response(JSON.stringify({ req_result: true, data: WIRE, err_message: "" }), { status: 200 });
}

function auditRow(index = 0) {
  const [, actorUserId, action, targetUserId, targetRef, result, reasonCode] = db.audits[index]!;
  return { actorUserId, action, targetUserId, targetRef, result, reasonCode };
}

beforeEach(() => {
  gate.refuse = null;
  gate.calls = 0;
  db.audits = [];
  db.failAudit = false;
  db.users = [
    { id: "u-1", name: "Ada Feishu", email: "ada@example.test", feishu_bound: true },
    // Two legacy users who both derive `dup`: the principal must stay unresolved.
    { id: "u-2", name: "dup", email: "x@example.test", feishu_bound: false },
    { id: "u-3", name: "dup", email: "y@example.test", feishu_bound: false },
  ];
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", BASE);
  vi.stubEnv("AUTH_MODE", "legacy");
  vi.stubEnv("AUTH_PROVIDER", "");
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => ok());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  fetchMock.mockReset();
});

describe("readCedarAclForAdmin", () => {
  it("answers the snapshot plus every principal resolved to a single local user (or not at all)", async () => {
    const view = await readCedarAclForAdmin(headers);
    expect(view).toMatchObject({ revision: "rev-1", enforcement: "shadow", dirty: true, rootAdmins: ["fs_u-1"] });
    expect(view.resolvedUsers).toEqual([
      { principal: "fs_u-1", userId: "u-1", displayName: "Ada Feishu", email: "ada@example.test" },
      { principal: "ghost", userId: null, displayName: null, email: null },
      { principal: "dup", userId: null, displayName: null, email: null },
    ]);
    expect(db.audits).toEqual([]);
  });

  it("calls nothing when the code gate refuses", async () => {
    gate.refuse = new MegaForbiddenError("MEGA2_CODE_ADMIN_REQUIRED");
    await expect(readCedarAclForAdmin(headers)).rejects.toBe(gate.refuse);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});

describe("readCodeAdminsForAdmin", () => {
  it("keeps the raw admins list and adds resolved entries", async () => {
    await expect(readCodeAdminsForAdmin(headers)).resolves.toEqual({
      admins: ["fs_u-1", "ghost", "dup"],
      adminEntries: [
        { principal: "fs_u-1", userId: "u-1", displayName: "Ada Feishu", email: "ada@example.test" },
        { principal: "ghost", userId: null, displayName: null, email: null },
        { principal: "dup", userId: null, displayName: null, email: null },
      ],
    });
  });
});

describe("Cedar ACL mutations", () => {
  it("adds a root admin by local user ID as their fs_ principal and audits success", async () => {
    const view = await addCedarRootAdminForAdmin(headers, { userId: "u-1", expectedRevision: "rev-1" });
    expect(view.revision).toBe("rev-1");
    expect(gate.calls).toBe(1);
    const [url, init] = fetchMock.mock.calls[0]!;
    expect(String(url)).toBe(`${BASE}/api/v1/admin/cedar/root-admins`);
    expect(JSON.parse(String(init?.body))).toEqual({ username: "fs_u-1", expected_revision: "rev-1" });
    expect(auditRow()).toEqual({
      actorUserId: "admin-1",
      action: CEDAR_AUDIT_ACTIONS.rootAdminAdd,
      targetUserId: "u-1",
      targetRef: "fs_u-1",
      result: "success",
      reasonCode: "ADD",
    });
  });

  it("adds a raw principal and refuses __anonymous__ or unsafe names before calling Mega2", async () => {
    await addCedarRootAdminForAdmin(headers, { principal: "svc-bot" });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ username: "svc-bot" });
    for (const principal of ["__anonymous__", "a b", 'x"y', "User::\"x\"", ""]) {
      await expect(addCedarRootAdminForAdmin(headers, { principal })).rejects.toBeInstanceOf(MegaBadRequestError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("audits a Mega2 409 as rejected (with its detail kept on the error) and rethrows it", async () => {
    fetchMock.mockResolvedValue(new Response(
      JSON.stringify({ req_result: false, data: null, err_message: "cannot remove the last root admin" }),
      { status: 409 },
    ));
    const error = await removeCedarRootAdminForAdmin(headers, { username: "fs_u-1" }).catch((caught: unknown) => caught);
    expect((error as Error).name).toBe("Mega2CedarConflictError");
    expect((error as Error).message).toBe("cannot remove the last root admin");
    expect(auditRow()).toMatchObject({
      action: CEDAR_AUDIT_ACTIONS.rootAdminRemove,
      targetRef: "fs_u-1",
      result: "rejected",
      reasonCode: "MEGA2_CEDAR_CONFLICT",
    });
  });

  it("audits an unavailable Mega2 as upstream_failed", async () => {
    fetchMock.mockResolvedValue(new Response("down", { status: 503 }));
    await expect(deleteCedarGroupForAdmin(headers, { name: "reviewers" })).rejects.toThrow();
    expect(auditRow()).toMatchObject({ action: CEDAR_AUDIT_ACTIONS.groupDelete, result: "upstream_failed", reasonCode: "MEGA2_UNAVAILABLE" });
  });

  it("validates group names, parents and members before Mega2 is called", async () => {
    await putCedarGroupForAdmin(headers, { name: " reviewers ", parents: ["reader", "reader"], members: ["fs_u-1", "fs_u-1"] });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toEqual({ parents: ["reader"], members: ["fs_u-1"] });
    expect(String(fetchMock.mock.calls[0]![0])).toBe(`${BASE}/api/v1/admin/cedar/groups/reviewers`);
    expect(auditRow()).toMatchObject({ targetRef: "reviewers", reasonCode: "PUT:parents=1,members=1" });

    for (const input of [
      { name: "bad name", parents: [], members: [] },
      { name: 'x"y', parents: [], members: [] },
      { name: "loop", parents: ["loop"], members: [] },
      { name: "ok", parents: ["UserGroup::admin"], members: [] },
      { name: "ok", parents: [], members: ["__anonymous__"] },
    ]) {
      await expect(putCedarGroupForAdmin(headers, input)).rejects.toBeInstanceOf(MegaBadRequestError);
    }
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it("canonicalizes directory paths and protects the root rule", async () => {
    expect(assertCedarRepoPath("/")).toBe("/");
    expect(assertCedarRepoPath(" /project//sub/ ")).toBe("/project/sub");
    for (const path of ["project", "/a/../b", "/a/./b", '/a"b']) {
      expect(() => assertCedarRepoPath(path)).toThrow(MegaBadRequestError);
    }
    await putCedarRepoForAdmin(headers, { path: "/project/", isPrivate: true, admins: "admin", maintainers: "admin", readers: "reader" });
    expect(JSON.parse(String(fetchMock.mock.calls[0]![1]?.body))).toMatchObject({ path: "/project", is_private: true });
    await expect(deleteCedarRepoForAdmin(headers, { path: "/" })).rejects.toBeInstanceOf(MegaBadRequestError);
    await expect(deleteCedarRepoForAdmin(headers, { path: "//" })).rejects.toBeInstanceOf(MegaBadRequestError);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    await deleteCedarRepoForAdmin(headers, { path: "/project", expectedRevision: "rev-1" });
    expect(new URL(String(fetchMock.mock.calls[1]![0])).searchParams.get("path")).toBe("/project");
  });

  it("gates before validating, so a non-admin learns nothing from validation", async () => {
    gate.refuse = new MegaForbiddenError("MEGA2_CODE_ADMIN_REQUIRED");
    await expect(putCedarGroupForAdmin(headers, { name: "bad name", parents: [], members: [] })).rejects.toBe(gate.refuse);
    await expect(deleteCedarRepoForAdmin(headers, { path: "/" })).rejects.toBe(gate.refuse);
    await expect(addCedarRootAdminForAdmin(headers, { userId: "missing" })).rejects.toBe(gate.refuse);
    expect(fetchMock).not.toHaveBeenCalled();
    expect(db.audits).toEqual([]);
  });

  it("still answers the change when the audit row cannot be written", async () => {
    db.failAudit = true;
    const log = vi.spyOn(console, "error").mockImplementation(() => {});
    await expect(putCedarRepoForAdmin(headers, { path: "/p", isPrivate: false, admins: "admin", maintainers: "admin", readers: "reader" }))
      .resolves.toMatchObject({ revision: "rev-1" });
    expect(log).toHaveBeenCalledWith("SYSTEM_ADMIN_AUDIT_WRITE_FAILED");
  });
});
