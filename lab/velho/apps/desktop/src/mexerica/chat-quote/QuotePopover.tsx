// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { CircleHelp, Image, Quote } from 'lucide-react'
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
  onAskExcerpt,
  onSave,
  onImage,
  onSelectProject,
}: {
  rootRef: RefObject<HTMLElement | null>
  active: boolean
  onImage?: (selection: { messageId: string; text: string }) => void
  onSave?: (selection: { messageId: string; text: string }) => void
  onQuote?: (quote: QuoteSelectionTarget) => void
  onAskExcerpt?: (quote: QuoteSelectionTarget) => void
  onSelectProject?: (quote: QuoteSelectionTarget) => void
}) {
  const [candidate, setCandidate] = useState<ReadSelectionResult | null>(null)
  const popoverRef = useRef<HTMLDivElement | null>(null)
  const buttonRef = useRef<HTMLButtonElement | null>(null)
  const settleTimerRef = useRef<number | null>(null)
  const enabled = active && Boolean(onQuote || onAskExcerpt || onSave || onImage || onSelectProject)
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
      if (event.key === 'Escape' || event.key === 'Tab') return
      if (event.target instanceof Node && popoverRef.current?.contains(event.target)) return
      scheduleSync()
    }

    const dismissIfOutside = (target: EventTarget | null) => {
      if (target instanceof Node && popoverRef.current?.contains(target)) return
      clearSettleTimer()
      setCandidate(null)
    }

    const onFocusIn = (event: FocusEvent) => {
      const target = event.target

      if (
        target instanceof Node &&
        (popoverRef.current?.contains(target) || rootRef.current?.contains(target))
      ) {
        return
      }
      clearSettleTimer()
      setCandidate(null)
    }

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        clearSettleTimer()
        setCandidate(null)

        return
      }
      if (event.key !== 'Tab' || event.shiftKey || event.altKey || event.ctrlKey || event.metaKey) {
        return
      }
      const btn = buttonRef.current

      if (!btn || !popoverRef.current) return
      const activeEl = document.activeElement

      if (activeEl instanceof Node && popoverRef.current.contains(activeEl)) {
        if (activeEl instanceof Element && activeEl.nextElementSibling) return
        clearSettleTimer()
        setCandidate(null)

        return
      }
      const root = rootRef.current
      const insideSelectionScope =
        !activeEl ||
        activeEl === document.body ||
        (root ? root.contains(activeEl) || activeEl.contains(root) : false)

      if (!insideSelectionScope) return
      event.preventDefault()
      btn.focus()
    }

    const onDismiss = (event: Event) => dismissIfOutside(event.target)

    document.addEventListener('selectionchange', scheduleSync)
    document.addEventListener('mouseup', onMouseUp)
    document.addEventListener('keyup', onKeyUp)
    document.addEventListener('pointerdown', onDismiss, true)
    document.addEventListener('keydown', onKeyDown)
    document.addEventListener('focusin', onFocusIn)
    window.addEventListener('scroll', onDismiss, true)
    window.addEventListener('resize', onDismiss)

    return () => {
      clearSettleTimer()
      document.removeEventListener('selectionchange', scheduleSync)
      document.removeEventListener('mouseup', onMouseUp)
      document.removeEventListener('keyup', onKeyUp)
      document.removeEventListener('pointerdown', onDismiss, true)
      document.removeEventListener('keydown', onKeyDown)
      document.removeEventListener('focusin', onFocusIn)
      window.removeEventListener('scroll', onDismiss, true)
      window.removeEventListener('resize', onDismiss)
    }
  }, [clearSettleTimer, enabled, rootRef, syncSelection])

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
  const imageAction = shown.conclusion ? onImage : undefined

  if (!onQuote && !onAskExcerpt && !onSave && !onSelectProject && !imageAction) return null

  const fallbackPosition = computePopoverPosition(shown.rect, FALLBACK_POPOVER_SIZE, {
    width: window.innerWidth,
    height: window.innerHeight,
  })

  const choose = (action?: (quote: QuoteSelectionTarget) => void) => {
    action?.({ messageId: shown.messageId, authorName: shown.authorName, text: shown.text })
    window.getSelection()?.removeAllRanges()
    setCandidate(null)
  }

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
      className="surface-raised fixed z-50 flex max-w-[calc(100vw-1.5rem)] flex-wrap items-center rounded-lg border border-line-control bg-composer p-0.5 shadow-md transition-opacity duration-100 motion-reduce:transition-none"
    >
      {onQuote && (
        <button
          ref={buttonRef}
          type="button"
          aria-label={t('Quote')}
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(onQuote)}
          className="flex h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-main transition-colors hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus motion-reduce:transition-none"
        >
          <Quote className="h-3.5 w-3.5 shrink-0 text-secondary" strokeWidth={2} aria-hidden />
          <span>{t('Quote')}</span>
        </button>
      )}
      {onAskExcerpt && (
        <button
          ref={!onQuote ? buttonRef : undefined}
          type="button"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(onAskExcerpt)}
          className="flex min-h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-main hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <CircleHelp className="size-3.5 shrink-0 text-secondary" aria-hidden />
          {t('Ask about this excerpt')}
        </button>
      )}
      {imageAction && (
        <button
          ref={onQuote || onAskExcerpt ? undefined : buttonRef}
          type="button"
          className="flex min-h-7 items-center gap-1.5 rounded-md px-2.5 text-xs font-medium text-main hover:bg-state-hover focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() =>
            choose(() => imageAction({ messageId: shown.messageId, text: shown.fullText }))
          }
        >
          <Image className="size-3.5 shrink-0 text-secondary" aria-hidden />
          {t('Prepare image')}
        </button>
      )}
      {onSave && (
        <button
          type="button"
          ref={onQuote || onAskExcerpt || imageAction ? undefined : buttonRef}
          className="h-7 rounded-md px-2.5 text-xs font-medium hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(() => onSave({ messageId: shown.messageId, text: shown.fullText }))}
        >
          {t('Wiki')}
        </button>
      )}
      {onSelectProject && (
        <button
          type="button"
          ref={onQuote || onAskExcerpt || imageAction || onSave ? undefined : buttonRef}
          className="h-7 rounded-md px-2.5 text-xs font-medium hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
          onMouseDown={(event) => event.preventDefault()}
          onClick={() => choose(onSelectProject)}
        >
          {t('Create project')}
        </button>
      )}
    </div>,
    document.body,
  )
}
