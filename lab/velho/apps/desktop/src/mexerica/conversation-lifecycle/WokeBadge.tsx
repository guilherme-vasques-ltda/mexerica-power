import { AlarmClockOff } from 'lucide-react'

import { t } from '../../i18n'

import type { ConversationLifecycleWokeReason } from './contract'

const LABELS: Record<ConversationLifecycleWokeReason, () => string> = {
  approval: () => t('Needs approval'),
  question: () => t('Asked you something'),
  failed: () => t('Failed'),
}

/** A quiet mark on a conversation that woke from snooze or Done for now and wants the person. */
export function WokeBadge({
  reason,
}: {
  reason: ConversationLifecycleWokeReason | null | undefined
}) {
  if (!reason) return null
  const label = LABELS[reason]()

  return (
    <span
      data-woke-reason={reason}
      role="img"
      aria-label={label}
      title={label}
      className="inline-flex shrink-0 items-center text-status-attention"
    >
      <AlarmClockOff className="h-3.5 w-3.5" strokeWidth={1.8} aria-hidden />
    </span>
  )
}
