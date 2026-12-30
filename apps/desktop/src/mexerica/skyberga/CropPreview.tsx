import { EyeOff, ShieldCheck } from 'lucide-react'

import { sky, skyCount } from './copy.ts'

import type { PointingSelection } from '../../../../../packages/skyberga/src/v1.3.ts'

/** The time left is said only near its end: until then it asks nothing of the person. */
const LAST_SECONDS = 15

/**
 * The crop exactly as it would be sent, and what matters before sending it: it goes only if the
 * person sends it, and the parts that were covered, when there are any. An expired crop is gone from the page as
 * well as from memory.
 */
export function CropPreview({
  selection,
  src,
  failed,
  expired,
  secondsLeft,
  onLoad,
  onError,
}: {
  selection: PointingSelection
  /** A local, temporary address for the preview. Null until the host has one. */
  src: string | null
  /** This address did not draw: there is nothing on screen to check. */
  failed: boolean
  expired: boolean
  secondsLeft: number
  /** The image of this address is on screen. */
  onLoad: (src: string) => void
  onError: (src: string) => void
}) {
  if (expired)
    return (
      <p
        role="alert"
        className="rounded-xl border border-status-warning/40 bg-status-warning/10 p-3 text-[12px] font-semibold text-status-warning"
      >
        {sky('The crop expired and was erased. Nothing was sent.')}
      </p>
    )

  return (
    <>
      <figure className="overflow-hidden rounded-xl border border-line-control bg-surface-sunken">
        {failed && (
          <p role="alert" className="p-6 text-center text-[12px] font-semibold text-status-danger">
            {sky('I could not show the crop. What you cannot see is not sent.')}
          </p>
        )}
        {src && !failed && (
          // One element per address: a late event of the last image never speaks for this one.
          <img
            key={src}
            src={src}
            alt={sky('Crop of what you pointed at, with the covered parts hidden')}
            draggable={false}
            onLoad={() => onLoad(src)}
            onError={() => onError(src)}
            className="mx-auto block max-h-[206px] max-w-full object-contain"
          />
        )}
        {!src && !failed && (
          <p role="status" className="p-6 text-center text-[12px] text-tertiary">
            {sky('Loading the crop…')}
          </p>
        )}
      </figure>
      <p className="flex gap-1.5 text-[12px] leading-[17px] text-secondary">
        <ShieldCheck aria-hidden size={14} className="mt-0.5 shrink-0 text-status-success" />
        <span>
          {sky('It only goes to {name} if you send it.', { name: selection.recipientName })}
        </span>
      </p>
      {selection.redactionCount > 0 && (
        <p className="flex gap-1.5 text-[12px] leading-[17px] text-secondary">
          <EyeOff aria-hidden size={14} className="mt-0.5 shrink-0 text-tertiary" />
          <span data-redactions={selection.redactionCount}>
            {skyCount(selection.redactionCount, '1 part covered.', '{n} parts covered.')}
          </span>
        </p>
      )}
      {secondsLeft <= LAST_SECONDS && (
        <p role="timer" aria-live="off" className="text-[11.5px] tabular-nums text-tertiary">
          {sky('Erased in {n} s', { n: secondsLeft })}
        </p>
      )}
    </>
  )
}
