// @vitest-environment happy-dom
// BOT-20: Unit tests for 8th settings section "bot-grants" routing, list rendering, zero secrets, and one-click revoke.
import { act, createElement } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTranslation } from "@megaui/i18n";

vi.mock("@/hooks/use-translation", () => ({
  useTranslation: () => ({ t: getTranslation("en"), locale: "en" }),
}));

import {
  BotGrantsSection,
  type UserBotGrantRow,
} from "@/app/[lang]/workspace/settings/components/bot-grants-section";
import {
  ENABLED_SETTINGS_SECTIONS,
  parseSettingsSection,
} from "@/app/[lang]/workspace/settings/settings-section";

let root: Root;
let container: HTMLDivElement;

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

describe("BOT-20 settings section 'bot-grants' & BotGrantsSection", () => {
  it("registers 'bot-grants' as the 8th settings section, with the restored PAT section 'tokens' after 'ssh-keys'", () => {
    expect(ENABLED_SETTINGS_SECTIONS).toHaveLength(8);
    expect(ENABLED_SETTINGS_SECTIONS[7]).toBe("bot-grants");
    expect(ENABLED_SETTINGS_SECTIONS.indexOf("tokens")).toBe(ENABLED_SETTINGS_SECTIONS.indexOf("ssh-keys") + 1);
    expect(parseSettingsSection("bot-grants")).toBe("bot-grants");
    expect(parseSettingsSection("tokens")).toBe("tokens");
    for (const prior of [
      "profile",
      "account-security",
      "ssh-keys",
      "appearance",
      "notifications",
      "shortcuts",
    ] as const) {
      expect(parseSettingsSection(prior)).toBe(prior);
    }
  });

  it("renders user grants without secrets/bot tokens and revokes via POST /api/mega/bot-grants/:id/revoke", async () => {
    let grants: UserBotGrantRow[] = [
      {
        id: "bgrant_1",
        botId: "bot_1",
        botSlug: "orion-reviewer",
        botDisplayName: "Orion Reviewer",
        userId: "usr_alice",
        label: "PR helper",
        grantPrefix: "mgrant_abcd1234",
        scopes: ["code:read", "docs:write"],
        pathPrefixes: ["/apps/web"],
        resourceIds: [],
        expiresAt: new Date(Date.now() + 1800_000).toISOString(),
        lastUsedAt: null,
        revokedAt: null,
        createdAt: "2026-12-06T00:00:00.000Z",
      },
    ];
    const revokeCalls: string[] = [];

    vi.stubGlobal(
      "fetch",
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        const method = init?.method ?? "GET";
        if (url === "/api/mega/bot-grants" && method === "GET") {
          return new Response(JSON.stringify({ data: { grants } }), { status: 200 });
        }
        if (url === "/api/mega/bot-grants/bgrant_1/revoke" && method === "POST") {
          revokeCalls.push(url);
          grants = grants.map((g) =>
            g.id === "bgrant_1" ? { ...g, revokedAt: new Date().toISOString() } : g,
          );
          return new Response(JSON.stringify({ data: { grant: grants[0] } }), { status: 200 });
        }
        return new Response("not found", { status: 404 });
      }),
    );

    await act(async () => {
      root.render(createElement(BotGrantsSection));
    });

    expect(container.textContent).toContain("Orion Reviewer");
    expect(container.textContent).toContain("code:read");
    expect(container.textContent).toContain("/apps/web");
    expect(container.querySelector('[data-testid="grant-status-bgrant_1"]')?.textContent).toBe("Active");
    expect(container.textContent).not.toContain("mbot_");
    expect(container.textContent).not.toContain("grantHash");

    const revokeBtn = container.querySelector('[data-testid="revoke-grant-btn-bgrant_1"]') as HTMLButtonElement;
    await act(async () => {
      revokeBtn.click();
    });

    expect(revokeCalls).toEqual(["/api/mega/bot-grants/bgrant_1/revoke"]);
    expect(container.querySelector('[data-testid="grant-status-bgrant_1"]')?.textContent).toBe("Revoked");
    expect(container.querySelector('[data-testid="revoke-grant-btn-bgrant_1"]')).toBeNull();
  });
});
