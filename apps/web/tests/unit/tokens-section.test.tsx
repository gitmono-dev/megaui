// @vitest-environment happy-dom
// Restored personal access token section: masked tokens with created / expiry state,
// generation with a 30 / 90 / 365-day expiry (90 by default), a one-time plaintext reveal,
// and revocation through `DELETE /api/mega/user/tokens/:id`.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useParams: () => ({ lang: "en" }),
  usePathname: () => "/en/workspace/settings",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams("section=tokens"),
}));

import { TokensSection } from "@/app/[lang]/workspace/settings/components/tokens-section";

const DAY = 86_400_000;
let tokens: { id: number; maskedToken: string; createdAt: string; expiresAt: string | null }[] = [];
const requests: { method: string; path: string; body?: unknown }[] = [];

const fetchSpy = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
  const url = new URL(String(input), "http://127.0.0.1");
  const method = init?.method ?? "GET";
  requests.push({ method, path: url.pathname, ...(init?.body ? { body: JSON.parse(String(init.body)) } : {}) });
  const json = (data: unknown) => new Response(JSON.stringify({ data }), { headers: { "content-type": "application/json" } });
  if (url.pathname === "/api/mega/user/tokens" && method === "GET") return json(tokens);
  if (url.pathname === "/api/mega/user/tokens/generate" && method === "POST") {
    tokens = [...tokens, { id: 99, maskedToken: "mega_new-******-99", createdAt: new Date().toISOString(), expiresAt: null }];
    return json({ token: "mega_plaintext_secret_value" });
  }
  const remove = url.pathname.match(/^\/api\/mega\/user\/tokens\/(\d+)$/);
  if (remove && method === "DELETE") {
    tokens = tokens.filter(token => token.id !== Number(remove[1]));
    return json({ deleted: true });
  }
  throw new Error(`Unexpected request ${method} ${url.pathname}`);
});

let root: Root;
let container: HTMLDivElement;
let queryClient: QueryClient;

beforeEach(() => {
  tokens = [
    { id: 1, maskedToken: "mega_aa-******-01", createdAt: "2026-01-01T00:00:00Z", expiresAt: null },
    { id: 2, maskedToken: "mega_bb-******-02", createdAt: "2026-01-01T00:00:00Z", expiresAt: new Date(Date.now() + 30 * DAY).toISOString() },
    { id: 3, maskedToken: "mega_cc-******-03", createdAt: "2025-01-01T00:00:00Z", expiresAt: new Date(Date.now() - DAY).toISOString() },
  ];
  requests.length = 0;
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

async function click(selector: string): Promise<void> {
  const element = container.querySelector<HTMLElement>(selector);
  if (!element) throw new Error(`missing ${selector}`);
  await act(async () => { element.click(); });
  await flush();
}

async function render(): Promise<void> {
  await act(async () => {
    root.render(createElement(QueryClientProvider, { client: queryClient }, createElement(TokensSection)));
  });
  await flush();
}

describe("TokensSection", () => {
  it("lists masked tokens with never / dated / expired expiry", async () => {
    await render();
    const rows = [...container.querySelectorAll('[data-mega-settings="token-row"]')];
    expect(rows.map(row => row.querySelector("code")?.textContent)).toEqual(["mega_aa-******-01", "mega_bb-******-02", "mega_cc-******-03"]);
    const expiry = rows.map(row => row.querySelector('[data-mega-settings="token-expires"]')?.textContent ?? "");
    expect(expiry[0]).toBe("Never expires");
    expect(expiry[1]).toMatch(/^Expires /);
    expect(expiry[2]).toBe("Expired");
    expect(container.textContent).not.toContain("mega_plaintext_secret_value");
  });

  it("generates with the default 90-day expiry, then with a chosen one, revealing the plaintext once", async () => {
    await render();
    const select = container.querySelector<HTMLSelectElement>('[data-mega-settings="tokens-expiry"]')!;
    expect([...select.options].map(option => option.value)).toEqual(["30", "90", "365"]);
    expect(select.value).toBe("90");

    await click('[data-mega-settings="tokens-generate"]');
    expect(requests.find(request => request.method === "POST")?.body).toEqual({ expiresInDays: 90 });
    expect(container.querySelector('[data-mega-settings="token-plaintext"]')?.textContent).toBe("mega_plaintext_secret_value");
    await click('[data-mega-settings="token-reveal-done"]');
    expect(container.querySelector('[data-mega-settings="token-plaintext"]')).toBeNull();
    expect(container.textContent).not.toContain("mega_plaintext_secret_value");

    await act(async () => {
      Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, "value")?.set?.call(select, "30");
      select.dispatchEvent(new Event("change", { bubbles: true }));
    });
    await click('[data-mega-settings="tokens-generate"]');
    expect(requests.filter(request => request.method === "POST").map(request => request.body)).toEqual([
      { expiresInDays: 90 },
      { expiresInDays: 30 },
    ]);
  });

  it("revokes a token after confirmation", async () => {
    await render();
    await click('[data-token-id="2"] [data-mega-settings="token-delete"]');
    await click('[data-mega-settings="token-delete-confirm"]');
    expect(requests.some(request => request.method === "DELETE" && request.path === "/api/mega/user/tokens/2")).toBe(true);
    expect(container.querySelector('[data-token-id="2"]')).toBeNull();
  });
});
