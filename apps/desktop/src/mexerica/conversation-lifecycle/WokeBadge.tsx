import { t } from '../../i18n'

import type { ConversationLifecycleWokeReason } from './contract'

const LABELS: Record<ConversationLifecycleWokeReason, () => string> = {
  approval: () => t('Needs approval'),
  question: () => t('Asked you something'),
  failed: () => t('Failed'),
}

function wokeReasonLabel(reason: ConversationLifecycleWokeReason): string {
  return LABELS[reason]()
}

/** A quiet mark on a conversation that woke from snooze or Done for now and wants the person. */
export function WokeBadge({
  reason,
}: {
  reason: ConversationLifecycleWokeReason | null | undefined
}) {
  if (!reason) return null

  return (
    <span
      data-woke-reason={reason}
      className="inline-flex max-w-full shrink-0 items-center truncate rounded-full bg-surface-sunken px-1.5 py-0.5 text-[11px] font-medium text-secondary"
    >
      {wokeReasonLabel(reason)}
    </span>
  )
}
