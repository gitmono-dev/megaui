# workspace-docs-code-block e2e catalog

## Purpose

Code blocks and dividers follow their parent block when it is folded, in both the editor and the reader. Focusing a block hides those leaves outside the focused subtree. A code block is marked with `data-mega-leaf-block="code"` and never receives `data-block-id`.

## Scenario

| ID | Name | Acceptance criteria |
|---|---|---|
| S-01 | Fold button for a code or divider child | RN-40-01 |
| S-02 | Fold hides the leaf and keeps inline code | RN-40-02, RN-40-03, RN-40-11 |
| S-03 | Focus hides leaves outside the subtree | RN-40-04, RN-40-05, RN-40-06 |
| S-04 | Sidebar focus leaves the main outline unchanged | RN-40-07 |
| S-05 | Reader fold and expand | RN-40-08, RN-40-09 |
| S-06 | Code-block keys | RN-35-08, RN-35-09, RN-35-10 |
| S-07 | Code-block literal preservation on save | RN-26-03 |
| S-08 | Space in or across code contexts stays literal | RN-26-13 |
| S-09 | Typeahead menus and search requests suppressed inside code blocks | RN-36-05 |
| S-10 | Code menu, fenced input, highlighting, folding and source persistence | RN-04-12, RN-04-13 |

## Assertions

- An empty trigger becomes a single numbered code leaf. Pasting Go, folding it and selecting a language preserves the source, including a trailing blank line. Inline code stays in its own text block. A typed Rust fence and a Go command create separate language-specific leaves.

- Hovering the parent bullet shows the fold button when the only child block is a code block or a divider. A parent whose own text contains inline code and has no child block does not get a button. The code block element has no `data-block-id`.
- Folding hides the code block or divider and leaves the parent's inline code visible. Expanding restores the leaf, and the code text is unchanged.
- Focusing block B hides the four leaves outside B and the two leaves under its folded descendant. Leaves directly under B stay visible. Expanding and folding that descendant shows and hides its leaves without leaving the focus.
- Escape restores the four outside leaves.
- Opening B in the sidebar shows B and its visible leaves there, hides the outside leaves in the sidebar, and leaves the six previously visible leaves on the main outline.
- Inside a code block, one Enter inserts one newline, one Mod+Enter adds one following text block, and Backspace removes only an empty code block. Tab and Shift+Tab edit the current line and leave focus in the code block. Delete, a middle Backspace, a selected deletion, and Backspace at the start of a later line keep the ordinary editing result.
- Saving a document after editing another block preserves a `[[标题]]` text node inside a code block unchanged in both the saved payload and the visible code block.
- Pressing Space inside a nested code block under `#`, after inline-code `#`, inside inline-code `ab` after plain `# `, or after three adjacent `#` characters where the middle `#` is inline code inserts a literal space without changing block variant or character formatting.
- On the document page, typing `[[`, `((`, `{{`, and `/` opens the four typeahead menus in an ordinary block (with `((` and `{{` calling `/api/mega/search`), while typing those triggers inside code blocks persists the exact typed text in the serialized code block, opens zero menus, sends zero search requests, and lets Enter after standalone `/` add a newline inside the code block without altering the outer block.
