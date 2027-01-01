// @vitest-environment happy-dom
// Guest view of the Traces pages: the shell, the session boundary and the historical link.
import { act, createElement, useEffect, type ReactElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { getTranslation } from "@megaui/i18n";
import { MEGA_COMMAND_OPEN_EVENT } from "@megaui/ui/shell";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Session = {
  data: { user: { id: string; name: string }; session: { id: string } } | null;
  error: Error | null;
  isPending: boolean;
  isRefetching: boolean;
  refetch(): void;
};
const state = vi.hoisted(() => ({
  pathname: "/en/workspace/traces",
  session: {} as Session,
}));
const replace = vi.hoisted(() => vi.fn());
const router = vi.hoisted(() => ({ push: vi.fn(), replace, prefetch: vi.fn() }));
vi.mock("next/navigation", () => ({
  useParams: () => ({ lang: "en", threadId: "old" }),
  usePathname: () => state.pathname,
  useRouter: () => router,
  useSearchParams: () => new URLSearchParams("streamId=st1"),
}));
vi.mock("@/lib/auth-client", () => ({ authClient: { useSession: () => state.session } }));

import SessionPage from "@/app/[lang]/workspace/sessions/[threadId]/page";
import { WorkspaceShellClient } from "@/app/[lang]/workspace/workspace-shell-client";
import { TraceSessionBoundary } from "@/lib/traces/client";

const en = getTranslation("en");
const guest: Session = {
  data: null,
  error: null,
  isPending: false,
  isRefetching: false,
  refetch: vi.fn(),
};
function signedIn(user: string, session = user + "-session"): Session {
  return { ...guest, data: { user: { id: user, name: user }, session: { id: session } } };
}

const fetchSpy = vi.fn<typeof fetch>();
let root: Root;
let container: HTMLDivElement;
let client: QueryClient;

beforeEach(() => {
  state.pathname = "/en/workspace/traces";
  state.session = guest;
  replace.mockClear();
  fetchSpy.mockReset().mockImplementation(async () => Response.json({ data: [] }));
  vi.stubGlobal("fetch", fetchSpy);
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});
afterEach(async () => {
  await act(async () => root.unmount());
  client.clear();
  container.remove();
  vi.unstubAllGlobals();
});

async function render(element: ReactElement) {
  await act(async () => root.render(createElement(QueryClientProvider, { client }, element)));
  await act(async () => new Promise((resolve) => setTimeout(resolve, 10)));
}
const shell = () =>
  createElement(WorkspaceShellClient, null, createElement("div", { "data-test": "page" }));
const find = (selector: string) => container.querySelector(selector);

describe("workspace shell for a guest", () => {
  it.each([
    "/en/workspace/traces",
    "/en/workspace/traces/streams/st1/sessions/s1",
    "/en/workspace/sessions/old",
    "/en/workspace/images",
    "/en/workspace/images/",
  ])("renders %s with a sign-in link and no API request", async (pathname) => {
    state.pathname = pathname;
    await render(shell());
    expect(find('[data-test="page"]')).not.toBeNull();
    expect(replace).not.toHaveBeenCalled();
    const signin = find('[data-mega-shell="rail-signin"]');
    expect(signin?.getAttribute("href")).toBe("/en/signin");
    expect(signin?.textContent).toBe(en.auth.signin.submit);
    expect(find('[data-mega-shell="rail-profile-link"]')).toBeNull();
    expect(find('[data-mega-shell="rail-skeleton-row"]')).toBeNull();
    expect(find('[data-mega-shell="rail-error"]')).toBeNull();
    expect(find("nav")?.hasAttribute("aria-busy")).toBe(false);
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it.each(["", "/code", "/settings", "/admin", "/tracesx", "/sessions", "/imagesx", "/images/extra"])(
    "still redirects /en/workspace%s to sign-in",
    async (path) => {
      state.pathname = "/en/workspace" + path;
      await render(shell());
      expect(replace).toHaveBeenCalledWith("/en/signin");
      expect(find('[data-test="page"]')).toBeNull();
      expect(find('[data-mega-shell="workspace-rail"]')).toBeNull();
      expect(fetchSpy).not.toHaveBeenCalled();
    },
  );

  it("does not search from the command palette", async () => {
    await render(shell());
    await act(async () => void window.dispatchEvent(new Event(MEGA_COMMAND_OPEN_EVENT)));
    const box = document.querySelector<HTMLInputElement>('[role="dialog"] input');
    expect(box).not.toBeNull();
    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")!.set!.call(box, "trace");
      box!.dispatchEvent(new Event("input", { bubbles: true }));
    });
    await act(async () => new Promise((resolve) => setTimeout(resolve, 500)));
    expect(box!.value).toBe("trace");
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it("keeps the account menu and the rail requests of a signed-in user", async () => {
    state.session = signedIn("a");
    await render(shell());
    expect(find('[data-mega-shell="rail-profile-link"]')).not.toBeNull();
    expect(find('[data-mega-shell="rail-signin"]')).toBeNull();
    expect(fetchSpy.mock.calls.map(([url]) => String(url))).toContain("/api/mega/channels");
  });

  it.each(["/en/workspace/traces", "/en/workspace/images"])(
    "hides and protects populated localStorage favorites for guests across sign-out on %s",
    async (pathname) => {
      state.pathname = pathname;
      const stored = JSON.stringify([
        { href: "/en/workspace/dm/alice", icon: "chat", title: "@alice" },
        { href: "/en/workspace/issues/42", icon: "bug", title: "#42" },
      ]);
      window.localStorage.setItem("mega-favorites", stored);

      state.session = signedIn("a");
      await render(shell());
      expect(container.querySelectorAll('[data-mega-shell="favorite-row"]')).toHaveLength(2);
      expect(container.textContent).toContain("@alice");

      state.session = guest;
      await render(shell());
      expect(container.querySelectorAll('[data-mega-shell="favorite-row"]')).toHaveLength(0);
      expect(find('[data-mega-shell="favorite-remove"]')).toBeNull();
      expect(find('[data-mega-shell="favorite-toggle"]')).toBeNull();
      expect(container.textContent).not.toContain("@alice");
      expect(container.textContent).not.toContain("#42");
      expect(window.localStorage.getItem("mega-favorites")).toBe(stored);
      window.localStorage.removeItem("mega-favorites");
    },
  );
});

describe("TraceSessionBoundary", () => {
  const mounted = vi.fn();
  const unmounted = vi.fn();
  function Child() {
    useEffect(() => {
      mounted();
      return unmounted;
    }, []);
    return createElement("p", { "data-test": "trace" });
  }
  const boundary = () => createElement(TraceSessionBoundary, null, createElement(Child));
  beforeEach(() => {
    mounted.mockClear();
    unmounted.mockClear();
  });

  it("waits for the session, then renders for a guest", async () => {
    state.session = { ...guest, isPending: true };
    await render(boundary());
    expect(container.textContent).toBe("");
    expect(mounted).not.toHaveBeenCalled();
    state.session = guest;
    await render(boundary());
    expect(find('[data-test="trace"]')).not.toBeNull();
    expect(mounted).toHaveBeenCalledOnce();
  });

  it("hides the tree while the session is revalidated", async () => {
    state.session = { ...guest, isRefetching: true };
    await render(boundary());
    expect(find('[data-test="trace"]')?.parentElement?.hidden).toBe(true);
  });

  it("replaces the tree whenever the identity changes", async () => {
    const identities = [guest, signedIn("a"), signedIn("a", "renewed"), signedIn("b"), guest];
    for (const [index, session] of identities.entries()) {
      state.session = session;
      await render(boundary());
      expect(mounted).toHaveBeenCalledTimes(index + 1);
      expect(unmounted).toHaveBeenCalledTimes(index);
    }
  });

  it("shows the alert instead of the tree when the session cannot be read", async () => {
    state.session = { ...guest, error: new Error("offline") };
    await render(boundary());
    expect(find('[data-traces="session-error"]')).not.toBeNull();
    expect(find('[data-test="trace"]')).toBeNull();
  });
});

describe("historical session link of a guest", () => {
  it("opens the canonical session", async () => {
    fetchSpy.mockResolvedValue(Response.json({ data: { session_id: "canonical" } }));
    await render(createElement(SessionPage));
    expect(fetchSpy.mock.calls[0]?.[0]).toBe("/api/mega/sessions/old?streamId=st1");
    expect(replace).toHaveBeenCalledWith("/en/workspace/traces/streams/st1/sessions/canonical");
  });

  it("offers sign-in on 401 and reports other failures as unavailable", async () => {
    fetchSpy.mockResolvedValue(Response.json({}, { status: 401 }));
    await render(createElement(SessionPage));
    const login = find('[data-mega-session="login"] a');
    expect(login?.getAttribute("href")).toBe("/en/signin");
    expect(login?.textContent).toBe(en.workspace.traces.login);
    expect(find('[data-mega-session="not-found"]')).toBeNull();

    await act(async () => root.unmount());
    root = createRoot(container);
    fetchSpy.mockResolvedValue(Response.json({}, { status: 404 }));
    await render(createElement(SessionPage));
    expect(find('[data-mega-session="not-found"]')).not.toBeNull();
    expect(find('[data-mega-session="login"]')).toBeNull();
  });
});
