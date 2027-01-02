// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { fromInlineStart, appIsRtl } from './shell/inline-direction'

/** The leading edge of a side panel: dragging it calls `onWidth`, which must be a stable function. */
export function PanelResizeHandle({
  label,
  width,
  onWidth,
  fold,
  min = 320,
  max = 960,
}: {
  min?: number
  max?: number
  label: string
  width: number
  onWidth: (width: number) => void
  fold?: { at: number; onPreview: (width: number | null) => void; onFold: () => void }
}) {
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ pointerId: number; x: number; width: number } | null>(null)
  const { at, onPreview, onFold } = fold ?? {}

  useEffect(() => {
    if (!dragging) return
    const widthAt = (event: PointerEvent) => {
      const gesture = start.current

      if (gesture?.pointerId === event.pointerId)
        return gesture.width + gesture.x - fromInlineStart(event.clientX)
    }
    const move = (event: PointerEvent) => {
      const next = widthAt(event)

      if (next === undefined) return
      if (onPreview) onPreview(next)
      else onWidth(next)
    }
    const stop = () => {
      start.current = null
      onPreview?.(null)
      setDragging(false)
    }
    const release = (event: PointerEvent) => {
      const next = widthAt(event)

      if (next === undefined) return
      stop()
      if (at === undefined) return
      if (next <= at) onFold?.()
      else onWidth(next)
    }
    const cancel = (event: PointerEvent) => {
      if (event.pointerId === start.current?.pointerId) stop()
    }
    const escape = (event: KeyboardEvent) => {
      if (event.key !== 'Escape' || !start.current) return
      event.preventDefault()
      stop()
    }

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', release)
    window.addEventListener('pointercancel', cancel)
    if (onPreview) {
      window.addEventListener('keydown', escape, true)
      window.addEventListener('blur', stop)
    }

    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', release)
      window.removeEventListener('pointercancel', cancel)
      window.removeEventListener('keydown', escape, true)
      window.removeEventListener('blur', stop)
      if (start.current) onPreview?.(null)
      start.current = null
    }
  }, [at, dragging, onFold, onPreview, onWidth])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      tabIndex={0}
      aria-valuemin={min}
      aria-valuemax={max}
      aria-valuenow={width}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowLeft' && event.key !== 'ArrowRight') return
        event.preventDefault()
        event.stopPropagation()
        if (fold && start.current) return
        const grow = (event.key === 'ArrowRight') === appIsRtl

        onWidth(width + (grow ? 16 : -16))
      }}
      onPointerDown={(event) => {
        if (event.button !== 0 || start.current) return
        event.preventDefault()
        start.current = { pointerId: event.pointerId, x: fromInlineStart(event.clientX), width }
        setDragging(true)
      }}
      className={clsx(
        'group absolute inset-y-0 -start-1.5 z-10 flex w-3 cursor-col-resize items-center justify-center',
        fold && 'touch-none',
      )}
    >
      <div
        aria-hidden
        className={clsx(
          'h-9 w-1 rounded-full transition-colors motion-reduce:transition-none',
          dragging
            ? 'bg-line-brand'
            : 'bg-transparent group-hover:bg-line-brand/60 group-focus-visible:bg-line-brand',
        )}
      />
    </div>
  )
}
