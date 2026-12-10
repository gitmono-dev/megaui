// Mega2 Cedar ACL adapter: snake_case wire → camelCase domain, exact request shapes for
// every `/api/v1/admin/cedar*` endpoint, and Mega2's 409 / 400 / 403 / 503 answers as
// typed errors whose BFF mapping keeps Mega2's detail.
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { MegaForbiddenError } from "@megaui/engine";

import {
  addCedarRootAdmin,
  deleteCedarGroup,
  deleteCedarRepo,
  Mega2CedarConflictError,
  Mega2CedarRejectedError,
  putCedarGroup,
  putCedarRepo,
  readCedarAcl,
  removeCedarRootAdmin,
  replaceCedarAcl,
} from "@/lib/adapter/mega2/cedar-admin";
import { Mega2UnavailableError } from "@/lib/adapter/mega2/write-client";
import { mapMegaErrorToHttpResponse } from "@/lib/adapter/errors";

const BASE = "http://mega2.test";
const operator = new Headers({ cookie: "better-auth.session_token=op", authorization: "Bearer nope" });
const fetchMock = vi.fn<typeof fetch>();

const SNAPSHOT_WIRE = {
  revision: "a1b2c3d4e5f6a7b8",
  enforcement: "enforce",
  dirty: false,
  root_admins: ["fs_u-1"],
  users: [{ username: "fs_u-1", groups: ["admin"] }, { username: "bob", groups: ["matainer"] }],
  user_groups: [{ name: "admin", parents: [] }, { name: "matainer", parents: [] }, { name: "reader", parents: ["matainer"] }],
  repos: [
    { path: "/", is_private: false, admins: "admin", maintainers: "matainer", readers: "reader" },
    { path: "/project", is_private: true, admins: "admin", maintainers: "matainer", readers: "reader" },
  ],
};

function ok(data: unknown = SNAPSHOT_WIRE): Response {
  return new Response(JSON.stringify({ req_result: true, data, err_message: "" }), { status: 200 });
}

function fail(status: number, message: string): Response {
  return new Response(JSON.stringify({ req_result: false, data: null, err_message: message }), { status });
}

function call(index = 0) {
  const [url, init] = fetchMock.mock.calls[index]!;
  const parsed = new URL(String(url));
  return {
    path: parsed.pathname,
    query: Object.fromEntries(parsed.searchParams),
    method: init?.method,
    body: init?.body === undefined ? undefined : JSON.parse(String(init.body)),
    headers: new Headers(init?.headers),
  };
}

beforeEach(() => {
  vi.stubEnv("MEGA2_PUBLIC_BASE_URL", BASE);
  vi.stubGlobal("fetch", fetchMock);
  fetchMock.mockImplementation(async () => ok());
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
  fetchMock.mockReset();
});

describe("cedar-admin adapter", () => {
  it("reads the snapshot with the operator cookie only and maps it to camelCase", async () => {
    await expect(readCedarAcl(operator)).resolves.toEqual({
      revision: "a1b2c3d4e5f6a7b8",
      enforcement: "enforce",
      dirty: false,
      rootAdmins: ["fs_u-1"],
      users: SNAPSHOT_WIRE.users,
      userGroups: SNAPSHOT_WIRE.user_groups,
      repos: [
        { path: "/", isPrivate: false, admins: "admin", maintainers: "matainer", readers: "reader" },
        { path: "/project", isPrivate: true, admins: "admin", maintainers: "matainer", readers: "reader" },
      ],
    });
    const request = call();
    expect(request).toMatchObject({ path: "/api/v1/admin/cedar", method: "GET" });
    expect(request.headers.get("cookie")).toBe("better-auth.session_token=op");
    expect(request.headers.get("authorization")).toBeNull();
  });

  it("rejects a snapshot that breaks the pinned contract", async () => {
    fetchMock.mockResolvedValue(ok({ ...SNAPSHOT_WIRE, enforcement: "sometimes" }));
    await expect(readCedarAcl(operator)).rejects.toThrow(/pinned contract/);
  });

  it("sends each mutation in Mega2's wire shape", async () => {
    await replaceCedarAcl(operator, {
      expectedRevision: "rev-0",
      users: [{ username: "fs_u-1", groups: ["admin"] }],
      userGroups: [{ name: "admin", parents: [] }],
      repos: [{ path: "/", isPrivate: false, admins: "admin", maintainers: "admin", readers: "admin" }],
      commitMessage: "reset",
    });
    await addCedarRootAdmin(operator, { username: "fs_u-2", expectedRevision: "rev-1" });
    await removeCedarRootAdmin(operator, { username: "fs_u/2", expectedRevision: "rev-2" });
    await putCedarGroup(operator, { name: "reviewers", parents: ["reader"], members: ["fs_u-1"] });
    await deleteCedarGroup(operator, { name: "reviewers", expectedRevision: "rev-3" });
    await putCedarRepo(operator, { path: "/project", isPrivate: true, admins: "admin", maintainers: "matainer", readers: "reader" });
    await deleteCedarRepo(operator, { path: "/project", expectedRevision: "rev-4" });

    expect(call(0)).toMatchObject({
      path: "/api/v1/admin/cedar",
      method: "PUT",
      body: {
        expected_revision: "rev-0",
        users: [{ username: "fs_u-1", groups: ["admin"] }],
        user_groups: [{ name: "admin", parents: [] }],
        repos: [{ path: "/", is_private: false, admins: "admin", maintainers: "admin", readers: "admin" }],
        commit_message: "reset",
      },
    });
    expect(call(1)).toMatchObject({ path: "/api/v1/admin/cedar/root-admins", method: "POST", body: { username: "fs_u-2", expected_revision: "rev-1" } });
    expect(call(2)).toMatchObject({ path: "/api/v1/admin/cedar/root-admins/fs_u%2F2", method: "DELETE", query: { expected_revision: "rev-2" } });
    expect(call(3)).toMatchObject({ path: "/api/v1/admin/cedar/groups/reviewers", method: "PUT", body: { parents: ["reader"], members: ["fs_u-1"] } });
    expect(call(3).body).not.toHaveProperty("expected_revision");
    expect(call(4)).toMatchObject({ path: "/api/v1/admin/cedar/groups/reviewers", method: "DELETE", query: { expected_revision: "rev-3" } });
    expect(call(5)).toMatchObject({
      path: "/api/v1/admin/cedar/repos",
      method: "PUT",
      body: { path: "/project", is_private: true, admins: "admin", maintainers: "matainer", readers: "reader" },
    });
    expect(call(6)).toMatchObject({ path: "/api/v1/admin/cedar/repos", method: "DELETE", query: { path: "/project", expected_revision: "rev-4" } });
    for (let index = 0; index < 7; index += 1) {
      expect(call(index).headers.get("authorization")).toBeNull();
    }
  });

  it("omits expected_revision from a DELETE query when none is given", async () => {
    await deleteCedarGroup(operator, { name: "reviewers" });
    expect(call().query).toEqual({});
  });

  it("maps Mega2's 409 to Mega2CedarConflictError and keeps the detail through the BFF", async () => {
    fetchMock.mockResolvedValue(fail(409, "group reviewers is referenced by Repository /project"));
    const error = await deleteCedarGroup(operator, { name: "reviewers" }).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Mega2CedarConflictError);
    expect((error as Error).message).toBe("group reviewers is referenced by Repository /project");
    const http = mapMegaErrorToHttpResponse(error);
    expect(http.status).toBe(409);
    expect(http.body.error.code).toBe("MEGA2_CEDAR_CONFLICT");
    expect(http.body.error.message).toBe("Mega2 refused the access-control change: group reviewers is referenced by Repository /project");
  });

  it("maps 400/422 and a 2xx req_result:false to Mega2CedarRejectedError", async () => {
    for (const response of [fail(400, "unknown group ghost"), fail(422, "unknown group ghost"), fail(200, "unknown group ghost")]) {
      fetchMock.mockResolvedValueOnce(response);
      const error = await putCedarRepo(operator, { path: "/p", isPrivate: false, admins: "ghost", maintainers: "ghost", readers: "ghost" })
        .catch((caught: unknown) => caught);
      expect(error).toBeInstanceOf(Mega2CedarRejectedError);
      const http = mapMegaErrorToHttpResponse(error);
      expect(http.status).toBe(400);
      expect(http.body.error.message).toContain("unknown group ghost");
    }
  });

  it("keeps 403 as MegaForbiddenError and maps 503 to Mega2UnavailableError (BFF 503)", async () => {
    fetchMock.mockResolvedValueOnce(fail(403, "admin required"));
    await expect(readCedarAcl(operator)).rejects.toBeInstanceOf(MegaForbiddenError);
    fetchMock.mockResolvedValueOnce(fail(503, "cedar store is dirty"));
    const error = await readCedarAcl(operator).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(Mega2UnavailableError);
    expect((error as Error).message).toBe("cedar store is dirty");
    expect(mapMegaErrorToHttpResponse(error)).toMatchObject({ status: 503, body: { error: { code: "MEGA2_UNAVAILABLE" } } });
  });
});
