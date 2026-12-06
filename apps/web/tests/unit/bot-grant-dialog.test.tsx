// @vitest-environment happy-dom
// BOT-35: Unit tests for BotGrantDialog (default 30m TTL, max 24h guard, subset selection, one-time secret + countdown, close/unmount memory clear, zero bot token).
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { getTranslation } from "@megaui/i18n";

vi.mock("@/hooks/use-translation", () => ({
  useTranslation: () => ({ t: getTranslation("en"), locale: "en" }),
}));

import {
  BotGrantDialog,
  type GrantableBotOption,
} from "@/app/[lang]/workspace/settings/components/bot-grant-dialog";

let root: Root;
let container: HTMLDivElement;

function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const descriptor = Object.getOwnPropertyDescriptor(
    window.HTMLInputElement.prototype,
    "value",
  );
  descriptor?.set?.call(input, value);
  input.dispatchEvent(new Event("input", { bubbles: true }));
}

const SAMPLE_BOTS: GrantableBotOption[] = [
  {
    id: "bot_1",
    slug: "orion-reviewer",
    displayName: "Orion Reviewer",
    description: null,
    allowedScopes: ["code:read", "docs:write"],
    allowedPathPrefixes: ["/apps/web"],
  },
  {
    id: "bot_docs",
    slug: "docs-only-bot",
    displayName: "Docs Only Bot",
    description: null,
    allowedScopes: ["docs:write"],
    allowedPathPrefixes: [],
  },
];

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

describe("BotGrantDialog (BOT-35)", () => {
  it("defaults TTL to 1800s, blocks > 86400s / <= 0, shows zero renew or bot token UI, displays one-time mgrant_ + countdown, and clears on close", async () => {
    const fetchMock = vi.fn(async () =>
      new Response(
        JSON.stringify({
          data: {
            grant: {
              id: "bgrant_once_1",
              expiresAt: new Date(Date.now() + 1800_000).toISOString(),
            },
            plaintextGrant: "mgrant_once_secret_1234567890abcdef",
          },
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);

    const onIssued = vi.fn();

    function Harness() {
      const [open, setOpen] = useState(true);
      return createElement(BotGrantDialog, {
        open,
        bots: SAMPLE_BOTS,
        onClose: () => setOpen(false),
        onIssued,
      });
    }

    await act(async () => {
      root.render(createElement(Harness));
    });

    const ttlInput = container.querySelector('input[name="ttlSeconds"]') as HTMLInputElement;
    expect(ttlInput.value).toBe("1800");
    // Zero renew/extend buttons and zero bot token exposure
    const buttonLabels = Array.from(container.querySelectorAll("button")).map(
      (b) => b.textContent?.toLowerCase() ?? "",
    );
    expect(buttonLabels.some((lbl) => lbl.includes("renew") || lbl.includes("extend"))).toBe(false);
    expect(container.textContent).not.toContain("mbot_");
    // Only bot_1's allowedScopes are rendered (cl:collab_write is NOT offered)
    expect(container.querySelector('input[name="grant-scope-code:read"]')).not.toBeNull();
    expect(container.querySelector('input[name="grant-scope-cl:collab_write"]')).toBeNull();

    // Reject TTL > 86400
    const form = container.querySelector('[data-testid="bot-grant-form"]') as HTMLFormElement;
    await act(async () => {
      setNativeInputValue(ttlInput, "86401");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(container.querySelector('[data-testid="bot-grant-error"]')).not.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Reject TTL <= 0
    await act(async () => {
      setNativeInputValue(ttlInput, "0");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(fetchMock).not.toHaveBeenCalled();

    // Valid submit (1800s) -> shows one-time mgrant_ + countdown
    await act(async () => {
      setNativeInputValue(ttlInput, "1800");
    });
    await act(async () => {
      form.dispatchEvent(new Event("submit", { bubbles: true, cancelable: true }));
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(onIssued).toHaveBeenCalledTimes(1);
    expect(container.querySelector('[data-testid="bot-grant-plaintext"]')?.textContent).toBe(
      "mgrant_once_secret_1234567890abcdef",
    );
    expect(container.querySelector('[data-testid="bot-grant-countdown"]')?.textContent).toMatch(
      /\d{2}:\d{2}:\d{2}/,
    );

    // Close clears secret & closes dialog
    const closeBtn = container.querySelector('[data-testid="bot-grant-close-btn"]') as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('[data-testid="bot-grant-dialog"]')).toBeNull();
    expect(container.textContent).not.toContain("mgrant_once_secret_1234567890abcdef");
  });
});
