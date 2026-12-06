// @vitest-environment happy-dom
// BOT-39: Unit tests for MessageList Bot attribution slot and non-collapsing grouping rules.
import { act } from "react";
import { createRoot, type Root } from "react-dom/client";
import { afterEach, describe, expect, it, vi } from "vitest";
import type { ChatMessage } from "@megaui/core";
import { getTranslation } from "@megaui/i18n";

vi.mock("@/components/markdown-content", () => ({
  MarkdownContent: ({ text }: { text: string }) => <span>{text}</span>,
}));

vi.mock("@/components/markdown-composer", () => ({
  MarkdownComposer: () => null,
}));

import { MessageList } from "@/app/[lang]/workspace/channels/components/message-list";

(globalThis as unknown as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

const ALICE = {
  id: "user-alice",
  username: "alice",
  displayName: "Alice",
  avatarInitials: "AL",
};

const BOT_A = { id: "bot-a", slug: "deploy-bot", displayName: "Deploy Bot" };
const BOT_B = { id: "bot-b", slug: "triage-bot", displayName: "Triage Bot" };

function msg(
  id: string,
  text: string,
  botAttribution?: { id: string; slug: string; displayName: string },
): ChatMessage {
  return {
    id,
    channelId: "ch-1",
    author: ALICE,
    botAttribution,
    segments: [{ type: "text", text }],
    reactions: [],
    createdAt: "2026-12-06T03:00:00.000Z",
  };
}

describe("MessageList Bot attribution & grouping (BOT-39)", () => {
  let container: HTMLDivElement | null = null;
  let root: Root | null = null;

  afterEach(async () => {
    if (root) {
      await act(async () => {
        root!.unmount();
      });
      root = null;
    }
    container?.remove();
    container = null;
  });

  it("renders BotAttributionBadge and never collapses human<->Bot or BotA<->BotB messages for the same delegator, while preserving human+human grouping", async () => {
    container = document.createElement("div");
    document.body.appendChild(container);
    root = createRoot(container);

    const chat = getTranslation("en").workspace.chat;
    const messages: ChatMessage[] = [
      msg("m-h1", "Human first"),
      msg("m-h2", "Human second (should group)"),
      msg("m-ba1", "Bot A right after human (must NOT group)", BOT_A),
      msg("m-ba2", "Bot A follow-up (same bot, may group)", BOT_A),
      msg("m-bb1", "Bot B right after Bot A (must NOT group)", BOT_B),
      msg("m-h3", "Human right after Bot B (must NOT group)"),
    ];

    await act(async () => {
      root!.render(
        <MessageList
          botDelegatedBy={chat.list.botDelegatedBy}
          botTagLabel={chat.list.botTagLabel}
          editedLabel={chat.list.edited}
          jumpToLatestLabel={chat.list.jumpToLatest}
          listAriaLabel={chat.list.listAriaLabel}
          messages={messages}
          onReaction={() => {}}
          reactionAddLabel="+"
          threadRepliesLabel={(c) => `${c} replies`}
        />,
      );
    });

    const getCard = (id: string) =>
      container!.querySelector(`[data-slot="chat-message"][data-message-id="${id}"]`)!;

    // 1. Human first -> ungrouped, no bot badge
    expect(getCard("m-h1").getAttribute("data-message-grouped")).toBe("false");
    expect(getCard("m-h1").querySelector('[data-testid="bot-attribution-badge"]')).toBeNull();

    // 2. Human second -> grouped (existing behavior preserved!)
    expect(getCard("m-h2").getAttribute("data-message-grouped")).toBe("true");
    expect(getCard("m-h2").querySelector('[data-testid="bot-attribution-badge"]')).toBeNull();

    // 3. Bot A immediately after same-delegator human -> NOT grouped, renders Bot A badge
    expect(getCard("m-ba1").getAttribute("data-message-grouped")).toBe("false");
    const badgeA = getCard("m-ba1").querySelector('[data-testid="bot-attribution-badge"]');
    expect(badgeA).not.toBeNull();
    expect(badgeA!.textContent).toContain("Deploy Bot");
    expect(badgeA!.textContent).toContain("delegated by Alice");

    // 4. Bot A second consecutive -> grouped under same Bot A
    expect(getCard("m-ba2").getAttribute("data-message-grouped")).toBe("true");

    // 5. Bot B immediately after Bot A (same delegator) -> NOT grouped, renders Bot B badge
    expect(getCard("m-bb1").getAttribute("data-message-grouped")).toBe("false");
    const badgeB = getCard("m-bb1").querySelector('[data-testid="bot-attribution-badge"]');
    expect(badgeB).not.toBeNull();
    expect(badgeB!.textContent).toContain("Triage Bot");
    expect(badgeB!.textContent).toContain("delegated by Alice");

    // 6. Human immediately after Bot B (same delegator) -> NOT grouped, no bot badge
    expect(getCard("m-h3").getAttribute("data-message-grouped")).toBe("false");
    expect(getCard("m-h3").querySelector('[data-testid="bot-attribution-badge"]')).toBeNull();
  });
});
