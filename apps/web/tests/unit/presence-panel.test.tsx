// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { pushMock } = vi.hoisted(() => ({
  pushMock: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: pushMock }),
}));

vi.mock("@/hooks/use-translation", async () => {
  const { getTranslation } = await import("@megaui/i18n");
  return {
    useTranslation: () => ({ locale: "en", t: getTranslation("en") }),
  };
});

import { OnlineUsersPanel } from "@/app/[lang]/workspace/components/online-users-panel";
import { sortWorkspaceUsersWithPresence } from "@/lib/adapter/handlers/users";
import { isUsersOnlineMap, PRESENCE_TTL_MS } from "@/lib/presence/store";

describe("presence store & sorting", () => {
  it("maps each batch result to a fresh set of online flags", async () => {
    // The SQL boundary test exercises the exact TTL against a fixed statement timestamp.
    const where = vi.fn()
      .mockResolvedValueOnce([{ userId: "u_1" }])
      .mockResolvedValueOnce([])
      .mockResolvedValueOnce([{ userId: "u_2" }])
      .mockResolvedValueOnce([]);
    const db = { select: () => ({ from: () => ({ where }) }) } as unknown as import("@megaui/database").Database;
    const online = async (id: string) => (await isUsersOnlineMap([id], db)).get(id);
    expect(PRESENCE_TTL_MS).toBe(45_000);
    expect(await online("u_1")).toBe(true);
    expect(await online("u_1")).toBe(false);
    expect(await online("u_2")).toBe(true);
    expect(await online("u_2")).toBe(false);
    expect(where).toHaveBeenCalledTimes(4);
  });

  it("sorts self first, then online users green, then offline users alphabetically", () => {
    const sorted = sortWorkspaceUsersWithPresence([
      {
        id: "u_zoe",
        username: "zoe",
        displayName: "Zoe Offline",
        avatarInitials: "ZO",
        avatarColor: "#64748b",
        online: false,
        isSelf: false,
      },
      {
        id: "u_bob",
        username: "bob",
        displayName: "Bob Online",
        avatarInitials: "BO",
        avatarColor: "#64748b",
        online: true,
        isSelf: false,
      },
      {
        id: "u_self",
        username: "eli",
        displayName: "Eli Self",
        avatarInitials: "ES",
        avatarColor: "#64748b",
        online: true,
        isSelf: true,
      },
      {
        id: "u_alice",
        username: "alice",
        displayName: "Alice Offline",
        avatarInitials: "AO",
        avatarColor: "#64748b",
        online: false,
        isSelf: false,
      },
    ]);

    expect(sorted.map((u) => u.id)).toEqual(["u_self", "u_bob", "u_alice", "u_zoe"]);
  });
});

describe("OnlineUsersPanel", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    localStorage.clear();
    pushMock.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("renders self first with green dot and starts DM when clicking another user, plus supports hide/show toggle", async () => {
    const usersPayload = [
      {
        id: "u_bob",
        username: "bob",
        displayName: "Bob Offline",
        avatarInitials: "BO",
        avatarColor: "#64748b",
        online: false,
        isSelf: false,
      },
      {
        id: "u_self",
        username: "alice",
        displayName: "Alice Self",
        avatarInitials: "AS",
        avatarColor: "#64748b",
        online: true,
        isSelf: true,
      },
      {
        id: "u_charlie",
        username: "charlie",
        displayName: "Charlie Online",
        avatarInitials: "CO",
        avatarColor: "#64748b",
        online: true,
        isSelf: false,
      },
    ];

    const dmBodies: unknown[] = [];
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://127.0.0.1");
        if (url.pathname === "/api/mega/presence/heartbeat") {
          return new Response(JSON.stringify({ data: { ok: true, online: true } }), {
            headers: { "content-type": "application/json" },
          });
        }
        if (url.pathname === "/api/mega/users") {
          return new Response(JSON.stringify({ data: usersPayload }), {
            headers: { "content-type": "application/json" },
          });
        }
        if (url.pathname === "/api/mega/channels/dm" && init?.method === "POST") {
          dmBodies.push(JSON.parse(String(init.body)));
          return new Response(
            JSON.stringify({ data: { id: "dm_charlie", kind: "dm", name: "Charlie Online" } }),
            { headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected fetch: ${url.pathname}`);
      }),
    );

    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false }, mutations: { retry: false } },
    });

    await act(async () => {
      root.render(
        createElement(
          QueryClientProvider,
          { client: queryClient },
          createElement(OnlineUsersPanel, { enabled: true }),
        ),
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelectorAll('[data-mega-presence="row"]')).toHaveLength(3);
    });

    const rows = Array.from(container.querySelectorAll('[data-mega-presence="row"]'));
    expect(rows[0]?.getAttribute("data-self")).toBe("true");
    expect(rows[0]?.textContent).toContain("Alice Self");
    expect(rows[0]?.querySelector('[data-mega-presence="self-badge"]')?.textContent).toBe("You");
    expect(rows[0]?.querySelector('[data-mega-presence="status-dot"]')?.getAttribute("data-status")).toBe("online");

    expect(rows[1]?.textContent).toContain("Charlie Online");
    expect(rows[1]?.querySelector('[data-mega-presence="status-dot"]')?.getAttribute("data-status")).toBe("online");

    expect(rows[2]?.textContent).toContain("Bob Offline");
    expect(rows[2]?.querySelector('[data-mega-presence="status-dot"]')?.getAttribute("data-status")).toBe("offline");

    await act(async () => {
      (rows[1] as HTMLButtonElement).click();
    });
    await vi.waitFor(() => {
      expect(dmBodies).toEqual([{ userId: "u_charlie" }]);
      expect(pushMock).toHaveBeenCalledWith("/en/workspace/dm/dm_charlie");
    });

    const hideBtn = container.querySelector('[data-mega-presence="toggle"]') as HTMLButtonElement;
    expect(hideBtn.getAttribute("aria-label")).toBe("Hide online users");
    await act(async () => {
      hideBtn.click();
    });
    expect(container.querySelector('[data-mega-presence="collapsed-rail"]')).not.toBeNull();
    expect(localStorage.getItem("mega-online-users-open")).toBe("false");

    const showBtn = container.querySelector('[data-mega-presence="toggle"]') as HTMLButtonElement;
    expect(showBtn.getAttribute("aria-label")).toBe("Show online users");
    await act(async () => {
      showBtn.click();
    });
    expect(container.querySelector('[data-mega-presence="panel"]')).not.toBeNull();
    expect(localStorage.getItem("mega-online-users-open")).toBe("true");
  });
});
