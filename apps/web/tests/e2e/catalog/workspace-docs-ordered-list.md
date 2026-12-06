# workspace-docs-ordered-list e2e catalog

> Specification: RN-05 / RN-41 (ADR-RN-02)
> Provenance: megaui-only ordered-list display, `1.` Space input, non-trigger guards, and block-start vs non-start Backspace editing

## Purpose

Verify that persisted `listKind="ordered"` blocks display computed 1-based indices in the document editor (main view and writable sidebar), snapshot reader, focused subtrees, and TODO/DONE combinations, recomputing live on structural edits without persisting indices into saved document JSON, and verify `document`-preset keyboard input (`1.` + Space prefix conversion with strict non-trigger guards, caret placement, and block-start vs non-start Backspace).

## Scenario

| ID | Name | Acceptance criteria |
|---|---|---|
| S-01 | Editor ordered-list continuity across 9 cases (consecutive run, 6 block-container breaks, inline content non-break, independent nested levels) | RN-05-01 |
| S-02 | Reader ordered-list host visibility, `data-list-index`, and `::before` content across the same 9 cases | RN-05-02 |
| S-03 | Ordered index stability across normal view, `?block=` focus, exit focus, and writable sidebar | RN-05-03 |
| S-04 | Snapshot `?v=1` displays version 1 ordering when current version differs | RN-05-04 |
| S-05 | Clicking checkbox on an ordered DONE block transitions to TODO without changing index | RN-05-05 |
| S-06 | Live index recomputation on `Alt+ArrowUp` reorder and `/` Table insert/delete without reload | RN-05-06 |
| S-07 | Legacy `$insertNestedMegaListItem("ordered")` items retain literal `1. `, display index 2, and save without persisting index | RN-05-09 |
| S-08 | Typing `1.` + Space at block start converts to ordered, preserves inline formats/refs, and updates sibling indices | RN-41-01 |
| S-09 | Non-triggering `1.` + Space cases (after ref, ref-split, line end, ranged selection, inline code `1`/`.`, nested code block) type literal space | RN-41-02 |
| S-10 | Backspace outside collapsed block start (middle, after inline ref matching baseline, non-collapsed range) preserves `ordered` | RN-41-07 |
| S-11 | Typing `x` immediately after `1.` + Space inserts before remaining text | RN-41-08 |
| S-12 | Backspace at true block start clears `ordered`, preserves content, and renumbers sibling B to 1 | RN-41-09 |

## Assertions

- Every ordered block in the editor carries `data-list-index` and renders a visible `[data-mega-content="list-index"]` marker matching `<N>.` with a non-zero bounding box, coexisting with TODO/DONE checkboxes and nested guide lines.
- Non-ordered block containers (`mega-block`, `listKind="bullet"`, `mega-code-block`, `mega-hr-block`, `mega-table-block`, `mega-outline-table`) reset numbering to `1`; parent inline text and images between ordered child blocks do not interrupt numbering.
- Snapshot reader renders visible ordered hosts with matching `data-list-index` and visible `::before` pseudo-element content.
- Focusing a block via `?block=` or opening it in the writable sidebar keeps its index (`2`) independent of hidden siblings.
- Legacy items produced by `packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts` display index `2` while keeping literal `1. `, and autosaved JSON deep-equals the initial JSON plus only the typed text (no `data-list-index` persisted).
- Typing `1.` + Space at true block start in `document` preset converts the block to `listKind="ordered"`, removes only `1.`, preserves block ID and remaining inline formats/refs in order, places the caret before remaining text (`xabc`), and immediately renumbers sibling ordered blocks (`1`, `2`).
- All 7 non-trigger cases (after inline ref, ref-split `1` and `.`, end of `1.abc`, ranged selection `abc`, inline-code `1`, inline-code `.`, and nested code block) insert a literal space without setting `listKind`.
- Backspace outside collapsed block start (middle of `abc`, offset `0` after inline `mega-ref` matching the `4bac841` baseline where the preceding ref is deleted immediately, and non-collapsed range `ab`) keeps `listKind="ordered"` and leaves neighbors intact; collapsed Backspace at true block start clears `listKind`, preserves content, and renumbers sibling B to `1`.
- `BOT-44` contract alignment: S-04 direct `POST /api/mega/docs/:id/save` carries `expectedBotWriteEpoch: 1`.
