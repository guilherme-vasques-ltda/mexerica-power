import { useEffect, useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { t } from '../../i18n'

import { boxBetween, boxFromKey, isArea, toRegion } from './region'

import type { ShowOnScreenPageApi } from '../../../shared/mexerica/show-on-screen'
import type { Box, Point } from './region'

const screenSize = () => ({ width: window.innerWidth, height: window.innerHeight })

/** The frozen screen, dimmed: a drag, or the arrow keys and Enter, frames an area; Esc cancels. */
export function RegionSelect({ page }: { page: ShowOnScreenPageApi }) {
  const [image, setImage] = useState<string | null>(null)
  const [box, setBox] = useState<Box | null>(null)
  const origin = useRef<Point | null>(null)

  useEffect(() => {
    let url: string | null = null
    let gone = false

    void page.frame().then((bytes) => {
      if (!bytes) return page.pick(null)
      if (gone) return
      url = URL.createObjectURL(new Blob([bytes as BlobPart], { type: 'image/jpeg' }))
      setImage(url)
    })

    return () => {
      gone = true
      if (url) URL.revokeObjectURL(url)
    }
  }, [page])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.key === 'Escape') void page.pick(null)
      else if (event.key.startsWith('Arrow')) {
        event.preventDefault()
        setBox((current) => boxFromKey(current, event.key, event.shiftKey, screenSize()))
      } else if (event.key === 'Enter' && isArea(box)) {
        event.preventDefault()
        void page.pick(toRegion(box, screenSize()))
      }
    }

    window.addEventListener('keydown', onKey)

    return () => window.removeEventListener('keydown', onKey)
  }, [box, page])

  return (
    <div
      role="application"
      aria-label={t('Drag to frame what you want to show')}
      aria-describedby="show-on-screen-keys"
      className="fixed inset-0 cursor-crosshair select-none overflow-hidden"
      onPointerDown={(event) => {
        if (event.button !== 0) return void page.pick(null)
        event.currentTarget.setPointerCapture(event.pointerId)
        origin.current = { x: event.clientX, y: event.clientY }
        setBox(null)
      }}
      onPointerMove={(event) => {
        if (origin.current)
          setBox(boxBetween(origin.current, { x: event.clientX, y: event.clientY }, screenSize()))
      }}
      onPointerUp={(event) => {
        if (!origin.current) return
        const drawn = boxBetween(
          origin.current,
          { x: event.clientX, y: event.clientY },
          screenSize(),
        )

        origin.current = null
        if (isArea(drawn)) void page.pick(toRegion(drawn, screenSize()))
        else setBox(null)
      }}
    >
      {image && (
        <img
          src={image}
          alt=""
          draggable={false}
          className="absolute inset-0 h-full w-full"
          onLoad={() => void page.painted()}
        />
      )}
      {isArea(box) ? (
        <div
          className="absolute shadow-[0_0_0_200vmax_var(--modal-scrim)] outline outline-2 outline-line-focus"
          style={{ left: box.x, top: box.y, width: box.width, height: box.height }}
        />
      ) : (
        <div className="absolute inset-0 bg-[var(--modal-scrim)]" />
      )}
      <div
        className="absolute left-1/2 top-6 flex max-w-[90vw] -translate-x-1/2 cursor-default items-center gap-3 rounded-xl border border-line-control bg-surface-raised py-2 pl-4 pr-2 shadow-[var(--surface-shadow)]"
        onPointerDown={(event) => event.stopPropagation()}
      >
        <div>
          <p className="text-[13px] font-medium text-main">
            {t('Drag to frame what you want to show')}
          </p>
          <p id="show-on-screen-keys" className="text-[12px] text-secondary">
            {t('Or use the arrow keys, Shift to resize and Enter to confirm.')}
          </p>
        </div>
        <Button size="sm" variant="secondary" onClick={() => void page.pick(null)}>
          {t('Cancel')}
        </Button>
      </div>
    </div>
  )
}
