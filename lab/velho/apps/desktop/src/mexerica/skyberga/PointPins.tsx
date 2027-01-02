import { SquareDashed, X } from 'lucide-react'
import { useMemo, useState } from 'react'

import { SKYBERGA_MAX_PINS } from '../../../../../packages/skyberga/src/v1.3.ts'
import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'
import { pinLabel } from './describe.ts'
import { useCropHandlePreview } from './useCropPreview.ts'

import type { Bounds, PointPin } from '../../../../../packages/skyberga/src/v1.3.ts'

/** What main answered when a pin could not be removed or the list cleared. */
export type PinProblem = 'pin_not_found' | 'failed'

export type PointPinsProps = {
  /** The targets pinned so far, as main numbered them. May be empty while an area is dragged. */
  pins: readonly PointPin[]
  /** The area being dragged right now. Main says it only while pointing. */
  dragRegion?: Bounds | null
  /** More can still be pinned: pointing is on, or the crop is being checked. Shows how. */
  pinning?: boolean
  /** A local, temporary address for a pin's crop. Left out, no pin shows a picture. */
  readPreview?: (cropRef: string) => Promise<string | null>
  now?: () => number
  /** Left out, the targets are only shown. */
  onRemove?: (pinId: string) => void
  onClear?: () => void
  problem?: PinProblem | null
}

type ThumbProps = Required<Pick<PointPinsProps, 'readPreview'>> & {
  pin: PointPin & { cropRef: string }
  now?: () => number
}

/**
 * The crop of one pin, small. The same rules as the big preview: only an address that may be
 * drawn, only for the crop's 60 s, given back when the pin goes. One that fails shows nothing.
 */
function PinThumb({ pin, readPreview, now }: ThumbProps) {
  const handle = useMemo(
    () => ({ id: pin.pinId, ref: pin.cropRef, createdAt: pin.capturedAt }),
    [pin.pinId, pin.cropRef, pin.capturedAt],
  )
  const { src } = useCropHandlePreview(readPreview, handle, now)
  const [broken, setBroken] = useState<string | null>(null)

  if (!src || broken === src) return null

  return (
    <img
      key={src}
      src={src}
      alt={sky('Crop of target {n}', { n: pin.index })}
      draggable={false}
      onError={() => setBroken(src)}
      className="size-6 shrink-0 rounded-md border border-line-control bg-surface-sunken object-cover"
    />
  )
}

function Pin({ pin, readPreview, now, onRemove }: PointPinsProps & { pin: PointPin }) {
  const label = pinLabel(pin)
  const { cropRef } = pin

  return (
    <li
      data-pin={pin.index}
      data-kind={pin.kind}
      className="inline-flex min-w-0 max-w-full items-center gap-1.5 rounded-lg border border-line-control bg-surface-raised p-1 text-[12px]"
    >
      <span className="flex h-5 min-w-5 shrink-0 items-center justify-center rounded-full bg-action-primary px-1 text-[11px] font-bold tabular-nums text-inverse">
        #{pin.index}
      </span>
      {cropRef !== undefined && readPreview && (
        <PinThumb pin={{ ...pin, cropRef }} readPreview={readPreview} now={now} />
      )}
      <span className="min-w-0 truncate leading-5">
        <span className="font-semibold text-main">{label}</span>
        <span className="text-secondary"> · {pin.appName}</span>
      </span>
      {onRemove && (
        <button
          type="button"
          aria-label={sky('Remove target {n}: {label}, in {app}', {
            n: pin.index,
            label,
            app: pin.appName,
          })}
          onClick={() => onRemove(pin.pinId)}
          className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
        >
          <X aria-hidden size={13} />
        </button>
      )}
    </li>
  )
}

/** One quiet line under the chips: what main refused, the limit, or how to pin more. */
function PinNote({ pins, pinning, problem }: PointPinsProps) {
  if (problem)
    return (
      <p role="alert" className="text-[11.5px] font-semibold text-status-danger">
        {problem === 'pin_not_found'
          ? sky('That target was already gone.')
          : sky('I could not change the pinned targets. Nothing was changed.')}
      </p>
    )
  if (pins.length >= SKYBERGA_MAX_PINS)
    return (
      <p role="status" data-pin-limit className="text-[11.5px] text-secondary">
        {sky('That is the limit of {max} targets. Remove one to pin another.', {
          max: SKYBERGA_MAX_PINS,
        })}
      </p>
    )
  if (!pinning) return null

  return (
    <p data-pin-hint className="text-[11.5px] text-tertiary">
      {sky('Click what you want, or drag over an area. Esc leaves.')}
    </p>
  )
}

/**
 * The targets pinned while pointing, numbered as the overlay numbers them on screen, with the
 * area being dragged when there is one. With no pins and no drag it draws nothing, so pointing
 * at a single target looks exactly as it always did.
 */
export function PointPins(props: PointPinsProps) {
  const { pins, dragRegion, onClear } = props
  const ordered = useMemo(() => pins.toSorted((a, b) => a.index - b.index), [pins])

  if (pins.length === 0 && !dragRegion) return null

  return (
    <div role="group" aria-label={sky('Pinned targets')} className="space-y-1.5">
      {pins.length > 0 && (
        <div className="flex items-baseline gap-2">
          <p className="text-[12px] font-bold text-main">{sky('Pinned targets')}</p>
          <p
            data-pin-count
            aria-label={sky('{n} of {max} targets pinned', {
              n: pins.length,
              max: SKYBERGA_MAX_PINS,
            })}
            className="text-[11.5px] tabular-nums text-secondary"
          >
            {sky('{n} of {max}', { n: pins.length, max: SKYBERGA_MAX_PINS })}
          </p>
          <span className="flex-1" />
          {onClear && (
            <Button
              size="xs"
              variant="ghost"
              aria-label={sky('Clear the pinned targets')}
              onClick={onClear}
            >
              {sky('Clear')}
            </Button>
          )}
        </div>
      )}
      {pins.length > 0 && (
        <ul className="flex flex-wrap gap-1.5">
          {ordered.map((pin) => (
            <Pin key={pin.pinId} {...props} pin={pin} />
          ))}
        </ul>
      )}
      {dragRegion && (
        <p
          role="status"
          data-dragging
          className="flex items-center gap-1.5 text-[12px] text-secondary"
        >
          <SquareDashed aria-hidden size={14} className="shrink-0 text-action-primary" />
          {sky('Dragging an area · {w} × {h} pt', {
            w: Math.round(dragRegion.width),
            h: Math.round(dragRegion.height),
          })}
        </p>
      )}
      <PinNote {...props} />
    </div>
  )
}
