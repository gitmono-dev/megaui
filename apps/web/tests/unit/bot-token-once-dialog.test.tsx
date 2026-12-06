// @vitest-environment happy-dom
// BOT-34: Unit tests for BotTokenOnceDialog (one-time display, copy, close/unmount memory clearing, zero storage/URL persistence).
import { act, createElement, useState } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { BotTokenOnceDialog } from "@/app/[lang]/workspace/admin/bots/bot-token-once-dialog";

let root: Root;
let container: HTMLDivElement;

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  localStorage.clear();
  sessionStorage.clear();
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

describe("BotTokenOnceDialog (BOT-34)", () => {
  it("displays plaintext token once, copies to clipboard, clears memory on close, and never writes storage or URL", async () => {
    const secret = "mbot_once_secret_value_0123456789abcdef";
    const writeText = vi.fn(async () => {});
    Object.defineProperty(navigator, "clipboard", {
      value: { writeText },
      configurable: true,
    });

    function Harness() {
      const [token, setToken] = useState<string | null>(secret);
      return createElement(BotTokenOnceDialog, {
        locale: "en",
        plaintextToken: token,
        onClose: () => setToken(null),
      });
    }

    await act(async () => {
      root.render(createElement(Harness));
    });

    const dialog = container.querySelector('[data-testid="bot-token-once-dialog"]');
    expect(dialog).not.toBeNull();
    expect(container.querySelector('[data-testid="bot-token-plaintext"]')?.textContent).toBe(secret);

    // Copy button writes secret to clipboard
    const copyBtn = container.querySelector('[data-testid="bot-token-copy-btn"]') as HTMLButtonElement;
    await act(async () => {
      copyBtn.click();
    });
    expect(writeText).toHaveBeenCalledWith(secret);
    expect(copyBtn.textContent).toBe("Copied");

    // Zero persistence in localStorage, sessionStorage, or URL
    expect(JSON.stringify(localStorage)).not.toContain(secret);
    expect(JSON.stringify(sessionStorage)).not.toContain(secret);
    expect(window.location.href).not.toContain(secret);

    // Close clears state & removes dialog from DOM
    const closeBtn = container.querySelector('[data-testid="bot-token-once-close-btn"]') as HTMLButtonElement;
    await act(async () => {
      closeBtn.click();
    });
    expect(container.querySelector('[data-testid="bot-token-once-dialog"]')).toBeNull();
    expect(container.textContent).not.toContain(secret);
  });

  it("invokes onClose cleanup when unmounted while token is open", async () => {
    const onClose = vi.fn();
    await act(async () => {
      root.render(
        createElement(BotTokenOnceDialog, {
          locale: "en",
          plaintextToken: "mbot_unmount_secret_9876543210",
          onClose,
        }),
      );
    });
    expect(onClose).not.toHaveBeenCalled();

    await act(async () => {
      root.unmount();
    });
    expect(onClose).toHaveBeenCalledTimes(1);
    root = createRoot(container);
  });
});
