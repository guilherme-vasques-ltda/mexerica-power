// The quiet line under a long wait that teaches one thing the app does (MEP-1776).
import clsx from 'clsx'
import { Lightbulb, X } from 'lucide-react'

import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { useActivityDetailLevel } from '../activity-detail/preference'
import { useWaitedFor } from '../waiting/waitClock'

import { tipForWait } from './choose'
import {
  dismissTip,
  parseDismissedTips,
  useDismissedTips,
  useWaitingTipsEnabled,
} from './preference'
import { tipText, WAITING_TIPS } from './tips'

import type { TipId } from './tips'

export const TIP_DELAY_MS = 10_000

export function WaitingTipLine({
  turnKey,
  waiting,
  available,
  replaced = false,
  since,
  className,
}: {
  /** Names the answer being waited for: one tip each. */
  turnKey: string
  /** The waiting line is up and nothing on it asks for the person. */
  waiting: boolean
  /** The tips whose feature this conversation has. */
  available: readonly TipId[]
  /** Another notice holds the place under the waiting line; the count goes on. */
  replaced?: boolean
  /** When the answer was asked for, where that is known. */
  since?: number
  className?: string
}) {
  const enabled = useWaitingTipsEnabled()
  const zen = useActivityDetailLevel() === 'zen'
  const dismissed = useDismissedTips()
  const due = useWaitedFor(turnKey, waiting, TIP_DELAY_MS, since)

  if (!waiting || !enabled || zen) return null

  const tip =
    due && !replaced
      ? tipForWait(turnKey, WAITING_TIPS, available, new Set(parseDismissedTips(dismissed)))
      : undefined
  const close = (id: TipId) => {
    if (!dismissTip(id))
      toast.error(t('Could not close the tip'), t('It could not be saved on this device.'))
  }

  // Outside the waiting line's own status region: a screen reader never announces a tip.
  return (
    <div className={clsx('t-collapse', className)} data-open={String(Boolean(tip))}>
      <div className="t-collapse-inner">
        {tip && (
          <div data-waiting-tip={tip.id} className="flex items-start gap-2 p-0.5">
            <Lightbulb aria-hidden="true" className="mt-0.5 size-3.5 shrink-0 text-tertiary" />
            <p className="min-w-0 pt-px text-[12px] leading-[1.5] text-tertiary">{tipText(tip)}</p>
            <IconButton
              size="sm"
              className="-mt-0.5"
              icon={<X />}
              label={t('Close tip')}
              onClick={() => close(tip.id)}
            />
          </div>
        )}
      </div>
    </div>
  )
}
