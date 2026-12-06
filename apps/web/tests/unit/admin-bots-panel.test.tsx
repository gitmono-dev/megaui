// @vitest-environment happy-dom
// BOT-05: Component unit tests for /workspace/admin/bots panel (list, create, edit, deactivate confirm, reactivate, 403 guard).
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotsPanel, type AdminBotRow } from "@/app/[lang]/workspace/admin/bots/bots-panel";

let root: Root;
let container: HTMLDivElement;

function makeBot(overrides: Partial<AdminBotRow> = {}): AdminBotRow {
  return {
    id: "bot_1",
    slug: "orion-reviewer",
    displayName: "Orion Reviewer",
    description: "Code reviewer",
    status: "active",
    allowedScopes: ["code:read", "cl:read"],
    allowedPathPrefixes: ["/apps/web"],
    createdBy: "usr_admin",
    disabledAt: null,
    createdAt: "2026-12-06T00:00:00.000Z",
    updatedAt: "2026-12-06T00:00:00.000Z",
    ...overrides,
  };
}

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  container = document.createElement("div");
  document.body.append(container);
  root = createRoot(container);
});

afterEach(async () => {
  await act(async () => root.unmount());
  container.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("BotsPanel (BOT-05)", () => {
  it("hides management controls when API rejects with 403", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => new Response(JSON.stringify({ error: { code: "MEGA_FORBIDDEN" } }), { status: 403 })),
    );

    await act(async () => {
      root.render(createElement(BotsPanel, { locale: "en" }));
    });

    expect(container.querySelector('[data-testid="admin-bots-forbidden"]')).not.toBeNull();
    expect(container.querySelector('[data-testid="create-bot-form"]')).toBeNull();
  });

  it("renders list, creates bot, edits bot, confirms deactivation before calling API, and reactivates", async () => {
    let bots: AdminBotRow[] = [makeBot()];
    const calls: Array<{ url: string; method: string; body?: unknown }> = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        const body = init?.body ? JSON.parse(String(init.body)) : undefined;
        calls.push({ url, method, body });

        if (url === "/api/mega/system-admin/bots" && method === "GET") {
          return new Response(JSON.stringify({ data: { bots } }), { status: 200 });
        }
        if (url === "/api/mega/system-admin/bots" && method === "POST") {
          const created = makeBot({
            id: "bot_2",
            slug: body.slug,
            displayName: body.displayName,
            allowedScopes: body.allowedScopes,
            allowedPathPrefixes: body.allowedPathPrefixes,
          });
          bots = [created, ...bots];
          return new Response(JSON.stringify({ data: { bot: created } }), { status: 200 });
        }
        if (url === "/api/mega/system-admin/bots/bot_1" && method === "PATCH") {
          bots = bots.map((b) =>
            b.id === "bot_1"
              ? { ...b, displayName: body.displayName, allowedPathPrefixes: body.allowedPathPrefixes }
              : b,
          );
          return new Response(JSON.stringify({ data: { bot: bots.find((b) => b.id === "bot_1") } }), {
            status: 200,
          });
        }
        if (url === "/api/mega/system-admin/bots/bot_1/deactivate" && method === "POST") {
          bots = bots.map((b) => (b.id === "bot_1" ? { ...b, status: "disabled" } : b));
          return new Response(JSON.stringify({ data: { bot: bots.find((b) => b.id === "bot_1") } }), {
            status: 200,
          });
        }
        if (url === "/api/mega/system-admin/bots/bot_1/reactivate" && method === "POST") {
          bots = bots.map((b) => (b.id === "bot_1" ? { ...b, status: "active" } : b));
          return new Response(JSON.stringify({ data: { bot: bots.find((b) => b.id === "bot_1") } }), {
            status: 200,
          });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    await act(async () => {
      root.render(createElement(BotsPanel, { locale: "en" }));
    });

    // Initial list displays bot name, slug, status, scopes, prefixes
    expect(container.textContent).toContain("Orion Reviewer");
    expect(container.textContent).toContain("orion-reviewer");
    expect(container.textContent).toContain("/apps/web");
    expect(container.querySelector('[data-testid="bot-status-bot_1"]')?.textContent).toBe("Active");

    // Create new bot
    const slugInput = container.querySelector('input[name="slug"]') as HTMLInputElement;
    const nameInput = container.querySelector('input[name="displayName"]') as HTMLInputElement;
    const prefixInput = container.querySelector('input[name="allowedPathPrefixes"]') as HTMLInputElement;
    const createForm = container.querySelector('[data-testid="create-bot-form"]') as HTMLFormElement;
    await act(async () => {
      setNativeInputValue(slugInput, "docs-helper");
      setNativeInputValue(nameInput, "Docs Helper");
      setNativeInputValue(prefixInput, "/packages/core");
    });
    await act(async () => {
      createForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(calls.some((c) => c.url === "/api/mega/system-admin/bots" && c.method === "POST")).toBe(true);
    expect(container.textContent).toContain("Docs Helper");

    // Edit bot_1
    const bot1Card = container.querySelector('[data-bot-id="bot_1"]')!;
    const editBtn = Array.from(bot1Card.querySelectorAll("button")).find((b) => b.textContent === "Edit")!;
    await act(async () => {
      editBtn.click();
    });
    const editName = container.querySelector('input[name="editDisplayName"]') as HTMLInputElement;
    const editForm = container.querySelector('[data-testid="edit-bot-form-bot_1"]') as HTMLFormElement;
    await act(async () => {
      setNativeInputValue(editName, "Orion v2");
    });
    await act(async () => {
      editForm.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(calls.some((c) => c.url === "/api/mega/system-admin/bots/bot_1" && c.method === "PATCH")).toBe(true);
    expect(container.textContent).toContain("Orion v2");

    // Deactivate requires confirmation dialog first
    const deactivateBtn = Array.from(
      container.querySelector('[data-bot-id="bot_1"]')!.querySelectorAll("button"),
    ).find((b) => b.textContent === "Deactivate")!;
    await act(async () => {
      deactivateBtn.click();
    });
    expect(container.querySelector('[data-testid="deactivate-confirm-bot_1"]')).not.toBeNull();
    expect(
      calls.some((c) => c.url === "/api/mega/system-admin/bots/bot_1/deactivate"),
    ).toBe(false);

    const confirmBtn = Array.from(
      container.querySelector('[data-testid="deactivate-confirm-bot_1"]')!.querySelectorAll("button"),
    ).find((b) => b.textContent === "Confirm deactivate")!;
    await act(async () => {
      confirmBtn.click();
    });
    expect(
      calls.some((c) => c.url === "/api/mega/system-admin/bots/bot_1/deactivate" && c.method === "POST"),
    ).toBe(true);
    expect(container.querySelector('[data-testid="bot-status-bot_1"]')?.textContent).toBe("Disabled");

    // Reactivate disabled bot
    const reactivateBtn = Array.from(
      container.querySelector('[data-bot-id="bot_1"]')!.querySelectorAll("button"),
    ).find((b) => b.textContent === "Reactivate")!;
    await act(async () => {
      reactivateBtn.click();
    });
    expect(
      calls.some((c) => c.url === "/api/mega/system-admin/bots/bot_1/reactivate" && c.method === "POST"),
    ).toBe(true);
    expect(container.querySelector('[data-testid="bot-status-bot_1"]')?.textContent).toBe("Active");
  });
});
