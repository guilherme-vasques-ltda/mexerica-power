// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

import './visual-guide.css'

export type TourTargetId = 'inbox' | 'bots' | 'connectors' | 'settings'

type Rect = { top: number; left: number; width: number; height: number }

function findTargetElement(target: TourTargetId): HTMLElement | null {
  if (typeof document === 'undefined') return null
  if (target === 'bots') {
    const row = document.querySelector<HTMLElement>('[data-berga-row]')

    if (row && !row.closest('[inert]') && row.getBoundingClientRect().width > 0) return row
  }

  const nodes = document.querySelectorAll<HTMLElement>(`[data-tour-target="${target}"]`)

  for (const node of nodes) {
    if (node.closest('[inert]')) continue
    const rect = node.getBoundingClientRect()

    if (rect.width > 0 && rect.height > 0) return node
  }

  return null
}

function readRect(target: TourTargetId): Rect | null {
  const el = findTargetElement(target)

  if (!el) return null
  const r = el.getBoundingClientRect()

  if (r.width <= 0 || r.height <= 0) return null

  return { top: r.top, left: r.left, width: r.width, height: r.height }
}

function shouldHandleEscape(event: KeyboardEvent): boolean {
  if (event.key !== 'Escape' || event.defaultPrevented || event.isComposing) return false
  if (document.querySelector('[aria-modal="true"]')) return false
  const active = document.activeElement as HTMLElement | null

  if (!active || active === document.body) return true
  if (active.closest('[data-berga-visual-guide]')) return true
  const tag = active.tagName.toLowerCase()

  return tag !== 'input' && tag !== 'textarea' && !active.isContentEditable
}

/**
 * Highlights a real desktop UI control with a two-pulse theme-token ring (reduced-motion safe)
 * and a small non-overlapping callout label positioned beside the target.
 */
export function UiSpotlight({
  target,
  label,
  stepText,
  onDismiss,
}: {
  target: TourTargetId
  label: string
  stepText: string
  onDismiss: () => void
}) {
  const [rect, setRect] = useState<Rect | null>(() => readRect(target))

  useEffect(() => {
    const update = () => setRect(readRect(target))
    const frame = window.requestAnimationFrame(update)
    const onKey = (event: KeyboardEvent) => {
      if (!shouldHandleEscape(event)) return
      event.preventDefault()
      onDismiss()
    }

    const observer = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(update) : undefined
    const targetEl = findTargetElement(target)

    if (observer && targetEl) observer.observe(targetEl)
    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    window.addEventListener('keydown', onKey)

    return () => {
      window.cancelAnimationFrame(frame)
      observer?.disconnect()
      window.removeEventListener('resize', update)
      window.removeEventListener('scroll', update, true)
      window.removeEventListener('keydown', onKey)
    }
  }, [target, onDismiss])

  if (!rect || typeof document === 'undefined') return null

  const pad = 4
  const vw = window.innerWidth || 1280
  const vh = window.innerHeight || 800
  const tagLeft = Math.min(rect.left + rect.width + 12, Math.max(12, vw - 220))
  const tagTop = Math.min(Math.max(12, rect.top + rect.height / 2 - 16), Math.max(12, vh - 44))

  return createPortal(
    <div
      aria-hidden="true"
      data-ui-spotlight={target}
      className="pointer-events-none fixed inset-0 z-screen"
    >
      <div
        key={target}
        className="mexerica-tour-ring fixed rounded-xl"
        style={{
          top: rect.top - pad,
          left: rect.left - pad,
          width: rect.width + pad * 2,
          height: rect.height + pad * 2,
        }}
      />
      <div
        className="fixed flex items-center gap-2 rounded-lg border border-line-control bg-surface-raised px-2.5 py-1 text-[12px] font-medium text-primary shadow-[var(--surface-shadow)]"
        style={{ top: tagTop, left: tagLeft }}
      >
        <span>{label}</span>
        <span className="text-tertiary">{stepText}</span>
      </div>
    </div>,
    document.body,
  )
}
