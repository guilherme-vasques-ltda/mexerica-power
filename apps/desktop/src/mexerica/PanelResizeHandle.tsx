import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

/** The left edge of a side panel: dragging it calls `onWidth`, which must be a stable function. */
export function PanelResizeHandle({
  label,
  width,
  onWidth,
}: {
  label: string
  width: number
  onWidth: (width: number) => void
}) {
  const [dragging, setDragging] = useState(false)
  const start = useRef<{ x: number; width: number } | null>(null)

  useEffect(() => {
    if (!dragging) return
    const move = (event: PointerEvent) => {
      if (start.current) onWidth(start.current.width + start.current.x - event.clientX)
    }
    const stop = () => setDragging(false)

    window.addEventListener('pointermove', move)
    window.addEventListener('pointerup', stop)

    return () => {
      window.removeEventListener('pointermove', move)
      window.removeEventListener('pointerup', stop)
    }
  }, [dragging, onWidth])

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onPointerDown={(event) => {
        event.preventDefault()
        start.current = { x: event.clientX, width }
        setDragging(true)
      }}
      className="group absolute inset-y-0 -left-1.5 z-10 flex w-3 cursor-col-resize items-center justify-center"
    >
      <div
        aria-hidden
        className={clsx(
          'h-9 w-1 rounded-full transition-colors motion-reduce:transition-none',
          dragging ? 'bg-line-brand' : 'bg-transparent group-hover:bg-line-brand/60',
        )}
      />
    </div>
  )
}
