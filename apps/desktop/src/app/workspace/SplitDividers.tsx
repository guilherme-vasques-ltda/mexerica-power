// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { clsx } from 'clsx'
import { useRef, useState } from 'react'

import { t } from '../../i18n'

import { equalizeSplit, resizeSplit, splitDividers } from './splitLayout'

import type { SplitDivider, SplitLayout } from './splitLayout'
import type { KeyboardEvent, PointerEvent } from 'react'

type DragState = {
  pointerId: number
  divider: SplitDivider
  startCoord: number
  axisPx: number
  baseLayout: SplitLayout
}

const KEYBOARD_STEP = 0.05

function dividerKey(divider: SplitDivider): string {
  return `${divider.path.join('.')}:${String(divider.index)}`
}

export function SplitDividers({
  layout,
  onLayoutChange,
}: {
  layout: SplitLayout
  onLayoutChange: (next: SplitLayout) => void
}) {
  const dragRef = useRef<DragState | null>(null)
  const [draggingKey, setDraggingKey] = useState<string | null>(null)
  const dividers = splitDividers(layout)

  if (dividers.length === 0) return null

  const startDrag = (divider: SplitDivider, key: string, event: PointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return
    const desk = event.currentTarget.closest<HTMLElement>('.workspace-desk')
    const box = desk?.getBoundingClientRect()
    const deskAxis = divider.direction === 'row' ? box?.width : box?.height

    if (!deskAxis || deskAxis <= 0 || divider.branchSpan <= 0) return
    event.preventDefault()
    event.stopPropagation()
    try {
      event.currentTarget.setPointerCapture(event.pointerId)
    } catch {
      // Synthetic pointer events in tests may not register an active pointer id.
    }
    dragRef.current = {
      pointerId: event.pointerId,
      divider,
      startCoord: divider.direction === 'row' ? event.clientX : event.clientY,
      axisPx: deskAxis * (divider.branchSpan / 100),
      baseLayout: layout,
    }
    setDraggingKey(key)
  }

  const moveDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current

    if (drag?.pointerId !== event.pointerId) return
    const coord = drag.divider.direction === 'row' ? event.clientX : event.clientY
    const delta = (coord - drag.startCoord) / drag.axisPx

    onLayoutChange(resizeSplit(drag.baseLayout, drag.divider.path, drag.divider.index, delta))
  }

  const endDrag = (event: PointerEvent<HTMLDivElement>) => {
    const drag = dragRef.current

    if (drag?.pointerId !== event.pointerId) return
    dragRef.current = null
    setDraggingKey(null)
    try {
      event.currentTarget.releasePointerCapture(event.pointerId)
    } catch {
      // Ignore release errors when pointer capture was synthetic or already lost.
    }
  }

  const handleKeyDown = (divider: SplitDivider, event: KeyboardEvent<HTMLDivElement>) => {
    const isRow = divider.direction === 'row'

    if ((isRow && event.key === 'ArrowLeft') || (!isRow && event.key === 'ArrowUp')) {
      event.preventDefault()
      onLayoutChange(resizeSplit(layout, divider.path, divider.index, -KEYBOARD_STEP))
    } else if ((isRow && event.key === 'ArrowRight') || (!isRow && event.key === 'ArrowDown')) {
      event.preventDefault()
      onLayoutChange(resizeSplit(layout, divider.path, divider.index, KEYBOARD_STEP))
    } else if (event.key === 'Home' || event.key === 'Enter' || event.key === '0') {
      event.preventDefault()
      onLayoutChange(equalizeSplit(layout, divider.path))
    }
  }

  const label = t('Drag to resize, double-click to fit')

  return (
    <>
      {dividers.map((divider) => {
        const key = dividerKey(divider)
        const isRow = divider.direction === 'row'
        const active = draggingKey === key

        return (
          <div
            key={key}
            role="separator"
            tabIndex={0}
            aria-orientation={isRow ? 'vertical' : 'horizontal'}
            aria-label={label}
            title={label}
            data-split-divider={key}
            data-dragging={active ? 'true' : undefined}
            style={
              isRow
                ? {
                    left: `${String(divider.left)}%`,
                    top: `${String(divider.top)}%`,
                    height: `${String(divider.height)}%`,
                  }
                : {
                    left: `${String(divider.left)}%`,
                    top: `${String(divider.top)}%`,
                    width: `${String(divider.width)}%`,
                  }
            }
            className={clsx(
              'group absolute z-20 flex touch-none select-none items-center justify-center outline-none focus-visible:ring-1 focus-visible:ring-line-brand/60',
              isRow
                ? 'w-3 -translate-x-1/2 cursor-col-resize'
                : 'h-3 -translate-y-1/2 cursor-row-resize',
            )}
            onPointerDown={(event) => startDrag(divider, key, event)}
            onPointerMove={moveDrag}
            onPointerUp={endDrag}
            onPointerCancel={endDrag}
            onLostPointerCapture={endDrag}
            onDoubleClick={(event) => {
              event.preventDefault()
              event.stopPropagation()
              onLayoutChange(equalizeSplit(layout, divider.path))
            }}
            onKeyDown={(event) => handleKeyDown(divider, event)}
          >
            <div
              aria-hidden
              className={clsx(
                'rounded-full transition-colors duration-150 motion-reduce:transition-none',
                isRow ? 'h-9 w-1' : 'h-1 w-9',
                active ? 'bg-line-brand' : 'bg-line-control/45 group-hover:bg-line-brand/60',
              )}
            />
          </div>
        )
      })}
    </>
  )
}
