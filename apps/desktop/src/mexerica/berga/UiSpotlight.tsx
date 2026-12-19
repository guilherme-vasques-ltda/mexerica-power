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

    if (row && row.getBoundingClientRect().width > 0) return row
  }

  const nodes = document.querySelectorAll<HTMLElement>(`[data-tour-target="${target}"]`)

  for (const node of nodes) {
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

/**
 * Highlights a real desktop UI control with a two-pulse ring (reduced-motion safe) and a small
 * non-overlapping callout label positioned beside the target.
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
      if (event.key === 'Escape') onDismiss()
    }

    window.addEventListener('resize', update)
    window.addEventListener('scroll', update, true)
    window.addEventListener('keydown', onKey)

    return () => {
      window.cancelAnimationFrame(frame)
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
      className="pointer-events-none fixed inset-0 z-[70]"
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
        className="fixed flex items-center gap-2 rounded-lg border border-line-control bg-surface-raised px-2.5 py-1 text-[12px] font-medium text-primary shadow-md"
        style={{ top: tagTop, left: tagLeft }}
      >
        <span>{label}</span>
        <span className="text-tertiary">{stepText}</span>
      </div>
    </div>,
    document.body,
  )
}
