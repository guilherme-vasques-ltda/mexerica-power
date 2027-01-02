import { t } from '../../i18n'

import { waitingMessages } from './contract'
import { HeldMessageCard } from './HeldMessageCard'
import { useHeldMessages } from './useHeldMessages'

import type { HeldMessage } from './contract'

/** The Inbox's held messages, above its questions. */
export function InboxHeldMessages({
  teamId,
  messages,
  onOpen,
}: {
  teamId: string
  messages: readonly HeldMessage[]
  onOpen: (sessionId: string) => void
}) {
  if (messages.length === 0) return null

  return (
    <section
      aria-label={t('Held messages')}
      className="max-h-[60%] flex-shrink-0 overflow-y-auto border-b border-line-control/70 px-4 pb-3 pt-3"
    >
      <h2 className="pb-2 text-[12px] font-medium text-tertiary">{t('Held messages')}</h2>
      <ul className="flex flex-col gap-2">
        {messages.map((message) => (
          <li key={message.id}>
            <HeldMessageCard
              teamId={teamId}
              message={message}
              onOpen={() => onOpen(message.sessionId)}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

/** The held messages of a conversation on screen, above its composer. */
export function ConversationHeldMessages({
  teamId,
  sessionId,
}: {
  teamId: string
  sessionId: string
}) {
  const messages = waitingMessages(useHeldMessages(teamId)).filter(
    (message) => message.sessionId === sessionId,
  )

  if (messages.length === 0) return null

  return (
    <div className="flex max-h-80 flex-col gap-2 overflow-y-auto pb-2 pt-3">
      {messages.map((message) => (
        <HeldMessageCard key={message.id} teamId={teamId} message={message} />
      ))}
    </div>
  )
}
