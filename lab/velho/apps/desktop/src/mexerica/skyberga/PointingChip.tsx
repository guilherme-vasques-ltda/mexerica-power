import clsx from 'clsx'
import { Crop, X } from 'lucide-react'
import { useId } from 'react'

import { Button } from '../../components/ui/button'

import { sky } from './copy.ts'

import type { PointingSelection } from '../../../../../packages/skyberga/src/v1.3.ts'

/**
 * The crop inside the Mexerica composer, before anyone looked at it: a dashed outline, and
 * Review to see exactly what would go. A pending chip is not an attachment yet, and after its
 * 60 s it says so: the crop is erased whether or not anyone opened it.
 */
export function PointingChip({
  selection,
  expired,
  onReview,
  onRemove,
}: {
  selection: PointingSelection
  /** The 60 s ran out: the crop was erased and nothing is pending any more. */
  expired: boolean
  onReview: () => void
  onRemove: () => void
}) {
  const noteId = useId()
  const target = selection.ax?.redactedLabel
  const name = target ? sky('Crop · {target}', { target }) : sky('Crop of the screen')

  return (
    <span
      data-pending={expired ? undefined : true}
      data-expired={expired ? true : undefined}
      aria-describedby={noteId}
      className={clsx(
        'inline-flex max-w-full items-center gap-1.5 rounded-lg border bg-surface-raised py-1 pl-2 pr-1 text-[12px]',
        expired
          ? 'border-line-control text-tertiary'
          : 'border-dashed border-action-primary text-main',
      )}
    >
      <Crop aria-hidden size={13} className={clsx('shrink-0', !expired && 'text-action-primary')} />
      <span className="truncate font-medium">{expired ? sky('Crop expired') : name}</span>
      {expired ? (
        <span id={noteId} role="status" className="sr-only">
          {sky('The crop expired and was erased. Nothing was sent.')}
        </span>
      ) : (
        <>
          <span id={noteId} className="sr-only">
            {sky('Pending: review it before sending.')}
          </span>
          <Button size="xs" variant="secondary" onClick={onReview}>
            {sky('Review')}
          </Button>
        </>
      )}
      <button
        type="button"
        aria-label={sky('Remove the crop')}
        title={sky('Remove the crop')}
        onClick={onRemove}
        className="inline-flex size-6 shrink-0 cursor-pointer items-center justify-center rounded-md text-tertiary outline-none hover:bg-state-hover hover:text-main focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <X aria-hidden size={13} />
      </button>
    </span>
  )
}
