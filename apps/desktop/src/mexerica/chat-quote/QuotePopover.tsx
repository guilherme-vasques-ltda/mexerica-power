// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Quote } from 'lucide-react'
import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react'
import { createPortal } from 'react-dom'

import { t } from '../../i18n'

import { computePopoverPosition, readSelectionQuote } from './selection'

import type { QuoteSelectionTarget } from './contract'
import type { ReadSelectionResult } from './selection'
import type { RefObject } from 'react'

const FALLBACK_POPOVER_SIZE = { width: 88, height: 32 }
const SELECTION_SETTLE_MS = 40

/**
 * Floating "Quote" action anchored near the active message text selection.
 * Portaled to `document.body` so scroll containers never clip it.
 */
export function QuotePopover({
  rootRef,
  active,
  onQuote,
}: {
  rootRef: RefObject<HTMLElement | null>
  active: boolean
  onQuote?: (quote: QuoteSelectionTarget) => void
}) {
  const [candidate, setCandidate] = useState<ReadSelectionResult | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const settleTimerRef = useRef<number | null>(null)
  const enabled = active && Boolean(onQuote)
  const shown = enabled ? candidate : null

  const clearSettleTimer = useCallback(() => {
    if (settleTimerRef.current !== null) {
      window.clearTimeout(settleTimerRef.current)
      settleTimerRef.current = null
    }
  }, [])

  const syncSelection = useCallback(() => {
    if (!enabled) {
      setCandidate(null)

      return
    }
    const next = readSelectionQuote(rootRef.current, window.getSelection())

    setCandidate(next)
  }, [enabled, rootRef])

  useEffect(() => {
    if (!enabled) {
      clearSettleTimer()

      return
    }

    const scheduleSync = () => {
      clearSettleTimer()
      settleTimerRef.current = window.setTimeout(() => {
        settleTimerRef.current = null
        syncSelection()
      }, SELECTION_SETTLE_MS)
    }

    const onMouseUp = () => {
      clearSettleTimer()
      requestAnimationFrame(syncSelection)
    }

    const onKeyUp = (event: KeyboardEvent) => {
      if (event.key === 'Escape') return
      scheduleSync()
    }

    const onPointerDown = (event: PointerEvent) => {
      const target = event.target

      if (target instanceof Node && popoverRef.current?.contains(target)) return
      clearSettleTimer()
      setCandidate(null)
    }

    const onScrollOrResize = (event: Event) => {
      const target = event.target

      if (target instanceof Node && popoverRef.current?.contains(target)) return
      clearSettleTimer()
      setCandidate(null)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key !== 'Escape') return
      clearSettleTimer()
      setCandidate(null)
    }

    document.addEventListener('selectionchange', scheduleSync)
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('pointerdown', onPointerDown, true)
    document.addEventListener('keydown', onKeyDown)
    window.addEventListener('scroll', onScrollOrResize, true)
    window.addEventListener('resize', onScrollOrResize)

    return () => {
      clearSettleTimer()
      document.removeEventListener('selectionchange', scheduleSync)
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('pointerdown', onPointerDown, true)
      document.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('scroll', onScrollOrResize, true)
      window.removeEventListener('resize', onScrollOrResize)
    }
  }, [clearSettleTimer, enabled, syncSelection])

  useLayoutEffect(() => {
    const el = popoverRef.current

    if (!shown || !el) return
    const rect = el.getBoundingClientRect()
    const size =
      rect.width > 0 && rect.height > 0
        ? { width: rect.width, height: rect.height }
        : FALLBACK_POPOVER_SIZE
    const nextPos = computePopoverPosition(shown.rect, size, {
      width: window.innerWidth,
      height: window.innerHeight,
    })

    el.style.top = `${String(nextPos.top)}px`
    el.style.left = `${String(nextPos.left)}px`
    el.dataset.placement = nextPos.placement
  }, [shown])

  if (!shown || typeof document === 'undefined') return null

  const fallbackPosition = computePopoverPosition(shown.rect, FALLBACK_POPOVER_SIZE, {
    width: window.innerWidth,
    height: window.innerHeight,
  })

  return createPortal(
    <div
      ref={popoverRef}
      role="toolbar"
      aria-label={t('Quote')}
      data-quote-ignore=""
      data-placement={fallbackPosition.placement}
      style={{
        top: `${String(fallbackPosition.top)}px`,
        left: `${String(fallbackPosition.left)}px`,
      }}
      className="surface-raised fixed z-50 flex items-center rounded-lg border border-line-control bg-composer p-0.5 shadow-md transition-opacity duration-100 motion-reduce:transition-none"
    >
      <button
        type="button"
        aria-label={t('Quote')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={() => {
          onQuote?.({
            messageId: shown.messageId,
            authorName: shown.authorName,
            text: shown.text,
          })
          window.getSelection()?.removeAllRanges()
          setCandidate(null)
        }}
        className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-main transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus motion-reduce:transition-none"
      >
        <Quote className="h-3.5 w-3.5 shrink-0 text-secondary" strokeWidth={2} aria-hidden />
        <span>{t('Quote')}</span>
      </button>
    </div>,
    document.body,
  )
}
