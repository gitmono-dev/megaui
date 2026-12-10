// @vitest-environment happy-dom
// A Feishu session (its projection carries `user.displayName`) gets a read-only display
// name with a "synced from Feishu" hint, no avatar upload/remove controls, and a Save that
// writes only the bio — never `authClient.updateUser`, which the Feishu auth instance does
// not serve. A legacy session keeps editing its name and avatar as before.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const sessionStore = vi.hoisted(() => {
  let snapshot: { data: { user: Record<string, unknown> } | null; isPending: boolean } = { data: null, isPending: false };
  const listeners = new Set<() => void>();
  return {
    set(user: Record<string, unknown> | null) {
      snapshot = { data: user ? { user } : null, isPending: false };
      for (const listener of listeners) listener();
    },
    subscribe(listener: () => void) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    get: () => snapshot,
  };
});
vi.mock("next/navigation", () => ({
  useParams: () => ({ lang: "en" }),
  usePathname: () => "/en/workspace/settings",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock("@/lib/auth-client", async () => {
  const { useSyncExternalStore } = await import("react");
  return {
    authClient: {
      useSession: () => useSyncExternalStore(sessionStore.subscribe, sessionStore.get, sessionStore.get),
      updateUser: vi.fn(async () => ({ data: { status: true }, error: null })),
    },
  };
});

import { ProfileForm } from "@/app/[lang]/workspace/settings/components/profile-form";
import { authClient } from "@/lib/auth-client";

const FEISHU_USER = { id: "ou_a", name: "fs_ou_a", displayName: "王五 Wang Wu", email: "a@example.test", image: null };
const LEGACY_USER = { id: "legacy-a", name: "Ada Legacy", email: "ada@example.test", image: null };

const posted: { path: string; body: unknown }[] = [];
const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input), "http://127.0.0.1");
  if (url.pathname === "/api/mega/profile-prefs") {
    if (init?.method === "POST") posted.push({ path: url.pathname, body: JSON.parse(String(init.body)) });
    return new Response(JSON.stringify({ data: { username: "handle", bio: "old bio" } }), { headers: { "content-type": "application/json" } });
  }
  throw new Error(`Unexpected request ${url.pathname}`);
});

let root: Root;
let container: HTMLDivElement;
let queryClient: QueryClient;

beforeEach(() => {
  posted.length = 0;
  fetchSpy.mockClear();
  vi.mocked(authClient.updateUser).mockClear();
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  queryClient.clear();
  container.remove();
  vi.unstubAllGlobals();
});

async function flush(): Promise<void> {
  for (let tick = 0; tick < 6; tick += 1) {
    await act(async () => { await new Promise(resolve => setTimeout(resolve, 5)); });
  }
}

async function render(user: Record<string, unknown>): Promise<void> {
  sessionStore.set(user);
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(ProfileForm)));
  });
  await flush();
}

function nameInput(): HTMLInputElement {
  const input = container.querySelector<HTMLInputElement>('[data-mega-settings="profile-form"] label input');
  if (!input) throw new Error("name input missing");
  return input;
}

async function submit(): Promise<void> {
  const form = container.querySelector<HTMLFormElement>('[data-mega-settings="profile-form"]');
  if (!form) throw new Error("form missing");
  await act(async () => {
    form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
  });
  await flush();
}

describe("ProfileForm in Feishu mode", () => {
  it("shows the Feishu display name read-only with a synced hint and no avatar controls", async () => {
    await render(FEISHU_USER);
    const input = nameInput();
    expect(input.value).toBe("王五 Wang Wu");
    expect(input.readOnly).toBe(true);
    expect(input.disabled).toBe(false);
    expect(input.getAttribute("aria-readonly")).toBe("true");
    const hint = container.querySelector('[data-mega-settings="feishu-synced-hint"]');
    expect(hint?.textContent).toBe("Synced from Feishu. Change it in Feishu");
    expect(input.getAttribute("aria-describedby")).toBe(hint?.id);
    expect(container.querySelector('[data-mega-settings="avatar-edit"]')).toBeNull();
    expect(container.querySelector('[data-mega-settings="avatar-file-input"]')).toBeNull();
    expect(container.querySelector('[data-mega-settings="feishu-avatar-hint"]')).not.toBeNull();
  });

  it("saves only the bio and never calls updateUser", async () => {
    await render(FEISHU_USER);
    await submit();
    expect(authClient.updateUser).not.toHaveBeenCalled();
    expect(posted).toEqual([{ path: "/api/mega/profile-prefs", body: { bio: "old bio" } }]);
    expect(container.querySelector('[data-mega-settings="toast"][data-mega-toast="success"]')).not.toBeNull();
  });
});

describe("ProfileForm in legacy mode", () => {
  it("keeps the editable name, avatar controls and updateUser on save", async () => {
    await render(LEGACY_USER);
    const input = nameInput();
    expect(input.readOnly).toBe(false);
    expect(container.querySelector('[data-mega-settings="feishu-synced-hint"]')).toBeNull();
    expect(container.querySelector('[data-mega-settings="avatar-edit"]')).not.toBeNull();
    expect(container.querySelector('[data-mega-settings="avatar-file-input"]')).not.toBeNull();
    await submit();
    expect(authClient.updateUser).toHaveBeenCalledWith({ name: "Ada Legacy" });
    expect(posted).toEqual([{ path: "/api/mega/profile-prefs", body: { bio: "old bio" } }]);
  });
});
