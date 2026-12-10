// The system-admin BFF route table: the invite route is registered exactly once, the
// push-queue cancel route accepts Mega2's `/push-queue/cancel/{id}` shape, the retired
// `mega_group` routes are gone, and the Cedar / per-user credential routes resolve.
import { describe, expect, it, vi } from "vitest";

type Route = { match: (method: string, segments: readonly string[]) => boolean };
const registered = vi.hoisted(() => [] as Route[]);

vi.mock("@/lib/adapter/dispatch", async importOriginal => {
  const actual = await importOriginal<typeof import("@/lib/adapter/dispatch")>();
  return {
    ...actual,
    registerMegaRoute: (route: Route & Parameters<typeof actual.registerMegaRoute>[0]) => {
      registered.push(route);
      actual.registerMegaRoute(route);
    },
  };
});

await import("@/lib/adapter/handlers/register");
const { pushQueueCancelId } = await import("@/lib/adapter/handlers/system-admin-code");

function matching(method: string, path: string): number {
  const segments = path.split("/");
  return registered.filter(route => route.match(method, segments)).length;
}

describe("system-admin BFF route table", () => {
  it("registers POST system-admin/admins/invite exactly once", () => {
    expect(matching("POST", "system-admin/admins/invite")).toBe(1);
  });

  it("parses both push-queue cancel shapes and nothing else", () => {
    expect(pushQueueCancelId(["system-admin", "push-queue", "cancel", "42"])).toBe("42");
    expect(pushQueueCancelId(["system-admin", "push-queue", "42", "cancel"])).toBe("42");
    expect(pushQueueCancelId(["system-admin", "push-queue", "x", "cancel", "42"])).toBeUndefined();
    expect(pushQueueCancelId(["system-admin", "push-queue", "run"])).toBeUndefined();
    expect(pushQueueCancelId(["system-admin", "orion", "cancel", "42"])).toBeUndefined();
    expect(matching("POST", "system-admin/push-queue/cancel/42")).toBe(1);
    expect(matching("POST", "system-admin/push-queue/x/cancel/42")).toBe(0);
  });

  it("no longer serves the retired mega_group routes", () => {
    for (const [method, path] of [
      ["POST", "system-admin/groups/list"],
      ["POST", "system-admin/groups/create"],
      ["GET", "system-admin/groups/9007199254740992"],
      ["PUT", "system-admin/groups/1/update"],
      ["DELETE", "system-admin/groups/1/delete"],
      ["POST", "system-admin/groups/1/members-add"],
      ["DELETE", "system-admin/groups/1/members/ada"],
      ["GET", "system-admin/users/ada/groups"],
    ] as const) {
      expect(matching(method, path), `${method} ${path}`).toBe(0);
    }
  });

  it("resolves every Cedar and per-user credential route to exactly one handler", () => {
    for (const [method, path] of [
      ["GET", "system-admin/cedar"],
      ["POST", "system-admin/cedar/root-admins"],
      ["DELETE", "system-admin/cedar/root-admins/fs_u-1"],
      ["PUT", "system-admin/cedar/groups/reviewers"],
      ["DELETE", "system-admin/cedar/groups/reviewers"],
      ["PUT", "system-admin/cedar/repos"],
      ["DELETE", "system-admin/cedar/repos"],
      ["GET", "system-admin/code-admins"],
      ["GET", "system-admin/users/u-1/credentials"],
      ["DELETE", "system-admin/users/u-1/tokens/7"],
      ["DELETE", "system-admin/users/u-1/ssh/3"],
      ["POST", "system-admin/users/u-1/credentials/revoke-all"],
      ["GET", "system-admin/users"],
    ] as const) {
      expect(matching(method, path), `${method} ${path}`).toBe(1);
    }
  });
});
