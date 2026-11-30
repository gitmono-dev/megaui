// @vitest-environment happy-dom
import '@testing-library/jest-dom/vitest'
import React, { useRef } from 'react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { act, cleanup, render } from '@testing-library/react'
import { useBlockDeepLinkHighlight } from './use-block-deep-link'

afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

beforeEach(() => {
  vi.useFakeTimers()
})

function Harness({
  blockParam,
  ready,
  scoped = false,
}: {
  blockParam: string
  ready: boolean
  scoped?: boolean
}) {
  const containerRef = useRef<HTMLDivElement | null>(null)
  useBlockDeepLinkHighlight(blockParam, ready, scoped ? containerRef : undefined)
  return (
    <div ref={containerRef} data-testid="scope">
      <div data-block-id="target">Target block</div>
    </div>
  )
}

describe('useBlockDeepLinkHighlight', () => {
  it('does nothing when blockParam is empty', () => {
    render(React.createElement(Harness, { blockParam: '', ready: true }))
    const target = document.querySelector('[data-block-id="target"]')
    expect(target).not.toHaveAttribute('data-mega-block-highlight')
  })

  it('does nothing when not ready', () => {
    render(React.createElement(Harness, { blockParam: 'target', ready: false }))
    act(() => {
      vi.advanceTimersByTime(200)
    })
    const target = document.querySelector('[data-block-id="target"]')
    expect(target).not.toHaveAttribute('data-mega-block-highlight')
  })

  it('scrolls to and highlights the matching block, then clears the highlight after a delay', () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})

    render(React.createElement(Harness, { blockParam: 'target', ready: true }))
    const target = document.querySelector('[data-block-id="target"]') as HTMLElement

    // Effect runs synchronously post-mount; the initial attempt should find the
    // already-rendered target without needing the retry loop.
    expect(scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'start' })
    expect(target).toHaveAttribute('data-mega-block-highlight', 'true')

    act(() => {
      vi.advanceTimersByTime(2_500)
    })
    expect(target).not.toHaveAttribute('data-mega-block-highlight')
  })

  it('polls until the block appears, then highlights it', () => {
    function DelayedHarness({ show }: { show: boolean }) {
      const containerRef = useRef<HTMLDivElement | null>(null)
      useBlockDeepLinkHighlight('late', true, containerRef)
      return (
        <div ref={containerRef} data-testid="scope">
          {show ? <div data-block-id="late">Late block</div> : null}
        </div>
      )
    }

    const { rerender } = render(React.createElement(DelayedHarness, { show: false }))
    expect(document.querySelector('[data-block-id="late"]')).toBeNull()

    rerender(React.createElement(DelayedHarness, { show: true }))
    act(() => {
      vi.advanceTimersByTime(50)
    })

    const target = document.querySelector('[data-block-id="late"]')
    expect(target).toHaveAttribute('data-mega-block-highlight', 'true')
  })

  it('gives up polling after the 5s timeout and never highlights a block that never appears', () => {
    render(React.createElement(Harness, { blockParam: 'never-exists', ready: true }))
    act(() => {
      vi.advanceTimersByTime(6_000)
    })
    // No matching element ever existed; nothing should have blown up, and no
    // stray highlight attribute should appear anywhere in the scope.
    expect(document.querySelector('[data-mega-block-highlight]')).toBeNull()
  })

  it('scopes lookup to containerRef when provided, ignoring matches outside it', () => {
    function ScopedOutsideHarness() {
      const containerRef = useRef<HTMLDivElement | null>(null)
      useBlockDeepLinkHighlight('dup', true, containerRef)
      return (
        <>
          <div data-block-id="dup" data-testid="outside">
            Outside
          </div>
          <div ref={containerRef} data-testid="scope">
            <div data-block-id="dup" data-testid="inside">
              Inside
            </div>
          </div>
        </>
      )
    }

    render(React.createElement(ScopedOutsideHarness))
    const outside = document.querySelector('[data-testid="outside"]')
    const inside = document.querySelector('[data-testid="inside"]')
    expect(inside).toHaveAttribute('data-mega-block-highlight', 'true')
    expect(outside).not.toHaveAttribute('data-mega-block-highlight')
  })

  it('RN-37-04: removes data-collapsed on target ancestors before scrollIntoView while leaving unrelated collapsed blocks collapsed', () => {
    let grandparentCollapsedAtScroll: string | null = 'not-called'
    let parentCollapsedAtScroll: string | null = 'not-called'
    let unrelatedCollapsedAtScroll: string | null = 'not-called'

    const scrollIntoView = vi
      .spyOn(HTMLElement.prototype, 'scrollIntoView')
      .mockClear()
      .mockImplementation(() => {
        grandparentCollapsedAtScroll =
          document.querySelector('[data-block-id="gp"]')?.getAttribute('data-collapsed') ?? null
        parentCollapsedAtScroll =
          document.querySelector('[data-block-id="par"]')?.getAttribute('data-collapsed') ?? null
        unrelatedCollapsedAtScroll =
          document.querySelector('[data-block-id="other"]')?.getAttribute('data-collapsed') ?? null
      })

    try {
      function CollapsedHarness() {
        const containerRef = useRef<HTMLDivElement | null>(null)
        useBlockDeepLinkHighlight('deep-target', true, containerRef)
        return (
          <div ref={containerRef} data-testid="scope">
            <div data-block-id="gp" data-collapsed="true">
              <div data-block-id="par" data-collapsed="true">
                <div data-block-id="deep-target">Deep target</div>
              </div>
            </div>
            <div data-block-id="other" data-collapsed="true">
              <div data-block-id="other-child">Unrelated child</div>
            </div>
          </div>
        )
      }

      render(React.createElement(CollapsedHarness))
      expect(scrollIntoView).toHaveBeenCalledTimes(1)
      expect(grandparentCollapsedAtScroll).toBeNull()
      expect(parentCollapsedAtScroll).toBeNull()
      expect(unrelatedCollapsedAtScroll).toBe('true')
      expect(document.querySelector('[data-block-id="other"]')).toHaveAttribute('data-collapsed', 'true')
    } finally {
      scrollIntoView.mockRestore()
    }
  })

  it('RN-37-05: clears previous target highlight immediately on blockParam transition (A -> B -> empty) and on hook unmount before timer expiry', () => {
    const scrollIntoView = vi.spyOn(HTMLElement.prototype, 'scrollIntoView').mockImplementation(() => {})
    try {
      function TransitionHarness({ blockParam }: { blockParam: string }) {
        const containerRef = useRef<HTMLDivElement | null>(null)
        useBlockDeepLinkHighlight(blockParam, true, containerRef)
        return (
          <div ref={containerRef} data-testid="transition-scope">
            <div data-block-id="blk-a">Block A</div>
            <div data-block-id="blk-b">Block B</div>
          </div>
        )
      }

      const { rerender, unmount } = render(React.createElement(TransitionHarness, { blockParam: 'blk-a' }))
      const blkA = document.querySelector('[data-block-id="blk-a"]')!
      const blkB = document.querySelector('[data-block-id="blk-b"]')!
      expect(blkA).toHaveAttribute('data-mega-block-highlight', 'true')

      act(() => {
        vi.advanceTimersByTime(100)
      })
      rerender(React.createElement(TransitionHarness, { blockParam: 'blk-b' }))
      expect(blkA).not.toHaveAttribute('data-mega-block-highlight')
      expect(blkB).toHaveAttribute('data-mega-block-highlight', 'true')

      act(() => {
        vi.advanceTimersByTime(100)
      })
      rerender(React.createElement(TransitionHarness, { blockParam: '' }))
      expect(blkB).not.toHaveAttribute('data-mega-block-highlight')
      unmount()

      // Separate unmount case: target element stays in host DOM after hook component unmounts
      function HookOnly({
        blockParam,
        containerRef,
      }: {
        blockParam: string
        containerRef: React.RefObject<HTMLDivElement | null>
      }) {
        useBlockDeepLinkHighlight(blockParam, true, containerRef)
        return null
      }

      function HostKeepingTarget({ mountHook }: { mountHook: boolean }) {
        const containerRef = useRef<HTMLDivElement | null>(null)
        return (
          <div ref={containerRef} data-testid="host-scope">
            <div data-block-id="stay">Stay block</div>
            {mountHook ? React.createElement(HookOnly, { blockParam: 'stay', containerRef }) : null}
          </div>
        )
      }

      const host = render(React.createElement(HostKeepingTarget, { mountHook: true }))
      const stay = document.querySelector('[data-block-id="stay"]')!
      expect(stay).toHaveAttribute('data-mega-block-highlight', 'true')

      act(() => {
        vi.advanceTimersByTime(100)
      })
      host.rerender(React.createElement(HostKeepingTarget, { mountHook: false }))
      expect(stay).not.toHaveAttribute('data-mega-block-highlight')
    } finally {
      scrollIntoView.mockRestore()
    }
  })
})
