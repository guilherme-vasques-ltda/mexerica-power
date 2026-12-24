import clsx from 'clsx'
import { ArrowLeft } from 'lucide-react'
import { useEffect, useRef, useState } from 'react'

import { SUPPORT_TEXT_MAX } from '../../../shared/mexerica/support-chat'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { LoadFailed } from '../../views/settings/shared'
import { inputClasses } from '../../views/settings/styles'
import { ModalBody, ModalEmpty, ModalFooter } from '../dialog/ModalLayout'
import { MaskedText } from '../support/SupportReportParts'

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

const when = (at: string) =>
  new Date(at).toLocaleString(locale, { dateStyle: 'short', timeStyle: 'short' })

/** The one mark that the team answered and the person has not opened it. */
export function NewAnswer() {
  return (
    <span className="shrink-0 rounded-full bg-surface-sunken px-2 py-0.5 text-[12px] font-medium text-main">
      {t('New answer|support chat')}
    </span>
  )
}

function Row({ row, onOpen }: { row: SupportTicketRow; onOpen: () => void }) {
  return (
    <li>
      <button
        type="button"
        onClick={onOpen}
        className="flex w-full items-center gap-3 rounded-md px-2 py-2.5 text-left outline-none transition-colors hover:bg-state-hover focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <span className="min-w-0 flex-1">
          <span dir="auto" className="block truncate text-[13px] text-main">
            {row.title}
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

  return (
    <li className={clsx('flex flex-col gap-1', team ? 'items-start' : 'items-end')}>
      <span className="text-[12px] text-tertiary">
        {team ? t('Mexerica team|support chat') : t('You')} · {when(message.at)}
      </span>
      <p
        dir="auto"
        className={clsx(
          'max-w-[85%] select-text whitespace-pre-wrap rounded-lg px-3 py-2 text-[13px] leading-5 text-main [overflow-wrap:anywhere]',
          team ? 'border border-line-control bg-surface-raised' : 'bg-surface-sunken',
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
    end.current?.scrollIntoView?.({ block: 'end' })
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
      <p className="text-tertiary">{t('Loading…')}</p>
    )

  return (
    <>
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
      <div ref={end} />
    </>
  )
}

const newDraft = (text = '') => ({ clientId: crypto.randomUUID(), text })

function Composer({
  userId,
  id,
  onSent,
}: {
  userId: string
  id: string | null
  onSent: (id: string) => void
}) {
  // One id per text: pressing Send again after a failure can never leave it there twice.
  const [draft, setDraft] = useState(newDraft)
  const send = useSendSupport(userId, id)

  const submit = () =>
    send.mutate(draft, {
      onSuccess: (ticket) => {
        setDraft(newDraft())
        onSent(ticket.id)
      },
      onError: (error) =>
        toast.apiError(t('Your message was not sent. Try again.|support chat'), error),
    })

  return (
    <div>
      <div className="px-5 pt-3">
        <textarea
          dir="auto"
          aria-label={t('Message')}
          placeholder={t('Say what happened or what you need|support chat')}
          maxLength={SUPPORT_TEXT_MAX}
          readOnly={send.isPending}
          value={draft.text}
          onChange={(event) => setDraft(newDraft(event.target.value))}
          className={clsx(
            inputClasses,
            '!h-auto max-h-40 min-h-[5rem] resize-none overflow-y-auto py-2 [field-sizing:content]',
          )}
        />
        <p className="mt-1.5 text-[12px] leading-4 text-tertiary">
          {t(
            'Mexerica hides passwords, keys and personal data before keeping your message.|support chat',
          )}
        </p>
      </div>
      <ModalFooter>
        <Button size="sm" disabled={!draft.text.trim() || send.isPending} onClick={submit}>
          {send.isPending ? t('Sending…') : t('Send')}
        </Button>
      </ModalFooter>
    </div>
  )
}

function List({ userId, onOpen }: { userId: string; onOpen: (id: string) => void }) {
  const { data, isError, refetch } = useSupportTickets(userId, true)

  if (!data)
    return isError ? (
      <LoadFailed
        message={t('Could not load your conversations.|support chat')}
        onRetry={() => void refetch()}
      />
    ) : (
      <p className="text-tertiary">{t('Loading…')}</p>
    )
  if (data.length === 0)
    return (
      <ModalEmpty title={t('No conversations yet|support chat')}>
        {t('Write to us: the answer arrives here, and an email tells you.|support chat')}
      </ModalEmpty>
    )

  return (
    <ul className="-mx-2 divide-y divide-line-control">
      {data.map((row) => (
        <Row key={row.id} row={row} onOpen={() => onOpen(row.id)} />
      ))}
    </ul>
  )
}

/**
 * The person's conversations with the Mexerica team (MEP-1970), from Settings → Help. What they
 * write goes to the team's queue; the answer shows here, and an e-mail only says it arrived.
 */
export function SupportChat({ userId, onClose }: { userId: string; onClose: () => void }) {
  const [view, setView] = useState<'list' | 'new' | { id: string }>('list')
  const id = typeof view === 'object' ? view.id : null

  return (
    <Modal
      open
      onClose={onClose}
      closeOnBackdrop={false}
      title={t('Support|support chat')}
      description={t('Talk to the Mexerica team. The answer arrives here.|support chat')}
      width={560}
      fillHeight
      scrollResetKey={typeof view === 'string' ? view : view.id}
      headerLeading={
        view === 'list' ? undefined : (
          <Button
            size="icon-sm"
            variant="ghost"
            aria-label={t('Back')}
            onClick={() => setView('list')}
          >
            <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" />
          </Button>
        )
      }
      footer={
        view === 'list' ? (
          <ModalFooter>
            <Button size="sm" onClick={() => setView('new')}>
              {t('New conversation')}
            </Button>
          </ModalFooter>
        ) : (
          <Composer
            key={id ?? 'new'}
            userId={userId}
            id={id}
            onSent={(sent) => setView({ id: sent })}
          />
        )
      }
    >
      <ModalBody>
        {view === 'list' && <List userId={userId} onOpen={(next) => setView({ id: next })} />}
        {id && <Conversation key={id} userId={userId} id={id} />}
      </ModalBody>
    </Modal>
  )
}
