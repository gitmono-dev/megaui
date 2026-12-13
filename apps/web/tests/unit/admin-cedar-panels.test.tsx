// @vitest-environment happy-dom
// The admin console's new client panels against a scripted BFF: Cedar ACL management
// (status banner, groups and directory tabs, revision-guarded mutations, Mega2's 409 detail
// surfaced), code admins (last root admin guarded), and the users table (search, cursor
// pagination, principal badge, per-user Git credentials drawer).
import { act, createElement, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { CedarAclPanel } from "@/app/[lang]/workspace/admin/groups/cedar-acl-panel";
import type { CedarAclView } from "@/app/[lang]/workspace/admin/groups/cedar-types";
import { CodeAdminsPanel } from "@/app/[lang]/workspace/admin/code-admins/code-admins-panel";
import { UsersPanel } from "@/app/[lang]/workspace/admin/users/users-panel";

type Handler = (request: { method: string; path: string; query: URLSearchParams; body: unknown }) => { status?: number; data?: unknown; error?: { code: string; message: string } };
let handler: Handler;
const requests: { method: string; path: string; query: string; body: unknown }[] = [];

const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input), "http://127.0.0.1");
  const method = init?.method ?? "GET";
  const body = init?.body ? JSON.parse(String(init.body)) : undefined;
  requests.push({ method, path: url.pathname, query: url.search, body });
  const answer = handler({ method, path: url.pathname, query: url.searchParams, body });
  const payload = answer.error ? { error: { ...answer.error, messageKey: "x" } } : { data: answer.data ?? null };
  return new Response(JSON.stringify(payload), { status: answer.status ?? 200, headers: { "content-type": "application/json" } });
});

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  requests.length = 0;
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
});

async function flush(): Promise<void> {
  for (let tick = 0; tick < 6; tick += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  }
}

async function render(element: ReactElement): Promise<void> {
  await act(async () => { root.render(element); });
  await flush();
}

function el<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = container.querySelector<T>(selector);
  if (!found) throw new Error(`missing ${selector}`);
  return found;
}

async function click(selector: string | HTMLElement): Promise<void> {
  const target = typeof selector === "string" ? el(selector) : selector;
  await act(async () => { target.click(); });
  await flush();
}

async function type(selector: string, value: string): Promise<void> {
  const input = el<HTMLInputElement>(selector);
  await act(async () => {
    Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set?.call(input, value);
    input.dispatchEvent(new Event("input", { bubbles: true }));
  });
  await flush();
}

const VIEW: CedarAclView = {
  revision: "0123456789abcdef0123",
  enforcement: "enforce",
  dirty: true,
  rootAdmins: ["fs_u-1"],
  users: [{ username: "fs_u-1", groups: ["admin"] }, { username: "bob", groups: ["matainer", "reviewers"] }],
  userGroups: [{ name: "admin", parents: [] }, { name: "matainer", parents: [] }, { name: "reviewers", parents: ["matainer"] }],
  repos: [
    { path: "/project", isPrivate: true, admins: "admin", maintainers: "matainer", readers: "reviewers" },
    { path: "/", isPrivate: false, admins: "admin", maintainers: "matainer", readers: "reviewers" },
  ],
  resolvedUsers: [
    { principal: "fs_u-1", userId: "u-1", displayName: "Ada", email: "ada@example.test" },
    { principal: "bob", userId: "u-2", displayName: "Bob Legacy", email: "bob@example.test" },
  ],
};

describe("CedarAclPanel", () => {
  it("shows enforcement, the dirty warning and the revision, and labels matainer clearly", async () => {
    handler = () => ({ data: VIEW });
    await render(createElement(CedarAclPanel, { initial: VIEW, locale: "en" }));
    expect(el('[data-mega-admin="cedar-status"]').getAttribute("data-enforcement")).toBe("enforce");
    expect(el('[data-mega-admin="cedar-enforcement"]').textContent).toBe("Enforce");
    expect(el('[data-mega-admin="cedar-dirty"]').textContent).toContain("stale");
    expect(el('[data-mega-admin="cedar-revision"]').textContent).toBe("0123456789ab");
    expect(el('[data-cedar-group="matainer"] h3').textContent).toBe("Maintainers (matainer)");
    expect(el('[data-cedar-group="reviewers"] [data-mega-admin="cedar-group-members"]').textContent).toContain("Bob Legacy (bob)");
  });

  it("saves a group with its parents, members and the revision it was edited against", async () => {
    handler = () => ({ data: { ...VIEW, revision: "next-revision-000000" } });
    await render(createElement(CedarAclPanel, { initial: VIEW, locale: "en" }));
    const card = el('[data-cedar-group="reviewers"]');
    await click(card.querySelector<HTMLButtonElement>('button[aria-label="Remove Bob Legacy (bob)"]')!);
    await click(card.querySelector<HTMLButtonElement>('[data-mega-admin="cedar-group-save"]')!);
    expect(requests.at(-1)).toMatchObject({
      method: "PUT",
      path: "/api/mega/system-admin/cedar/groups/reviewers",
      body: { parents: ["matainer"], members: [], expectedRevision: "0123456789abcdef0123" },
    });
    expect(el('[data-mega-admin="cedar-revision"]').textContent).toBe("next-revisio");
  });

  it("surfaces Mega2's 409 detail when a referenced group cannot be deleted", async () => {
    handler = () => ({
      status: 409,
      error: { code: "MEGA2_CEDAR_CONFLICT", message: "Mega2 refused the access-control change: group reviewers is referenced by Repository /project" },
    });
    await render(createElement(CedarAclPanel, { initial: VIEW, locale: "en" }));
    const card = el('[data-cedar-group="reviewers"]');
    await click(card.querySelector<HTMLButtonElement>('[data-mega-admin="cedar-group-delete"]')!);
    await click(card.querySelector<HTMLButtonElement>('[data-mega-admin="cedar-group-delete-confirm"]')!);
    expect(requests.at(-1)).toMatchObject({ method: "DELETE", path: "/api/mega/system-admin/cedar/groups/reviewers", query: "?expectedRevision=0123456789abcdef0123" });
    expect(el('[role="alert"]').textContent).toContain("referenced by Repository /project");
  });

  it("creates a group with an empty membership", async () => {
    handler = () => ({ data: VIEW });
    await render(createElement(CedarAclPanel, { initial: VIEW, locale: "en" }));
    expect(el<HTMLButtonElement>('[data-mega-admin="cedar-group-create"]').disabled).toBe(true);
    await type('[data-mega-admin="cedar-group-name"]', "release-managers");
    await act(async () => {
      el<HTMLFormElement>('form[aria-label="New group"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(requests.at(-1)).toMatchObject({
      method: "PUT",
      path: "/api/mega/system-admin/cedar/groups/release-managers",
      body: { parents: [], members: [], expectedRevision: VIEW.revision },
    });
  });

  it("lists directory rules with / first and protected, and saves / deletes the others", async () => {
    handler = () => ({ data: VIEW });
    await render(createElement(CedarAclPanel, { initial: VIEW, locale: "en" }));
    await click('[data-mega-admin="cedar-tab-repos"]');
    const rows = [...container.querySelectorAll<HTMLTableRowElement>("tr[data-cedar-repo]")];
    expect(rows.map(row => row.dataset.cedarRepo)).toEqual(["/", "/project"]);
    expect(rows[0]!.querySelector<HTMLButtonElement>('[data-mega-admin="cedar-repo-delete"]')!.disabled).toBe(true);

    const project = rows[1]!;
    await click(project.querySelector<HTMLInputElement>('[data-mega-admin="cedar-repo-private"]')!);
    await click(project.querySelector<HTMLButtonElement>('[data-mega-admin="cedar-repo-save"]')!);
    expect(requests.at(-1)).toMatchObject({
      method: "PUT",
      path: "/api/mega/system-admin/cedar/repos",
      body: { path: "/project", isPrivate: false, admins: "admin", maintainers: "matainer", readers: "reviewers", expectedRevision: VIEW.revision },
    });

    const fresh = container.querySelector<HTMLTableRowElement>('tr[data-cedar-repo="/project"]')!;
    await click(fresh.querySelector<HTMLButtonElement>('[data-mega-admin="cedar-repo-delete"]')!);
    await click(fresh.querySelector<HTMLButtonElement>('[data-mega-admin="cedar-repo-delete-confirm"]')!);
    const last = requests.at(-1)!;
    expect(last).toMatchObject({ method: "DELETE", path: "/api/mega/system-admin/cedar/repos" });
    expect(new URLSearchParams(last.query).get("path")).toBe("/project");
    expect(new URLSearchParams(last.query).get("expectedRevision")).toBe(VIEW.revision);
  });
});

describe("CodeAdminsPanel", () => {
  const entry = (principal: string, displayName: string | null) => ({
    principal,
    userId: displayName ? `id-${principal}` : null,
    displayName,
    email: displayName ? `${principal}@example.test` : null,
  });

  it("guards the last root admin", async () => {
    handler = () => ({ data: null });
    await render(createElement(CodeAdminsPanel, { locale: "en", initial: { admins: ["fs_u-1"], adminEntries: [entry("fs_u-1", "Ada")] } }));
    expect(el<HTMLButtonElement>('[data-mega-admin="root-admin-remove"]').disabled).toBe(true);
    expect(container.textContent).toContain("The last root admin cannot be removed.");
  });

  it("shows who each admin is and removes one after confirmation", async () => {
    const initial = { admins: ["fs_u-1", "svc-bot"], adminEntries: [entry("fs_u-1", "Ada"), entry("svc-bot", null)] };
    handler = ({ method }) => (method === "GET" ? { data: { admins: ["fs_u-1"], adminEntries: [entry("fs_u-1", "Ada")] } } : { data: {} });
    await render(createElement(CodeAdminsPanel, { locale: "en", initial }));
    const rows = [...container.querySelectorAll<HTMLTableRowElement>("tr[data-principal]")];
    expect(rows[0]!.textContent).toContain("Ada");
    expect(rows[0]!.textContent).toContain("fs_u-1@example.test");
    expect(rows[1]!.textContent).toContain("Not a local user");
    await click(rows[1]!.querySelector<HTMLButtonElement>('[data-mega-admin="root-admin-remove"]')!);
    await click('[data-mega-admin="root-admin-remove-confirm"]');
    expect(requests.map(request => `${request.method} ${request.path}`)).toEqual([
      "DELETE /api/mega/system-admin/cedar/root-admins/svc-bot",
      "GET /api/mega/system-admin/code-admins",
    ]);
    expect(container.querySelectorAll("tr[data-principal]")).toHaveLength(1);
  });
});

describe("UsersPanel", () => {
  const users = [
    { id: "u-1", name: "Ada", email: "ada@example.test", role: "system_admin", banned: false, feishuBound: true, mega2Principal: "fs_u-1" },
    { id: "u-2", name: "", email: "no-at-sign", role: "user", banned: false, feishuBound: false, mega2Principal: null },
  ];

  it("searches, pages with the cursor, shows principals and opens the credentials drawer", async () => {
    handler = ({ path, query, method }) => {
      if (path === "/api/mega/system-admin/users") {
        return { data: { users, nextAfter: query.get("after") ? null : "u-2" } };
      }
      if (path === "/api/mega/system-admin/users/u-1/credentials") {
        return { data: { principal: "fs_u-1", tokens: [{ id: 7, maskedToken: "mega_ab-******-yz", createdAt: "2026-01-01T00:00:00Z", expiresAt: null }], sshKeys: [] } };
      }
      if (path === "/api/mega/system-admin/users/u-1/credentials/revoke-all" && method === "POST") {
        return { data: { revokedTokens: 1, revokedSshKeys: 0 } };
      }
      throw new Error(`unexpected ${method} ${path}`);
    };
    await render(createElement(UsersPanel, { locale: "en", viewerId: "admin", canAdmin: true }));
    expect(requests[0]!.query).toBe("?limit=50");
    expect(el('tr[data-user-id="u-1"] [data-mega-admin="principal"]').textContent).toBe("fs_u-1");
    expect(el('tr[data-user-id="u-1"]').textContent).toContain("Feishu");
    expect(el<HTMLButtonElement>('tr[data-user-id="u-2"] [data-mega-admin="credentials-open"]').disabled).toBe(true);

    await type('[data-mega-admin="users-search-input"]', " fs_u ");
    await act(async () => {
      el<HTMLFormElement>('[data-mega-admin="users-search"]').dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    await flush();
    expect(new URLSearchParams(requests.at(-1)!.query).get("q")).toBe("fs_u");

    await click('[data-mega-admin="users-next-page"]');
    const paged = new URLSearchParams(requests.at(-1)!.query);
    expect(paged.get("after")).toBe("u-2");
    expect(paged.get("q")).toBe("fs_u");
    expect(el<HTMLButtonElement>('[data-mega-admin="users-next-page"]').disabled).toBe(true);

    await click('tr[data-user-id="u-1"] [data-mega-admin="credentials-open"]');
    expect(el('[data-mega-admin="credentials-tokens"]').textContent).toContain("mega_ab-******-yz");
    await click('[data-mega-admin="credentials-revoke-all"]');
    await click('[data-mega-admin="credentials-revoke-all-confirm"]');
    expect(requests.some(request => request.method === "POST" && request.path === "/api/mega/system-admin/users/u-1/credentials/revoke-all")).toBe(true);
    expect(el('[data-mega-admin="credentials-drawer"] [role="status"]').textContent).toBe("Revoked 1 tokens and 0 SSH keys.");
  });
});
