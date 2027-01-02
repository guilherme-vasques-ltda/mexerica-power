// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { createContext, useCallback, useContext, useEffect, useRef } from 'react'

export const HIGHLIGHT_CLASS = 'quote-jump-highlight'
export const HIGHLIGHT_DURATION_MS = 1600
const MAX_FOLD_ATTEMPTS = 3

const highlightTimers = new WeakMap<HTMLElement, number>()

export type JumpToMessageOptions = {
  scrollRoot?: HTMLElement | null
  trigger?: HTMLElement | null
  onBeforeJump?: () => void
  onMissing?: (messageId: string) => void
  attempt?: number
}

export const QuoteJumpContext = createContext<((messageId: string) => void) | null>(null)

function isReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  )
}

function findScrollRoot(trigger: HTMLElement | null | undefined): HTMLElement | null {
  if (!trigger) return null
  const marked = trigger.closest<HTMLElement>('[data-quote-scroll-root]')

  if (marked) return marked
  for (let node = trigger.parentElement; node; node = node.parentElement) {
    const { overflowY } = getComputedStyle(node)

    if (overflowY === 'auto' || overflowY === 'scroll') return node
  }

  return null
}

function escapeId(id: string): string {
  if (typeof CSS !== 'undefined' && typeof CSS.escape === 'function') return CSS.escape(id)

  return id.replace(/["\\]/g, '\\$&')
}

function findTarget(id: string, scrollRoot: HTMLElement | null): HTMLElement | null {
  const selector = `[data-post-id="${escapeId(id)}"], [data-message-id="${escapeId(id)}"]`

  if (scrollRoot) return scrollRoot.querySelector<HTMLElement>(selector)

  for (const candidate of document.querySelectorAll<HTMLElement>(selector)) {
    if (!candidate.closest('[hidden], [inert]')) return candidate
  }

  return null
}

function computeCenteredScrollTop(target: HTMLElement, scrollRoot: HTMLElement): number {
  const targetRect = target.getBoundingClientRect()
  const rootRect = scrollRoot.getBoundingClientRect()
  const offset = targetRect.top - rootRect.top
  const centered =
    scrollRoot.scrollTop + offset - (scrollRoot.clientHeight - target.offsetHeight) / 2

  return Math.max(0, centered)
}

function scrollElementIntoRoot(
  target: HTMLElement,
  scrollRoot: HTMLElement | null,
  reducedMotion: boolean,
) {
  if (!scrollRoot) {
    if (typeof target.scrollIntoView === 'function') {
      target.scrollIntoView({ block: 'center', behavior: reducedMotion ? 'auto' : 'smooth' })
    }

    return
  }

  const scrollToPos = (behavior: ScrollBehavior) => {
    const top = computeCenteredScrollTop(target, scrollRoot)

    if (typeof scrollRoot.scrollTo === 'function') {
      scrollRoot.scrollTo({ top, behavior })
    } else {
      scrollRoot.scrollTop = top
    }
  }

  scrollToPos(reducedMotion ? 'auto' : 'smooth')

  let settled = false
  const realign = () => {
    if (settled || !target.isConnected || !scrollRoot.isConnected) return
    settled = true
    scrollRoot.removeEventListener('scrollend', realign)
    window.clearTimeout(fallbackTimer)
    const desired = computeCenteredScrollTop(target, scrollRoot)

    if (Math.abs(scrollRoot.scrollTop - desired) > 24) scrollToPos('auto')
  }

  scrollRoot.addEventListener('scrollend', realign, { once: true })
  const fallbackTimer = window.setTimeout(realign, reducedMotion ? 32 : 240)
}

/** Applies a temporary highlight class to `target`, replacing any prior active highlight timer. */
export function highlightQuotedMessage(target: HTMLElement) {
  const existing = highlightTimers.get(target)

  if (existing !== undefined) window.clearTimeout(existing)
  target.classList.remove(HIGHLIGHT_CLASS)
  // Force style flush when re-clicking the same quoted message.
  target.getBoundingClientRect()
  target.classList.add(HIGHLIGHT_CLASS)

  const timer = window.setTimeout(() => {
    highlightTimers.delete(target)
    target.classList.remove(HIGHLIGHT_CLASS)
  }, HIGHLIGHT_DURATION_MS)

  highlightTimers.set(target, timer)
}

/**
 * Scrolls the active transcript container to `messageId` (expanding folded work
 * when needed) and highlights the original message.
 */
export function jumpToMessage(
  messageId: string,
  options?: JumpToMessageOptions | HTMLElement | null,
): boolean {
  if (!messageId) return false
  const opts: JumpToMessageOptions =
    options && 'nodeType' in options ? { trigger: options } : (options ?? {})
  const scrollRoot = opts.scrollRoot ?? findScrollRoot(opts.trigger)

  if (scrollRoot && !scrollRoot.isConnected) return false

  const target = findTarget(messageId, scrollRoot)

  if (!target) {
    opts.onMissing?.(messageId)

    return false
  }

  const attempt = opts.attempt ?? 0
  const toggle = target
    .closest('[data-chat-fold]')
    ?.querySelector<HTMLButtonElement>('[data-chat-fold-toggle]')

  if (
    target.hasAttribute('data-chat-fold-anchor') ||
    toggle?.getAttribute('aria-expanded') === 'false'
  ) {
    if (toggle && attempt < MAX_FOLD_ATTEMPTS) {
      toggle.click()
      requestAnimationFrame(() =>
        jumpToMessage(messageId, { ...opts, scrollRoot, attempt: attempt + 1 }),
      )
    }

    return false
  }

  opts.onBeforeJump?.()
  // Without its scroller nothing takes the view back when a chat pulls it to its end midway.
  scrollElementIntoRoot(target, scrollRoot ?? findScrollRoot(target), isReducedMotion())
  highlightQuotedMessage(target)

  return true
}

/** Hook returning the scoped quote-jump handler for `ReplyQuote`. */
export function useQuoteJump(): (messageId: string, trigger?: HTMLElement | null) => void {
  const ctxJump = useContext(QuoteJumpContext)

  return useCallback(
    (messageId: string, trigger?: HTMLElement | null) => {
      if (ctxJump) {
        ctxJump(messageId)

        return
      }
      jumpToMessage(messageId, trigger ?? null)
    },
    [ctxJump],
  )
}

/** Provides a scoped jump handler that triggers pagination when the target is not yet mounted. */
export function useScopedQuoteJump({
  scrollRootRef,
  onBeforeJump,
  hasEarlier = false,
  loadingEarlier = false,
  onLoadEarlier,
  revision,
}: {
  scrollRootRef: { current: HTMLElement | null }
  onBeforeJump?: () => void
  hasEarlier?: boolean
  loadingEarlier?: boolean
  onLoadEarlier?: () => void
  revision?: string | number
}): (messageId: string) => void {
  const pendingRef = useRef<{
    messageId: string
    startRevision: string | number | undefined
  } | null>(null)

  useEffect(() => {
    const pending = pendingRef.current

    if (!pending || loadingEarlier || revision === pending.startRevision) return
    pendingRef.current = null
    const frame = requestAnimationFrame(() => {
      jumpToMessage(pending.messageId, {
        scrollRoot: scrollRootRef.current,
        onBeforeJump,
      })
    })

    return () => cancelAnimationFrame(frame)
  }, [revision, loadingEarlier, scrollRootRef, onBeforeJump])

  return useCallback(
    (messageId: string) => {
      jumpToMessage(messageId, {
        scrollRoot: scrollRootRef.current,
        onBeforeJump,
        onMissing: () => {
          if (!hasEarlier || !onLoadEarlier) return
          if (pendingRef.current?.messageId === messageId) return
          pendingRef.current = { messageId, startRevision: revision }
          onLoadEarlier()
        },
      })
    },
    [scrollRootRef, onBeforeJump, hasEarlier, onLoadEarlier, revision],
  )
}
