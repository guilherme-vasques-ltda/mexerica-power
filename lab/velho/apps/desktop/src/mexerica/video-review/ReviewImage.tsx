import { useEffect, useId, useRef, useState } from 'react'

import { fieldClass } from '../../components/ui/input-group'
import { t } from '../../i18n'
import { PrivateMedia } from '../broadcast-mode/PrivateMedia'

import type { Crop } from './frames'
import type { PointerEvent } from 'react'

export function FramePreview({ image, className }: { image: Blob; className: string }) {
  const ref = useRef<HTMLImageElement>(null)
  const itemKey = useId()

  useEffect(() => {
    const element = ref.current

    if (!element) return
    const url = URL.createObjectURL(image)

    element.src = url

    return () => URL.revokeObjectURL(url)
  }, [image])

  return (
    <PrivateMedia itemKey={itemKey} className="block w-fit max-w-full shrink-0">
      <img ref={ref} alt={t('Screenshot')} draggable={false} className={className} />
    </PrivateMedia>
  )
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

/** A percentage applied while it is valid; what is not yet a valid number waits until the field is left. */
function CropField({
  label,
  value,
  min,
  max,
  change,
  disabled,
}: {
  label: string
  value: number
  min: number
  max: number
  change: (value: number) => void
  disabled: boolean
}) {
  const [typed, setTyped] = useState<string>()

  return (
    <label>
      {label} (%)
      <input
        type="number"
        min={Math.round(min * 100)}
        max={Math.round(max * 100)}
        value={typed ?? Math.round(value * 100)}
        onChange={(event) => {
          const next = Number(event.target.value) / 100

          setTyped(event.target.value)
          if (event.target.value && clamp(next, min, max) === next) change(next)
        }}
        onBlur={() => {
          if (typed) change(clamp(Number(typed) / 100, min, max))
          setTyped(undefined)
        }}
        disabled={disabled}
        className={`${fieldClass} h-7`}
      />
    </label>
  )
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
    <FramePreview image={image} className="block max-h-36 max-w-full rounded-md object-contain" />
  )

  if (!crop) return imageElement
  const fields = [
    ['left', t('Left'), 0, 0.99],
    ['top', t('Top'), 0, 0.99],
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
          <CropField
            key={key}
            label={label}
            value={crop[key]}
            min={min}
            max={max}
            disabled={disabled}
            change={(value) => {
              const next = { ...crop, [key]: value }

              // Moving the start keeps the region inside the picture by narrowing it.
              change({
                ...next,
                width: Math.min(next.width, 1 - next.left),
                height: Math.min(next.height, 1 - next.top),
              })
            }}
          />
        ))}
      </div>
    </>
  )
}
