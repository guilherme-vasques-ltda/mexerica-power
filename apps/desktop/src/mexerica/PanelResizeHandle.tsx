// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { fromInlineStart, appIsRtl } from './shell/inline-direction'

/** The leading edge of a side panel: dragging it calls `onWidth`, which must be a stable function. */
export function PanelResizeHandle({
  label,
  width,
  onWidth,
  min = 320,
  max = 960,
}: {
  min?: number
  max?: number
  label: string
  width: number
  onWidth: (width: number) => void
}) {
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; width: number } | null>(null)

  useEffect(() => {
    if (!dragging) return
    const move = (event: PointerEvent) => {
      if (start.current)
        onWidth(start.current.width + start.current.x - fromInlineStart(event.clientX))
    }
    const stop = () => setDragging(false)

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)
    window.addEventListener('pointercancel', stop)

    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
      window.removeEventListener('pointercancel', stop)
    }
  }, [dragging, onWidth])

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
        const grow = (event.key === 'ArrowRight') === appIsRtl

        onWidth(width + (grow ? 16 : -16))
      }}
      onPointerDown={(event) => {
        event.preventDefault()
        start.current = { x: fromInlineStart(event.clientX), width }
        setDragging(true)
      }}
      className="group absolute inset-y-0 -start-1.5 z-10 flex w-3 cursor-col-resize items-center justify-center"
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
