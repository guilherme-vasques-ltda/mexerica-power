import clsx from 'clsx'
import { useEffect } from 'react'

import { Button } from '../../components/ui/button'

import { contactName, shortTime } from './conversation-format'
import { conversationOf } from './messages'
import { ReadFailed } from './ReadFailed'
import { mediaText, waText } from './texts'
import { useReadContact, useWhatsappMessages } from './use-whatsapp'

import type { WhatsappContact } from './contacts'
import type { StoredState, WhatsappMessage } from './messages'

const duration = (seconds: number) =>
  `${String(Math.floor(seconds / 60))}:${String(Math.round(seconds % 60)).padStart(2, '0')}`

/** Where the media of a message is: only its label here; the file itself is never fetched. */
const STORED_NOTE: Record<StoredState, () => string> = {
  saving: () => waText.mediaSaving(),
  saved: () => waText.mediaSaved(),
  not_saved: () => waText.mediaNotSaved(),
  removed: () => waText.mediaRemoved(),
}

const storedNote = (message: WhatsappMessage) => STORED_NOTE[message.stored?.state ?? 'not_saved']()

function MediaLabel({ message }: { message: WhatsappMessage }) {
  const seconds = message.media?.seconds

  return (
    <p className="text-secondary">
      <span className="text-main">{mediaText[message.media?.type ?? 'other']()}</span>
      {seconds ? ` · ${duration(seconds)}` : ''} · {storedNote(message)}
    </p>
  )
}

/** One message as plain text: nothing in it is linked, previewed or loaded from elsewhere. */
function Bubble({ message, group }: { message: WhatsappMessage; group: boolean }) {
  const mine = message.by !== 'contact'

  return (
    <li className={clsx('flex', mine ? 'justify-end' : 'justify-start')}>
      <div
        className={clsx(
          'max-w-[75%] space-y-1 rounded-lg px-3 py-2 text-[13px]',
          mine ? 'bg-surface-sunken' : 'border border-line-control bg-surface-raised',
        )}
      >
        {mine && (
          <p className="text-xs font-medium text-secondary">
            {message.by === 'bot' ? waText.byBot() : waText.byPhone()}
          </p>
        )}
        {group && !mine && message.senderName && (
          <p className="text-xs font-medium text-secondary">{message.senderName}</p>
        )}
        {(message.media || message.kind === 'other') && <MediaLabel message={message} />}
        {message.text && (
          <p className="whitespace-pre-wrap break-words text-main">{message.text}</p>
        )}
        {message.transcript && (
          <p className="whitespace-pre-wrap break-words text-secondary">
            {waText.transcript(message.transcript)}
          </p>
        )}
        <p className="text-right text-[11px] text-tertiary">
          {shortTime(message.at)}
          {message.unconfirmed && ` · ${waText.unconfirmed()}`}
        </p>
      </div>
    </li>
  )
}

/** One conversation, read only. Opening it marks it read; it reads again while it is open. */
export function WhatsappConversation({
  teamId,
  bot,
  contact,
}: {
  teamId: string
  bot: string
  contact: WhatsappContact
}) {
  const read = useWhatsappMessages(teamId, bot, contact.id)
  const { mutate: markRead } = useReadContact(teamId, bot)
  const unread = contact.unread > 0

  useEffect(() => {
    if (unread) markRead(contact.id)
  }, [contact.id, unread, markRead])

  const pages = read.data?.pages ?? []
  const messages = conversationOf(pages)

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={contactName(contact)}>
      <header className="border-b border-line-control px-4 py-2.5">
        <p className="truncate text-[14px] font-medium text-main">{contactName(contact)}</p>
        <p className="text-xs text-secondary">
          {contact.group && waText.group()}
          {!contact.group && contact.name && contact.maskedNumber}
        </p>
      </header>
      <p className="border-b border-line-control bg-surface-sunken px-4 py-1.5 text-xs text-secondary">
        {waText.onlyYou()}
      </p>
      {read.isError && read.data && (
        <div className="border-b border-line-control px-4 py-1">
          <ReadFailed text={waText.conversationFailed()} onRetry={() => void read.refetch()} />
        </div>
      )}
      {(read.isError && !read.data) || pages[0] === null ? (
        <ReadFailed text={waText.conversationFailed()} onRetry={() => void read.refetch()} />
      ) : (
        <ol className="flex min-h-0 flex-1 flex-col-reverse gap-2 overflow-y-auto px-4 py-3">
          {messages.map((message) => (
            <Bubble key={message.id} message={message} group={contact.group} />
          ))}
          {read.hasNextPage && (
            <li className="flex justify-center">
              <Button
                size="sm"
                variant="secondary"
                disabled={read.isFetchingNextPage}
                onClick={() => void read.fetchNextPage()}
              >
                {waText.loadOlder()}
              </Button>
            </li>
          )}
        </ol>
      )}
    </section>
  )
}
