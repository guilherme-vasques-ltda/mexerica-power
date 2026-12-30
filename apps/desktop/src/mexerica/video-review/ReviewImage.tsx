import { useEffect, useRef, useState } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'

import type { Crop } from './frames'
import type { PointerEvent } from 'react'

export const fullFrame: Crop = { left: 0, top: 0, width: 1, height: 1 }

export function useFrameUrl(image: Blob | undefined) {
  const [url, setUrl] = useState('')

  useEffect(() => {
    if (!image) return
    const url = URL.createObjectURL(image)

    setUrl(url)

    return () => URL.revokeObjectURL(url)
  }, [image])

  return image ? url : undefined
}

type Point = { x: number; y: number }
const clamp = (n: number, min = 0, max = 1) => Math.min(max, Math.max(min, n))

function point(event: PointerEvent<HTMLDivElement>): Point {
  const rect = event.currentTarget.getBoundingClientRect()

  return {
    x: clamp((event.clientX - rect.left) / rect.width),
    y: clamp((event.clientY - rect.top) / rect.height),
  }
}

export function ReviewImage({
  image,
  crop,
  change,
  disabled,
}: {
  image: Blob
  crop?: Crop
  change: (crop: Crop) => void
  disabled: boolean
}) {
  const url = useFrameUrl(image)
  const drag = useRef<Point | null>(null)
  const dragTo = (event: PointerEvent<HTMLDivElement>) => {
    const from = drag.current

    if (!from) return
    const to = point(event)
    const width = Math.abs(to.x - from.x)
    const height = Math.abs(to.y - from.y)

    if (width < 0.01 || height < 0.01) return
    change({ left: Math.min(from.x, to.x), top: Math.min(from.y, to.y), width, height })
  }
  const imageElement = (
    <img
      src={url || undefined}
      alt={t('Screenshot')}
      draggable={false}
      className="block max-h-36 max-w-full rounded-md object-contain"
    />
  )

  if (!crop) return imageElement
  const fields = [
    ['left', t('Left'), 0, 1 - crop.width],
    ['top', t('Top'), 0, 1 - crop.height],
    ['width', t('Width'), 0.01, 1 - crop.left],
    ['height', t('Height'), 0.01, 1 - crop.top],
  ] as const

  return (
    <>
      <div
        className="relative w-fit max-w-full cursor-crosshair touch-none select-none"
        onPointerDown={(event) => {
          if (event.button !== 0 || disabled) return
          drag.current = point(event)
          event.currentTarget.setPointerCapture(event.pointerId)
        }}
        onPointerMove={dragTo}
        onPointerUp={(event) => {
          dragTo(event)
          drag.current = null
        }}
        onPointerCancel={() => {
          drag.current = null
        }}
      >
        {imageElement}
        <div
          aria-hidden
          className="pointer-events-none absolute border-2 border-line-brand"
          style={{
            left: `${crop.left * 100}%`,
            top: `${crop.top * 100}%`,
            width: `${crop.width * 100}%`,
            height: `${crop.height * 100}%`,
          }}
        />
      </div>
      <div className="grid grid-cols-2 gap-2 text-xs text-secondary sm:grid-cols-4">
        {fields.map(([key, label, min, max]) => (
          <label key={key}>
            {label} (%)
            <input
              type="number"
              min={Math.round(min * 100)}
              max={Math.round(max * 100)}
              value={Math.round(crop[key] * 100)}
              onChange={(event) =>
                change({ ...crop, [key]: clamp(Number(event.target.value) / 100, min, max) })
              }
              disabled={disabled}
              className={`${fieldClass} h-7`}
            />
          </label>
        ))}
      </div>
    </>
  )
}
