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
import {
  isUserOnline,
  markUserOffline,
  markUserOnline,
  PRESENCE_TTL_MS,
  resetPresenceStoreForTest,
} from "@/lib/presence/store";

describe("presence store & sorting", () => {
  beforeEach(() => {
    resetPresenceStoreForTest();
  });

  it("tracks online/offline state with TTL expiration", () => {
    markUserOnline("u_1", 1_000);
    expect(isUserOnline("u_1", 1_000 + PRESENCE_TTL_MS - 1)).toBe(true);
    expect(isUserOnline("u_1", 1_000 + PRESENCE_TTL_MS + 1)).toBe(false);

    markUserOnline("u_2", 2_000);
    expect(isUserOnline("u_2", 2_500)).toBe(true);
    markUserOffline("u_2");
    expect(isUserOnline("u_2", 2_500)).toBe(false);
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
