// @vitest-environment happy-dom
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const navState = vi.hoisted(() => ({
  id: "u_bob",
  push: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useParams: () => ({ lang: "en", id: navState.id }),
  useRouter: () => ({ push: navState.push, replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock("@/lib/auth-client", () => ({
  authClient: {
    useSession: () => ({ data: { user: { id: "u_alice", name: "Alice" } }, isPending: false }),
  },
}));

vi.mock("@/app/[lang]/workspace/channels/hooks/use-chat-collection-sync", () => ({
  useChatCollectionSync: () => ({ refetchInterval: false, connected: false }),
}));

import DmPage from "@/app/[lang]/workspace/dm/[id]/page";
import NewDirectMessagePage from "@/app/[lang]/workspace/dm/new/page";

describe("DM resolution and new chat page", () => {
  let root: Root;
  let container: HTMLDivElement;

  beforeEach(() => {
    vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
    navState.id = "u_bob";
    navState.push.mockReset();
    container = document.createElement("div");
    document.body.append(container);
    root = createRoot(container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    container.remove();
    vi.unstubAllGlobals();
  });

  it("auto-creates DM conversation when navigating to /dm/:peerUserId before DM exists", async () => {
    const dmChannel = {
      id: "dm_alice_bob",
      kind: "dm",
      name: "Bob",
      unreadCount: 0,
      mentionCount: 0,
      participant: {
        id: "u_bob",
        username: "bob",
        displayName: "Bob Builder",
        avatarInitials: "BB",
      },
    };
    let channelsList: unknown[] = [];
    const dmCreates: unknown[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://127.0.0.1");
        if (url.pathname === "/api/mega/channels") {
          return new Response(JSON.stringify({ data: channelsList }), {
            headers: { "content-type": "application/json" },
          });
        }
        if (url.pathname === "/api/mega/users") {
          return new Response(
            JSON.stringify({
              data: [
                { id: "u_alice", username: "alice", displayName: "Alice", avatarInitials: "A", avatarColor: "#64748b", online: true, isSelf: true },
                { id: "u_bob", username: "bob", displayName: "Bob Builder", avatarInitials: "BB", avatarColor: "#64748b", online: true, isSelf: false },
              ],
            }),
            { headers: { "content-type": "application/json" } },
          );
        }
        if (url.pathname === "/api/mega/channels/dm" && init?.method === "POST") {
          dmCreates.push(JSON.parse(String(init.body)));
          channelsList = [dmChannel];
          return new Response(JSON.stringify({ data: dmChannel }), {
            headers: { "content-type": "application/json" },
          });
        }
        if (url.pathname === `/api/mega/channels/${dmChannel.id}/messages`) {
          return new Response(JSON.stringify({ data: [] }), {
            headers: { "content-type": "application/json" },
          });
        }
        throw new Error(`Unexpected request: ${url.pathname}`);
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
          createElement(DmPage),
        ),
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelector('[data-mega-chat="dm-title"]')?.textContent).toBe("Bob Builder");
    });
    expect(dmCreates).toEqual([{ userId: "u_bob" }]);
  });

  it("renders user picker on /workspace/dm/new and opens selected DM", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = new URL(String(input), "http://127.0.0.1");
        if (url.pathname === "/api/mega/users") {
          return new Response(
            JSON.stringify({
              data: [
                { id: "u_alice", username: "alice", displayName: "Alice", avatarInitials: "A", avatarColor: "#64748b", online: true, isSelf: true },
                { id: "u_bob", username: "bob", displayName: "Bob Builder", avatarInitials: "BB", avatarColor: "#64748b", online: false, isSelf: false },
              ],
            }),
            { headers: { "content-type": "application/json" } },
          );
        }
        if (url.pathname === "/api/mega/channels/dm" && init?.method === "POST") {
          return new Response(
            JSON.stringify({ data: { id: "dm_bob_1", kind: "dm", name: "Bob Builder" } }),
            { headers: { "content-type": "application/json" } },
          );
        }
        throw new Error(`Unexpected request: ${url.pathname}`);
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
          createElement(NewDirectMessagePage),
        ),
      );
    });

    await vi.waitFor(() => {
      expect(container.querySelectorAll('[data-mega-chat="dm-user-option"]')).toHaveLength(1);
    });

    const option = container.querySelector('[data-mega-chat="dm-user-option"]') as HTMLButtonElement;
    expect(option.textContent).toContain("Bob Builder");
    await act(async () => {
      option.click();
    });
    await vi.waitFor(() => {
      expect(navState.push).toHaveBeenCalledWith("/en/workspace/dm/dm_bob_1");
    });
  });
});
