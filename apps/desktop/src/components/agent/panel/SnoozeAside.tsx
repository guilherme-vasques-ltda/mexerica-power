// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { snoozedUntil } from '../../../lib/agentInputRequests'
import { t } from '../../../i18n'
import { useClockPresentation } from '../../../mexerica/clock-format/preference'
import { returnTime } from '../../../views/inbox/snooze'
import { SnoozeMenu } from '../../../views/inbox/SnoozeMenu'
import { Button } from '../../ui/button'

import { PILL } from './DecisionOptions'
import { matchInputRequest } from './replyTarget'

import type { ConnectCardContextValue } from './connectCardContext'
import type { DecisionCardRef } from './replyTarget'

/** Snooze menu, or when it comes back and Unsnooze if already snoozed. */
export function SnoozeAside({
  ctx,
  card,
}: {
  ctx: ConnectCardContextValue
  card: DecisionCardRef
}) {
  useClockPresentation()
  const open = ctx.openQuestions && matchInputRequest(card, ctx.openQuestions)
  const until = open ? snoozedUntil(open) : undefined

  if (!until) return <SnoozeMenu className={PILL} onSnooze={(time) => ctx.snooze?.(card, time)} />

  return (
    <span data-card-snoozed="" className="flex items-center gap-2 text-[12px] text-tertiary">
      <time dateTime={until}>{t('Snoozed until {time}', { time: returnTime(until) })}</time>
      {ctx.unsnooze && (
        <Button variant="secondary" size="sm" className={PILL} onClick={() => ctx.unsnooze?.(card)}>
          {t('Unsnooze')}
        </Button>
      )}
    </span>
  )
}
