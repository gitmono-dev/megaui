# workspace-docs-backlinks e2e catalog

> Specification: RN-37
> Provenance: megaui-only (Backlinks source block breadcrumbs, item links, editor focus subtree & readonly deep-link highlight)

## Purpose

End-to-end coverage on the live integration stack (`bash scripts/e2e-live-stack.sh`) for clicking individual Linked References entries: navigating to distinct `?block=` source blocks within the same document, entering focused subtrees for editors (including targets under collapsed ancestors while keeping unrelated siblings hidden), scrolling and highlighting targets for readonly viewers (with temporary collapse expansion and zero body-save writes), and clickable fallback/single/dual summary item links.

## Scenarios

| ID | Name | AC |
|----|------|----|
| RN-37-06 | Clicking two refs in the same source doc navigates to each ref's `?block=` and shows the matching block | RN-37-06 |
| RN-37-07 | Editor clicking backlink enters focused subtree (`data-mega-block-focus="target"`) and hides unrelated siblings | RN-37-07 |
| RN-37-08 | Editor clicking backlink under a collapsed ancestor shows focused block while keeping unrelated siblings hidden | RN-37-08 |
| RN-37-09 | Readonly viewer clicking backlink opens reader view (no editor), scrolls off-screen block into viewport, and highlights it | RN-37-09 |
| RN-37-10 | Readonly viewer clicking backlink under collapsed ancestor temporarily expands it with non-zero box, viewport intersection, and highlight | RN-37-10 |
| RN-37-11 | Readonly temporary expand sends zero body-save requests and reloading without `?block=` preserves collapsed ancestor | RN-37-11 |
| RN-37-12 | Clickable `linked-ref-item-link` covers empty summary/path title fallback, null-context `targetBlockSummary`-only (visible, text, accessible name, navigation), dual summary, and single context summary | RN-37-12 |

## Notes

- Run via `bash scripts/e2e-live-stack.sh apps/web/tests/e2e/workspace-docs-backlinks.spec.ts`.
- Uses real BFF, real Postgres (`mega_doc_collaborators` `viewer` role for readonly tests and direct `context_summary = NULL` update for legacy backfilled block ref in `RN-37-12`), and real Chromium.
