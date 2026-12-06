// @vitest-environment happy-dom
import { afterEach, describe, expect, it } from "vitest"
import { cleanup, render, screen } from "@testing-library/react"
import * as matchers from "@testing-library/jest-dom/matchers"

import { BotAttributionBadge } from "./bot-attribution-badge"
import { ChatMessage, type ChatMessageAuthor } from "./chat-message"

expect.extend(matchers)
afterEach(() => cleanup())

const AUTHOR: ChatMessageAuthor = { id: "u1", displayName: "Alice", avatarInitials: "AL" }

describe("BotAttributionBadge & ChatMessage attribution slot (BOT-18)", () => {
  it("renders bot display name, tag label, delegated label, stable testid, and aria-label", () => {
    render(
      <BotAttributionBadge
        botDisplayName="Release Bot"
        botTagLabel="Bot"
        delegatedLabel="delegated by Alice"
      />,
    )

    const badge = screen.getByTestId("bot-attribution-badge")
    expect(badge).toBeInTheDocument()
    expect(badge).toHaveAttribute("aria-label", "Release Bot (Bot) · delegated by Alice")
    expect(badge).toHaveTextContent("Bot")
    expect(badge).toHaveTextContent("Release Bot")
    expect(badge).toHaveTextContent("delegated by Alice")
  })

  it("safely renders special characters in botDisplayName as plain text", () => {
    const xssName = `<img src=x onerror="alert(1)">`
    render(
      <BotAttributionBadge
        botDisplayName={xssName}
        botTagLabel="机器人"
        delegatedLabel="由 Alice 委托"
      />,
    )

    const badge = screen.getByTestId("bot-attribution-badge")
    expect(badge).toHaveTextContent(xssName)
    expect(badge.querySelector("img")).toBeNull()
  })

  it("renders ChatMessage attribution slot right next to the author name", () => {
    const { container } = render(
      <ChatMessage
        attribution={
          <BotAttributionBadge
            botDisplayName="CI Bot"
            botTagLabel="Bot"
            delegatedLabel="via Alice"
          />
        }
        author={AUTHOR}
        body="Build passed."
        id="m-bot"
        timestampLabel="11:30"
      />,
    )

    const header = container.querySelector("header")!
    expect(header).toBeInTheDocument()
    const strong = header.querySelector("strong")!
    expect(strong).toHaveTextContent("Alice")
    expect(strong.nextElementSibling).toHaveAttribute("data-testid", "bot-attribution-badge")
    expect(screen.getByText("Build passed.")).toBeInTheDocument()
  })

  it("keeps ChatMessage DOM identical when attribution prop is omitted", () => {
    const { container } = render(
      <ChatMessage
        author={AUTHOR}
        body="Human message."
        id="m-human"
        timestampLabel="11:31"
      />,
    )

    const header = container.querySelector("header")!
    expect(screen.queryByTestId("bot-attribution-badge")).not.toBeInTheDocument()
    expect(header.children).toHaveLength(2)
    expect(header.children[0]?.tagName).toBe("STRONG")
    expect(header.children[1]?.tagName).toBe("SPAN")
  })
})
