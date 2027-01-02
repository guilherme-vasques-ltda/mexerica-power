// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import clsx from 'clsx'
import { Paperclip, Reply, Star } from 'lucide-react'

import { Checkbox } from '../../components/ui/checkbox'
import { t } from '../../i18n'

import { shortDate, subjectText } from './format'
import { personName } from './model'
import { AccountDot } from './parts'

import type { MailAccount, MessageSummary } from '../../../shared/mexerica/mail-contract'

export function MessageRow({
  message,
  account,
  showRecipients,
  open,
  checked,
  onCheck,
  onOpen,
}: {
  message: MessageSummary
  /** Set in the merged view, to say which account a message is from. */
  account?: MailAccount
  /** Sent mail reads by who it went to. */
  showRecipients: boolean
  open: boolean
  checked: boolean
  onCheck: (checked: boolean) => void
  onOpen: () => void
}) {
  const people = showRecipients ? message.to : message.from
  const who = people.map(personName).join(', ') || t('Unknown sender')
  const unread = !message.read

  return (
    <li
      className={clsx(
        'flex items-start gap-2 rounded-xl border-s-[3px] px-3 py-3',
        open ? 'border-action-primary' : 'border-transparent',
        open || checked ? 'bg-state-selected' : 'hover:bg-state-hover',
      )}
    >
      <Checkbox
        className="mt-1"
        checked={checked}
        onCheckedChange={(next) => onCheck(next)}
        aria-label={t('Select message: {subject}', { subject: subjectText(message.subject) })}
      />
      <button
        type="button"
        aria-current={open ? 'true' : undefined}
        onClick={onOpen}
        className="min-w-0 flex-1 cursor-pointer rounded text-start outline-none focus-visible:ring-1 focus-visible:ring-line-focus"
      >
        <span className="flex items-baseline gap-2">
          {unread && (
            <span className="size-1.5 shrink-0 self-center rounded-full bg-status-attention" />
          )}
          {unread && <span className="sr-only">{t('Unread|message')}</span>}
          <span
            dir="auto"
            className={clsx(
              'min-w-0 flex-1 truncate text-[15px] text-primary',
              unread && 'font-semibold',
            )}
          >
            {who}
          </span>
          <span className="shrink-0 text-[12px] tabular-nums text-tertiary">
            {shortDate(message.date)}
          </span>
        </span>
        <span className="mt-0.5 flex items-center gap-1.5">
          <span
            dir="auto"
            className={clsx(
              'min-w-0 flex-1 truncate text-[13px]',
              unread ? 'font-medium text-primary' : 'text-secondary',
            )}
          >
            {subjectText(message.subject)}
          </span>
          {message.answered && (
            <Reply className="h-3.5 w-3.5 shrink-0 text-tertiary" aria-label={t('Replied')} />
          )}
          {message.hasAttachments && (
            <Paperclip
              className="h-3.5 w-3.5 shrink-0 text-tertiary"
              aria-label={t('Has attachments')}
            />
          )}
          {message.starred && (
            <Star
              className="h-3.5 w-3.5 shrink-0 fill-current text-status-warning"
              aria-label={t('Starred')}
            />
          )}
        </span>
        {account && (
          <span className="mt-0.5 flex items-center gap-1.5 text-[12px] text-tertiary">
            <AccountDot color={account.color} />
            <span className="truncate">{account.address}</span>
          </span>
        )}
      </button>
    </li>
  )
}
