# workspace-docs-ordered-list e2e catalog

> Specification: RN-05 (ADR-RN-02)
> Provenance: megaui-only ordered-list display across document editor, reader, snapshots, focus, and sidebar

## Purpose

Verify that persisted `listKind="ordered"` blocks display computed 1-based indices in the document editor (main view and writable sidebar), snapshot reader, focused subtrees, and TODO/DONE combinations, recomputing live on structural edits without persisting indices into saved document JSON.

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

## Assertions

- Every ordered block in the editor carries `data-list-index` and renders a visible `[data-mega-content="list-index"]` marker matching `<N>.` with a non-zero bounding box, coexisting with TODO/DONE checkboxes and nested guide lines.
- Non-ordered block containers (`mega-block`, `listKind="bullet"`, `mega-code-block`, `mega-hr-block`, `mega-table-block`, `mega-outline-table`) reset numbering to `1`; parent inline text and images between ordered child blocks do not interrupt numbering.
- Snapshot reader renders visible ordered hosts with matching `data-list-index` and visible `::before` pseudo-element content.
- Focusing a block via `?block=` or opening it in the writable sidebar keeps its index (`2`) independent of hidden siblings.
- Legacy items produced by `packages/ui/src/content/editor/__fixtures__/generate-legacy-ordered-list.ts` display index `2` while keeping literal `1. `, and autosaved JSON deep-equals the initial JSON plus only the typed text (no `data-list-index` persisted).
