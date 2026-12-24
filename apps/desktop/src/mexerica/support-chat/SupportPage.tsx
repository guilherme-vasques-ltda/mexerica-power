import clsx from 'clsx'
import { useEffect, useRef, useState } from 'react'

import { SUPPORT_TEXT_MAX } from '../../../shared/mexerica/support-chat'
import { Button } from '../../components/ui/button'
import { StatusDot } from '../../components/ui/status-dot'
import { t } from '../../i18n'
import { LoadFailed, SectionHeader } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'
import { clockLabel, useClockPresentation } from '../clock-format/preference'
import { PageCrumbs } from '../shell/PageCrumbs'
import { MaskedText } from '../support/SupportReportParts'

import { draftKey, useDraft, writeDraft } from './draft'
import { markSupportSeen, useSendSupport, useSupportTicket, useSupportTickets } from './queries'

import type {
  SupportChatMessage,
  SupportTicketRow,
  SupportTicketStatus,
} from '../../../shared/mexerica/support-chat'

const STATUS: Record<SupportTicketStatus, () => string> = {
  new: () => t('Received|support chat'),
  in_review: () => t('In progress|support chat'),
  resolved: () => t('Resolved|support chat'),
}

const when = (at: string) => clockLabel(at, { dateStyle: 'short', timeStyle: 'short' })

/** The one mark that the team answered and the person has not opened it. */
export function NewAnswer() {
  return (
    <span className="flex shrink-0 items-center gap-1.5 text-[12px] font-medium text-main">
      <span aria-hidden>
        <StatusDot tone="unread" label="" />
      </span>
      {t('New answer|support chat')}
    </span>
  )
}

function Row({ row, onOpen }: { row: SupportTicketRow; onOpen: () => void }) {
  useClockPresentation()

  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-start outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <span className="min-w-0 flex-1">
          <span className="block truncate text-[13px] text-main">
            <bdi>{row.title}</bdi>
          </span>
          <span className="block text-[12px] text-tertiary">
            {STATUS[row.status]()} · {when(row.updatedAt)}
          </span>
        </span>
        {row.unread && <NewAnswer />}
      </button>
    </li>
  )
}

function Message({ message }: { message: SupportChatMessage }) {
  const team = message.from === 'team'

  useClockPresentation()

  return (
    <li className={clsx('flex flex-col gap-1', team ? 'items-start' : 'items-end')}>
      <span className="text-[12px] text-tertiary">
        {team ? t('Mexerica team|support chat') : t('You')} · {when(message.at)}
      </span>
      <p
        dir="auto"
        className={clsx(
          'max-w-[85%] select-text whitespace-pre-wrap rounded-2xl px-3.5 py-2 text-[13px] leading-5 [overflow-wrap:anywhere]',
          team ? 'rounded-ss-md bg-state-selected text-main' : 'user-message-bubble rounded-se-md',
        )}
      >
        <MaskedText text={message.text} />
      </p>
    </li>
  )
}

function Conversation({ userId, id }: { userId: string; id: string }) {
  const { data, isError, refetch } = useSupportTicket(userId, id)
  const end = useRef<HTMLDivElement>(null)
  const last = data?.messages.at(-1)?.id
  const unread = data?.unread === true

  useEffect(() => {
    end.current?.scrollIntoView({ block: 'nearest' })
  }, [last])
  useEffect(() => {
    if (unread) void markSupportSeen(userId, id)
  }, [id, last, unread, userId])

  if (!data)
    return isError ? (
      <LoadFailed
        message={t('Could not load this conversation.|support chat')}
        onRetry={() => void refetch()}
      />
    ) : (
      <p className="text-[13px] text-tertiary">{t('Loading…')}</p>
    )

  return (
    <>
      <SectionHeader title={data.title} description={STATUS[data.status]()} />
      {data.truncated && (
        <p className="mb-3 text-[12px] text-tertiary">
          {t('Only the latest messages are shown.|support chat')}
        </p>
      )}
      <ul aria-live="polite" className="flex flex-col gap-3">
        {data.messages.map((message) => (
          <Message key={message.id} message={message} />
        ))}
      </ul>
      {data.status === 'resolved' && (
        <p className="mt-3 text-[12.5px] text-secondary">
          {t('This conversation is resolved. Write here to open it again.|support chat')}
        </p>
      )}
      <Composer userId={userId} id={id} />
      <div ref={end} />
    </>
  )
}

function Composer({
  userId,
  id,
  onSent,
}: {
  userId: string
  id: string | null
  onSent?: (id: string) => void
}) {
  const key = draftKey(userId, id)
  const draft = useDraft(key)
  const field = useRef<HTMLTextAreaElement>(null)
  const send = useSendSupport(userId, id)
  const ready = draft.text.trim() !== '' && !send.isPending

  const submit = () => {
    if (!ready) return
    send.mutate(draft, {
      onSuccess: (ticket) => {
        field.current?.focus()
        onSent?.(ticket.id)
      },
    })
  }

  return (
    <div className="mt-4">
      <textarea
        ref={field}
        autoFocus
        dir="auto"
        aria-label={t('Message')}
        placeholder={t('Say what happened or what you need|support chat')}
        maxLength={SUPPORT_TEXT_MAX}
        readOnly={send.isPending}
        value={draft.text}
        onChange={(event) => writeDraft(key, event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Enter' && (event.metaKey || event.ctrlKey)) submit()
        }}
        className={clsx(
          inputClasses,
          '!h-auto max-h-60 min-h-[5rem] resize-none overflow-y-auto py-2 [field-sizing:content]',
        )}
      />
      <div className="mt-2 flex items-start justify-between gap-4">
        <p className="text-[12px] leading-4 text-tertiary">
          {t(
            'Mexerica hides the passwords, keys and personal data it recognizes. Do not send them on purpose.|support chat',
          )}
        </p>
        <Button size="sm" className="shrink-0" disabled={!ready} onClick={submit}>
          {send.isPending ? t('Sending…') : t('Send message')}
        </Button>
      </div>
    </div>
  )
}

function List({ userId, onOpen }: { userId: string; onOpen: (row: SupportTicketRow) => void }) {
  const { data, isError, refetch } = useSupportTickets(userId, true)

  if (!data)
    return isError ? (
      <LoadFailed
        message={t('Could not load your conversations.|support chat')}
        onRetry={() => void refetch()}
      />
    ) : (
      <p className="text-[13px] text-tertiary">{t('Loading…')}</p>
    )
  if (data.length === 0)
    return (
      <p className="text-[13px] text-secondary">
        {t('No conversations yet|support chat')}.{' '}
        {t('An email tells you when we answer.|support chat')}
      </p>
    )

  return (
    <ul className="-mx-2 divide-y divide-line-control">
      {data.map((row) => (
        <Row key={row.id} row={row} onOpen={() => onOpen(row)} />
      ))}
    </ul>
  )
}

/**
 * The person's conversations with the Mexerica team (MEP-1970), a subpage of Settings → Help. What
 * they write goes to the team's queue; the answer shows here, and an e-mail only says it arrived.
 */
export function SupportPage({ userId, onBack }: { userId: string; onBack: () => void }) {
  const [view, setView] = useState<'list' | 'new' | { id: string }>('list')
  const id = typeof view === 'object' ? view.id : null
  const { data } = useSupportTickets(userId, true)
  const support = t('Support|support chat')
  const title = id
    ? (data?.find((row) => row.id === id)?.title ?? t('Conversation'))
    : t('New conversation')

  return (
    <div>
      <PageCrumbs
        home={t('Help')}
        onHome={onBack}
        trail={
          view === 'list'
            ? [{ label: support }]
            : [{ label: support, go: () => setView('list') }, { label: title }]
        }
      />
      {view === 'list' && (
        <>
          <SectionHeader
            title={support}
            description={t('Talk to the Mexerica team. The answer arrives here.|support chat')}
          />
          <List userId={userId} onOpen={(row) => setView({ id: row.id })} />
          <Button autoFocus size="sm" className="mt-4" onClick={() => setView('new')}>
            {t('New conversation')}
          </Button>
        </>
      )}
      {view === 'new' && (
        <>
          <h1 className="text-[20px] font-semibold text-main">{t('New conversation')}</h1>
          <Composer userId={userId} id={null} onSent={(sent) => setView({ id: sent })} />
        </>
      )}
      {id && <Conversation key={id} userId={userId} id={id} />}
    </div>
  )
}
