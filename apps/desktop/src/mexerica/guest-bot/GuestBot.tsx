import { Tooltip } from '../../components/ui/tooltip'
import { t } from '../../i18n'

import { guestReaderText } from './guestReaderText'
import { passedTurnAt } from './passedTurn'

import type { AgentPersistedMessage } from '../../api'

/** Beside the name of a Bot a teammate brought into the chat without its owner. */
export function GuestBadge() {
  const why = `${t(
    'Someone in this chat brought in this Bot, and its owner is not here. It can only reply and react.',
  )} ${guestReaderText()}`

  return (
    <Tooltip
      content={why}
      trigger={
        <span
          // Empty, so the post's own time does not open over the explanation.
          title=""
          tabIndex={0}
          role="note"
          aria-description={why}
          data-guest-badge=""
          className="shrink-0 rounded bg-surface-sunken px-1.5 text-[11px] font-medium whitespace-nowrap text-secondary"
        />
      }
    >
      {t('Guest in this chat')}
    </Tooltip>
  )
}

/** The line between one Bot's post and the guest Bot that speaks next. */
export function PassedTurnLine({
  messages,
  index,
}: {
  messages: AgentPersistedMessage[]
  index: number
}) {
  const bot = passedTurnAt(messages, index)

  if (!bot) return null

  return (
    <div className="flex items-center gap-3 pb-2" data-passed-turn="">
      <span className="h-px flex-1 bg-surface-sunken" />
      <span className="min-w-0 truncate py-1 text-[12px] text-tertiary">
        {t('{bot} passed the turn', { bot })}
      </span>
      <span className="h-px flex-1 bg-surface-sunken" />
    </div>
  )
}
