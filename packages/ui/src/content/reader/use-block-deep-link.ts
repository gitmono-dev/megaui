/**
 * megaui:libs/react-shared/components/mega/content/use-block-deep-link.ts@0ff3a9d
 *
 * Diff vs upstream (RN-37):
 * - Expands collapsed ancestors (`data-collapsed="true"`) along the target
 *   block's path inside the container before calling `scrollIntoView`.
 * - Clears any active `data-mega-block-highlight` on the previous target
 *   immediately on `blockParam` change or cleanup/unmount.
 */
'use client'

import { useEffect, type RefObject } from 'react'

function expandCollapsedAncestors(target: HTMLElement, boundary: HTMLElement | null): HTMLElement[] {
  const expanded: HTMLElement[] = []
  let ancestor = target.parentElement
  while (ancestor && ancestor !== boundary) {
    if (ancestor.getAttribute('data-collapsed') === 'true') {
      ancestor.removeAttribute('data-collapsed')
      expanded.push(ancestor)
    }
    ancestor = ancestor.parentElement
  }
  return expanded
}

export function useBlockDeepLinkHighlight(
  blockParam: string,
  ready: boolean,
  containerRef?: RefObject<HTMLElement | null>,
): void {
  useEffect(() => {
    if (!blockParam || !ready) return undefined

    let cancelled = false
    let pollTimer: number | undefined
    let clearTimer: number | undefined
    let highlightedTarget: HTMLElement | null = null
    let collapseGuard: MutationObserver | undefined
    let guardListenerRoot: HTMLElement | Document | null = null
    let onCollapseToggleClick: ((event: Event) => void) | undefined
    const startedAt = Date.now()

    const stopCollapseGuard = () => {
      collapseGuard?.disconnect()
      collapseGuard = undefined
      if (guardListenerRoot && onCollapseToggleClick) {
        guardListenerRoot.removeEventListener('click', onCollapseToggleClick, true)
      }
      guardListenerRoot = null
      onCollapseToggleClick = undefined
    }

    const findTarget = (): HTMLElement | null => {
      const scope = containerRef?.current ?? document
      return scope.querySelector<HTMLElement>(`[data-block-id="${CSS.escape(blockParam)}"]`)
        ?? (document.getElementById(`block-${blockParam}`) as HTMLElement | null)
    }

    const tryHighlight = () => {
      if (cancelled) return
      const target = findTarget()
      if (!target) {
        if (Date.now() - startedAt < 5_000) {
          pollTimer = window.setTimeout(tryHighlight, 50)
        }
        return
      }
      const boundary = containerRef?.current ?? null
      const expanded = expandCollapsedAncestors(target, boundary)
      target.scrollIntoView({ behavior: 'smooth', block: 'start' })
      highlightedTarget = target
      target.setAttribute('data-mega-block-highlight', 'true')

      // Lexical reader plugins (e.g. TagReferencesPlugin node transforms) flush an
      // immediate post-mount update whose MegaBlockNode.updateDOM re-applies
      // `data-collapsed="true"` from unchanged EditorState. Re-clear it while
      // the deep-link settle window is active unless the user toggles collapse.
      if (expanded.length > 0 && typeof MutationObserver !== 'undefined') {
        onCollapseToggleClick = (event: Event) => {
          const eventTarget = event.target
          if (eventTarget instanceof Element && eventTarget.closest('[data-mega-content="collapse-toggle"]')) {
            stopCollapseGuard()
          }
        }
        guardListenerRoot = boundary ?? document
        guardListenerRoot.addEventListener('click', onCollapseToggleClick, true)

        collapseGuard = new MutationObserver(() => {
          if (cancelled) return
          let reExpanded = false
          for (const ancestor of expanded) {
            if (ancestor.isConnected && ancestor.getAttribute('data-collapsed') === 'true') {
              ancestor.removeAttribute('data-collapsed')
              reExpanded = true
            }
          }
          if (reExpanded) {
            target.scrollIntoView({ behavior: 'smooth', block: 'start' })
          }
        })
        for (const ancestor of expanded) {
          collapseGuard.observe(ancestor, { attributes: true, attributeFilter: ['data-collapsed'] })
        }
      }

      clearTimer = window.setTimeout(() => {
        stopCollapseGuard()
        target.removeAttribute('data-mega-block-highlight')
        if (highlightedTarget === target) highlightedTarget = null
      }, 2_500)
    }

    tryHighlight()
    return () => {
      cancelled = true
      stopCollapseGuard()
      if (pollTimer !== undefined) window.clearTimeout(pollTimer)
      if (clearTimer !== undefined) window.clearTimeout(clearTimer)
      if (highlightedTarget) {
        highlightedTarget.removeAttribute('data-mega-block-highlight')
        highlightedTarget = null
      }
    }
  }, [blockParam, ready, containerRef])
}
