// Cedar ACL management BFF (contract, real PostgreSQL + a fake Mega2 holding an in-memory
// Cedar ACL): the registered `/api/mega/system-admin/cedar*` and `code-admins` routes gate on
// the code admin, forward only the operator cookie, resolve principals against the `"user"`
// table, write one `system_admin_audit` row per change attempt, and surface Mega2's 409/400
// refusals (last root admin, referenced group, stale revision, unknown group) with detail.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import type { AddressInfo } from "node:net";

import { afterAll, describe, expect, it, vi } from "vitest";

vi.mock("@/lib/system-admin/gate", async importOriginal => ({
  ...(await importOriginal<typeof import("@/lib/system-admin/gate")>()),
  requireSystemAdmin: async () => ({ kind: "feishu", userId: "u-1", sessionId: "s-1" }),
}));

import { closeDatabaseClient, getPool } from "@megaui/database";
import { createIsolatedPostgres, isDockerAvailable, type IsolatedPostgres } from "@megaui/database/test-support";

import "@/lib/adapter/handlers/register";
import { dispatchMegaRequest } from "@/lib/adapter/dispatch";
import { mapMegaErrorToHttpResponse } from "@/lib/adapter/errors";
import type { MegaHttpFailureBody } from "@/lib/adapter/envelope";
import type { CedarAclView } from "@/lib/system-admin/cedar-acl";

const dockerAvailable = await isDockerAvailable();
if (!dockerAvailable) {
  throw new Error("[@megaui/web] system-admin-cedar.spec.ts: a docker daemon is required.");
}

const COOKIE = "better-auth.session_token=operator";
let isolated: IsolatedPostgres | undefined;
let mega2: Server | undefined;

// ---- fake Mega2: an in-memory Cedar ACL -------------------------------------------------
const acl = {
  revision: 1,
  users: new Map<string, string[]>([["fs_u-1", ["admin"]], ["bob", ["matainer"]]]),
  groups: new Map<string, string[]>([["admin", []], ["matainer", []], ["reader", ["matainer"]]]),
  repos: new Map<string, { is_private: boolean; admins: string; maintainers: string; readers: string }>([
    ["/", { is_private: false, admins: "admin", maintainers: "matainer", readers: "reader" }],
  ]),
};
const seen: { method: string; url: string; cookie: string | null; authorization: string | null }[] = [];

function snapshot() {
  const rootGroup = acl.repos.get("/")!.admins;
  return {
    revision: `rev-${acl.revision}`,
    enforcement: "enforce",
    dirty: false,
    root_admins: [...acl.users].filter(([, groups]) => groups.includes(rootGroup)).map(([name]) => name).sort(),
    users: [...acl.users].map(([username, groups]) => ({ username, groups: [...groups].sort() })).sort((a, b) => a.username.localeCompare(b.username)),
    user_groups: [...acl.groups].map(([name, parents]) => ({ name, parents })).sort((a, b) => a.name.localeCompare(b.name)),
    repos: [...acl.repos].map(([path, rule]) => ({ path, ...rule })),
  };
}

function reply(res: ServerResponse, status: number, data: unknown, message = ""): void {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify({ req_result: status < 300, data: status < 300 ? data : null, err_message: message }));
}

function handleMega2(req: IncomingMessage, res: ServerResponse): void {
  let raw = "";
  req.on("data", chunk => { raw += String(chunk); });
  req.on("end", () => {
    const url = new URL(req.url ?? "/", "http://mega2");
    seen.push({ method: req.method ?? "", url: `${url.pathname}${url.search}`, cookie: req.headers.cookie ?? null, authorization: req.headers.authorization ?? null });
    if (req.headers.cookie !== COOKIE) return reply(res, 401, null, "login required");
    const body = raw ? JSON.parse(raw) as Record<string, unknown> : {};
    if (url.pathname === "/api/v1/admin/me") return reply(res, 200, { is_admin: true });
    if (url.pathname === "/api/v1/admin/list") return reply(res, 200, { admins: snapshot().root_admins });
    if (!url.pathname.startsWith("/api/v1/admin/cedar")) return reply(res, 404, null, "not found");
    if (req.method === "GET") return reply(res, 200, snapshot());

    const expected = (body.expected_revision as string | undefined) ?? url.searchParams.get("expected_revision") ?? undefined;
    if (expected !== undefined && expected !== `rev-${acl.revision}`) return reply(res, 409, null, `stale revision ${expected}`);
    const rest = url.pathname.slice("/api/v1/admin/cedar".length);
    const commit = () => { acl.revision += 1; reply(res, 200, snapshot()); };

    if (rest === "/root-admins" && req.method === "POST") {
      const username = String(body.username);
      acl.users.set(username, [...new Set([...(acl.users.get(username) ?? []), "admin"])]);
      return commit();
    }
    if (rest.startsWith("/root-admins/") && req.method === "DELETE") {
      const username = decodeURIComponent(rest.slice("/root-admins/".length));
      if (snapshot().root_admins.length <= 1) return reply(res, 409, null, "cannot remove the last root admin");
      acl.users.set(username, (acl.users.get(username) ?? []).filter(group => group !== "admin"));
      return commit();
    }
    if (rest.startsWith("/groups/")) {
      const name = decodeURIComponent(rest.slice("/groups/".length));
      if (req.method === "PUT") {
        const parents = body.parents as string[];
        const missing = parents.find(parent => !acl.groups.has(parent));
        if (missing) return reply(res, 400, null, `unknown parent group ${missing}`);
        acl.groups.set(name, parents);
        const members = new Set(body.members as string[]);
        for (const member of members) if (!acl.users.has(member)) acl.users.set(member, []);
        for (const [user, groups] of acl.users) {
          const next = groups.filter(group => group !== name);
          acl.users.set(user, members.has(user) ? [...next, name] : next);
        }
        return commit();
      }
      if (req.method === "DELETE") {
        for (const [path, rule] of acl.repos) {
          if ([rule.admins, rule.maintainers, rule.readers].includes(name)) return reply(res, 409, null, `group ${name} is referenced by Repository ${path}`);
        }
        for (const [group, parents] of acl.groups) {
          if (parents.includes(name)) return reply(res, 409, null, `group ${name} is a parent of ${group}`);
        }
        acl.groups.delete(name);
        for (const [user, groups] of acl.users) acl.users.set(user, groups.filter(group => group !== name));
        return commit();
      }
    }
    if (rest === "/repos" && req.method === "PUT") {
      const rule = body as { path: string; is_private: boolean; admins: string; maintainers: string; readers: string };
      const unknown = [rule.admins, rule.maintainers, rule.readers].find(group => !acl.groups.has(group));
      if (unknown) return reply(res, 400, null, `unknown group ${unknown}`);
      acl.repos.set(rule.path, { is_private: rule.is_private, admins: rule.admins, maintainers: rule.maintainers, readers: rule.readers });
      return commit();
    }
    if (rest === "/repos" && req.method === "DELETE") {
      const path = url.searchParams.get("path") ?? "";
      if (path === "/") return reply(res, 400, null, "the root rule cannot be deleted");
      acl.repos.delete(path);
      return commit();
    }
    return reply(res, 404, null, "not found");
  });
}

// ---- helpers -------------------------------------------------------------------------------
type BffResult<T> = { status: number; data: T; error: MegaHttpFailureBody["error"] };

async function bff<T = CedarAclView>(method: "GET" | "POST" | "PUT" | "DELETE", path: string, body?: unknown): Promise<BffResult<T>> {
  const url = new URL(`http://127.0.0.1:3000/api/mega/${path}`);
  try {
    const data = await dispatchMegaRequest({
      method,
      segments: url.pathname.replace("/api/mega/", "").split("/").map(decodeURIComponent),
      searchParams: url.searchParams,
      body,
      headers: new Headers({ cookie: COOKIE, authorization: "Bearer must-not-be-forwarded" }),
    });
    return { status: 200, data: data as T, error: undefined as never };
  } catch (error) {
    const mapped = mapMegaErrorToHttpResponse(error);
    return { status: mapped.status, data: undefined as never, error: mapped.body.error };
  }
}

/** Requests that reached a Cedar endpoint (the code gate's `/admin/me` probe does not count). */
function cedarCalls(): number {
  return seen.filter(request => request.url.startsWith("/api/v1/admin/cedar")).length;
}

async function audits(action?: string) {
  return (await getPool().query(
    `select action, actor_user_id, target_user_id, target_ref, result, reason_code
       from system_admin_audit ${action ? "where action = $1" : ""} order by created_at asc, id asc`,
    action ? [action] : [],
  )).rows;
}

describe("Cedar ACL management BFF", () => {
  afterAll(async () => {
    const errors: unknown[] = [];
    for (const end of [
      () => closeDatabaseClient(),
      () => isolated?.destroy(),
      () => new Promise<void>(resolve => (mega2 ? mega2.close(() => resolve()) : resolve())),
    ]) {
      try { await end(); } catch (error) { errors.push(error); }
    }
    delete process.env.MEGA2_PUBLIC_BASE_URL;
    if (errors.length) throw new AggregateError(errors, "Cedar BFF cleanup failed");
  }, 120_000);

  it("reads, resolves, mutates, audits and refuses through the registered routes", async () => {
    mega2 = createServer(handleMega2);
    await new Promise<void>(resolve => mega2!.listen(0, "127.0.0.1", resolve));
    isolated = await createIsolatedPostgres();
    await isolated.migrate();
    Object.assign(process.env, {
      DATABASE_URL: isolated.databaseUrl,
      AUTH_MODE: "legacy",
      MEGA2_PUBLIC_BASE_URL: `http://127.0.0.1:${(mega2.address() as AddressInfo).port}`,
    });
    delete process.env.AUTH_PROVIDER;
    for (const [id, name, email] of [["u-1", "Ada Feishu", "ada@example.com"], ["u-2", "bob", "bob@example.com"], ["u-3", "Cy Feishu", "cy@example.com"]]) {
      await getPool().query(`insert into "user" (id, name, email, email_verified, role) values ($1, $2, $3, true, 'user')`, [id, name, email]);
    }
    for (const [user, hmac] of [["u-1", "a"], ["u-3", "c"]] as const) {
      await getPool().query(`insert into feishu_identities (app_id, open_id_hmac, user_id) values ('cli_cedar', $1, $2)`, [hmac.repeat(64), user]);
    }

    // Read: snapshot + every principal resolved against "user".
    const read = await bff("GET", "system-admin/cedar");
    expect(read.status).toBe(200);
    expect(read.data).toMatchObject({ revision: "rev-1", enforcement: "enforce", dirty: false, rootAdmins: ["fs_u-1"] });
    expect(read.data.repos).toEqual([{ path: "/", isPrivate: false, admins: "admin", maintainers: "matainer", readers: "reader" }]);
    expect(read.data.resolvedUsers).toEqual([
      { principal: "fs_u-1", userId: "u-1", displayName: "Ada Feishu", email: "ada@example.com" },
      { principal: "bob", userId: "u-2", displayName: "bob", email: "bob@example.com" },
    ]);
    expect(seen.every(request => request.authorization === null && request.cookie === COOKIE)).toBe(true);

    // Code admins keep the raw list and gain who each admin is.
    const admins = await bff<unknown>("GET", "system-admin/code-admins");
    expect(admins.data).toEqual({
      admins: ["fs_u-1"],
      adminEntries: [{ principal: "fs_u-1", userId: "u-1", displayName: "Ada Feishu", email: "ada@example.com" }],
    });

    // The last root admin cannot be removed (Mega2's 409 with its detail), and that is audited.
    const lastAdmin = await bff("DELETE", "system-admin/cedar/root-admins/fs_u-1");
    expect(lastAdmin.status).toBe(409);
    expect(lastAdmin.error).toMatchObject({ code: "MEGA2_CEDAR_CONFLICT" });
    expect(lastAdmin.error.message).toContain("cannot remove the last root admin");

    // Add a root admin by local user ID: Cy is a Feishu user, so Mega2 receives fs_u-3.
    const added = await bff("POST", "system-admin/cedar/root-admins", { userId: "u-3", expectedRevision: "rev-1" });
    expect(added.status).toBe(200);
    expect(added.data.rootAdmins).toEqual(["fs_u-1", "fs_u-3"]);
    expect(added.data.resolvedUsers).toContainEqual({ principal: "fs_u-3", userId: "u-3", displayName: "Cy Feishu", email: "cy@example.com" });

    // A stale revision is Mega2's 409, not a silent overwrite.
    const stale = await bff("PUT", "system-admin/cedar/groups/reviewers", { parents: [], members: [], expectedRevision: "rev-1" });
    expect(stale.status).toBe(409);
    expect(stale.error.message).toContain("stale revision rev-1");

    // Create a group with a parent and a member; reference it from a directory rule.
    const group = await bff("PUT", "system-admin/cedar/groups/reviewers", { parents: ["reader"], members: ["bob"], expectedRevision: "rev-2" });
    expect(group.status).toBe(200);
    expect(group.data.userGroups).toContainEqual({ name: "reviewers", parents: ["reader"] });
    expect(group.data.users).toContainEqual({ username: "bob", groups: ["matainer", "reviewers"] });
    const repo = await bff("PUT", "system-admin/cedar/repos", {
      path: "/project/", isPrivate: true, admins: "admin", maintainers: "matainer", readers: "reviewers",
    });
    expect(repo.status).toBe(200);
    expect(repo.data.repos).toContainEqual({ path: "/project", isPrivate: true, admins: "admin", maintainers: "matainer", readers: "reviewers" });

    // A referenced group cannot be deleted; an unknown group cannot be referenced.
    const inUse = await bff("DELETE", "system-admin/cedar/groups/reviewers");
    expect(inUse.status).toBe(409);
    expect(inUse.error.message).toContain("group reviewers is referenced by Repository /project");
    const unknown = await bff("PUT", "system-admin/cedar/repos", { path: "/x", isPrivate: false, admins: "ghost", maintainers: "admin", readers: "admin" });
    expect(unknown.status).toBe(400);
    expect(unknown.error).toMatchObject({ code: "MEGA2_CEDAR_REJECTED" });
    expect(unknown.error.message).toContain("unknown group ghost");

    // The root rule is protected locally (no Cedar call); other rules delete via ?path= or a JSON body.
    const before = cedarCalls();
    const root = await bff("DELETE", "system-admin/cedar/repos?path=%2F");
    expect(root.status).toBe(400);
    expect(cedarCalls()).toBe(before);
    expect((await bff("DELETE", "system-admin/cedar/repos", { path: "/project" })).status).toBe(200);
    expect((await bff("DELETE", "system-admin/cedar/groups/reviewers")).status).toBe(200);
    const removed = await bff("DELETE", "system-admin/cedar/root-admins/fs_u-3");
    expect(removed.data.rootAdmins).toEqual(["fs_u-1"]);

    // Invalid input never reaches a Cedar endpoint.
    const calls = cedarCalls();
    expect((await bff("PUT", "system-admin/cedar/groups/bad%20name", { parents: [], members: [] })).status).toBe(400);
    expect((await bff("POST", "system-admin/cedar/root-admins", { principal: "__anonymous__" })).status).toBe(400);
    expect((await bff("POST", "system-admin/cedar/root-admins", { userId: "u-1", principal: "x" })).status).toBe(400);
    expect(cedarCalls()).toBe(calls);

    expect(await audits()).toEqual([
      { action: "mega2.cedar.root_admin.remove", actor_user_id: "u-1", target_user_id: null, target_ref: "fs_u-1", result: "rejected", reason_code: "MEGA2_CEDAR_CONFLICT" },
      { action: "mega2.cedar.root_admin.add", actor_user_id: "u-1", target_user_id: "u-3", target_ref: "fs_u-3", result: "success", reason_code: "ADD" },
      { action: "mega2.cedar.group.put", actor_user_id: "u-1", target_user_id: null, target_ref: "reviewers", result: "rejected", reason_code: "MEGA2_CEDAR_CONFLICT" },
      { action: "mega2.cedar.group.put", actor_user_id: "u-1", target_user_id: null, target_ref: "reviewers", result: "success", reason_code: "PUT:parents=1,members=1" },
      { action: "mega2.cedar.repo.put", actor_user_id: "u-1", target_user_id: null, target_ref: "/project", result: "success", reason_code: "PUT:private" },
      { action: "mega2.cedar.group.delete", actor_user_id: "u-1", target_user_id: null, target_ref: "reviewers", result: "rejected", reason_code: "MEGA2_CEDAR_CONFLICT" },
      { action: "mega2.cedar.repo.put", actor_user_id: "u-1", target_user_id: null, target_ref: "/x", result: "rejected", reason_code: "MEGA2_CEDAR_REJECTED" },
      { action: "mega2.cedar.repo.delete", actor_user_id: "u-1", target_user_id: null, target_ref: "/project", result: "success", reason_code: "DELETE" },
      { action: "mega2.cedar.group.delete", actor_user_id: "u-1", target_user_id: null, target_ref: "reviewers", result: "success", reason_code: "DELETE" },
      { action: "mega2.cedar.root_admin.remove", actor_user_id: "u-1", target_user_id: null, target_ref: "fs_u-3", result: "success", reason_code: "REMOVE" },
    ]);
  }, 180_000);
});
