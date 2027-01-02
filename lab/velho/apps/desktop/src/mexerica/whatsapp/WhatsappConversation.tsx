import { onlineManager } from '@tanstack/react-query'
import clsx from 'clsx'
import { useEffect, useSyncExternalStore } from 'react'

import { Button } from '../../components/ui/button'

import { WhatsappDrafts } from './WhatsappDrafts'
import { ContactAvatar } from './ContactAvatar'
import { contactName, shortTime } from './conversation-format'
import { conversationOf } from './messages'
import { ReadFailed } from './ReadFailed'
import { SavedMedia } from './SavedMedia'
import { mediaText, waText } from './texts'
import { useReadContact, useWhatsappMessages } from './use-whatsapp'

import type { WhatsappContact } from './contacts'
import type { StoredState, WhatsappMessage } from './messages'

const onConnection = (changed: () => void) => onlineManager.subscribe(changed)
const isOnline = () => onlineManager.isOnline()

const duration = (seconds: number) =>
  `${String(Math.floor(seconds / 60))}:${String(Math.round(seconds % 60)).padStart(2, '0')}`

/** Where the media of a message is, when it is not in the bot's storage to be shown. */
const STORED_NOTE: Record<Exclude<StoredState, 'saved'>, () => string> = {
  saving: () => waText.mediaSaving(),
  not_saved: () => waText.mediaNotSaved(),
  removed: () => waText.mediaRemoved(),
}

function MediaLabel({ message, saved }: { message: WhatsappMessage; saved: boolean }) {
  const seconds = message.media?.seconds
  const state = message.stored?.state

  return (
    <p className="text-secondary">
      <span className="text-main">{mediaText[message.media?.type ?? 'other']()}</span>
      {seconds ? ` · ${duration(seconds)}` : ''}
      {!saved && ` · ${STORED_NOTE[state && state !== 'saved' ? state : 'not_saved']()}`}
    </p>
  )
}

/**
 * One message: its text as plain text, nothing in it linked or loaded from elsewhere. Only a
 * media the bot saved in its own storage is shown, from there.
 */
function Bubble({
  teamId,
  bot,
  message,
  group,
}: {
  teamId: string
  bot: string
  message: WhatsappMessage
  group: boolean
}) {
  const mine = message.by !== 'contact'
  const stored = message.stored
  const savedFile =
    stored?.state === 'saved' && stored.fileId ? { ...stored, fileId: stored.fileId } : null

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
        {(message.media || message.kind === 'other') && (
          <MediaLabel message={message} saved={Boolean(message.media && savedFile)} />
        )}
        {message.media && savedFile && (
          <SavedMedia teamId={teamId} bot={bot} kind={message.media.type} file={savedFile} />
        )}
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

/** One conversation with private reply review. Opening it marks it read; it reads again while it is open. */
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

  const online = useSyncExternalStore(onConnection, isOnline)

  // Told again when the connection returns, while the conversation is still open: sent later on its
  // own, it could mark as read what arrived after the person left.
  useEffect(() => {
    if (unread) markRead(contact.id)
  }, [contact.id, unread, online, markRead])

  const pages = read.data?.pages ?? []
  const messages = conversationOf(pages)

  return (
    <section className="flex min-h-0 flex-1 flex-col" aria-label={contactName(contact)}>
      <header className="flex items-center gap-2.5 border-b border-line-control px-4 py-2.5">
        <ContactAvatar teamId={teamId} bot={bot} contact={contact} size={36} />
        <div className="min-w-0">
          <p className="truncate text-[14px] font-medium text-main">{contactName(contact)}</p>
          <p className="text-xs text-secondary">
            {contact.group && waText.group()}
            {!contact.group && contact.name && contact.maskedNumber}
          </p>
        </div>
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
            <Bubble
              key={message.id}
              teamId={teamId}
              bot={bot}
              message={message}
              group={contact.group}
            />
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
      <WhatsappDrafts teamId={teamId} bot={bot} contact={contact} messages={messages} />
    </section>
  )
}
