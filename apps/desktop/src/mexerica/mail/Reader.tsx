// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  Archive,
  ArrowLeft,
  Forward,
  Mail,
  MailOpen,
  Paperclip,
  Reply,
  ReplyAll,
  Star,
  StarOff,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'

import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { formatBytes } from '../../views/cloud/shared'

import { mailClient } from './client'
import { describeMailError, mailError, mailErrorCode } from './errors'
import { longDate, subjectText } from './format'
import { FollowUpButton } from './FollowUpButton'
import { MessageFrame } from './MessageFrame'
import { personName } from './model'
import { AccountDot, ListSkeleton } from './parts'
import { isGmail, useMailMessage } from './queries'
import { noteRefusal } from './refusals'

import type { Answers } from './answers'
import type { MailScope } from './client'
import type {
  MailAccount,
  MailAttachment,
  MailPerson,
  Message,
  MessageAction,
} from '../../../shared/mexerica/mail-contract'

export type OpenMessage = { accountId: string; id: string; images: boolean }

const everyone = (people: MailPerson[]) =>
  people
    .map((person) =>
      person.name && person.name !== person.address
        ? `${person.name} <${person.address}>`
        : person.address,
    )
    .join(', ')

function Attachments({ scope, message }: { scope: MailScope; message: Message }) {
  const [busy, setBusy] = useState<string | null>(null)
  const download = async (attachment: MailAttachment) => {
    setBusy(attachment.id)
    try {
      if (await mailClient(scope).download(message.accountId, message.id, attachment))
        toast.success(t('File saved'))
    } catch (error) {
      noteRefusal(scope, message.accountId, error)
      mailError(t("Couldn't download the file"), error)
    } finally {
      setBusy(null)
    }
  }

  return (
    <ul aria-label={t('Attachments')} className="max-h-28 shrink-0 space-y-1 overflow-y-auto">
      {message.attachments.map((attachment) => (
        <li key={attachment.id} className="flex items-center gap-2 text-[12.5px]">
          <Paperclip className="h-3.5 w-3.5 shrink-0 text-tertiary" aria-hidden />
          <span dir="auto" className="min-w-0 truncate text-primary" title={attachment.name}>
            {attachment.name}
          </span>
          <span className="shrink-0 tabular-nums text-tertiary">
            {formatBytes(attachment.bytes)}
          </span>
          <Button
            size="xs"
            variant="ghost"
            disabled={busy !== null}
            aria-label={t('Download {name}', { name: attachment.name })}
            onClick={() => void download(attachment)}
          >
            {busy === attachment.id ? t('Downloading…') : t('Download')}
          </Button>
        </li>
      ))}
    </ul>
  )
}

function Toolbar({
  message,
  busy,
  answers,
  onAct,
}: {
  message: Message
  busy: boolean
  answers: Answers
  onAct: (action: MessageAction) => void
}) {
  return (
    // The first row under the workspace panel's button stops short of it, here and in the other panes.
    <div className="flex flex-wrap items-center gap-1 @5xl/mail:pe-[calc(var(--dock-toggle-pad)-1rem)]">
      <div className="me-auto flex flex-wrap items-center gap-1">
        <Button size="sm" variant="secondary" onClick={() => answers.reply(message)}>
          <Reply className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
          {t('Reply')}
        </Button>
        {answers.hasOthers(message) && (
          <Button size="sm" variant="ghost" onClick={() => answers.replyAll(message)}>
            <ReplyAll className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
            {t('Reply all')}
          </Button>
        )}
        {answers.forward && (
          <Button size="sm" variant="ghost" onClick={() => answers.forward?.(message)}>
            <Forward className="h-3.5 w-3.5 rtl:-scale-x-100" aria-hidden />
            {t('Forward|email')}
          </Button>
        )}
      </div>
      <IconButton
        label={t('Archive')}
        icon={<Archive aria-hidden />}
        disabled={busy}
        onClick={() => onAct('archive')}
      />
      <IconButton
        label={t('Move to trash')}
        icon={<Trash2 aria-hidden />}
        disabled={busy}
        onClick={() => onAct('trash')}
      />
      <IconButton
        label={message.read ? t('Mark as unread') : t('Mark as read')}
        icon={message.read ? <Mail aria-hidden /> : <MailOpen aria-hidden />}
        disabled={busy}
        onClick={() => onAct(message.read ? 'unread' : 'read')}
      />
      <IconButton
        label={message.starred ? t('Remove star') : t('Add star')}
        icon={message.starred ? <StarOff aria-hidden /> : <Star aria-hidden />}
        disabled={busy}
        onClick={() => onAct(message.starred ? 'unstar' : 'star')}
      />
    </div>
  )
}

export function Reader({
  scope,
  open,
  followUps,
  managedFollowUps,
  accounts,
  busy,
  onBack,
  answers,
  onAct,
  onShowImages,
}: {
  scope: MailScope
  followUps?: true
  managedFollowUps?: boolean
  open: OpenMessage
  accounts: MailAccount[]
  busy: boolean
  onBack: () => void
  answers: Answers
  onAct: (action: MessageAction) => void
  onShowImages: () => void
}) {
  const account = accounts.find((item) => item.id === open.accountId)
  const query = useMailMessage(scope, open, open.images, isGmail(account))
  const message = query.data?.id === open.id ? query.data : undefined
  const back = (
    <Button
      size="sm"
      variant="ghost"
      className="me-[calc(var(--dock-toggle-pad)-1rem)] self-start @5xl/mail:hidden"
      onClick={onBack}
    >
      <ArrowLeft className="h-3.5 w-3.5 rtl:rotate-180" aria-hidden />
      {t('Back')}
    </Button>
  )

  if (!message)
    return (
      <div className="flex flex-col gap-3 p-4">
        {back}
        {query.isError ? (
          <div className="space-y-2" role="status">
            <p className="text-secondary">{describeMailError(mailErrorCode(query.error))}</p>
            <Button size="sm" variant="secondary" onClick={() => void query.refetch()}>
              {t('Try again')}
            </Button>
          </div>
        ) : (
          <ListSkeleton />
        )}
      </div>
    )

  return (
    <article className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto p-4 @5xl/mail:p-6">
      {back}
      <Toolbar message={message} busy={busy} answers={answers} onAct={onAct} />
      {followUps &&
        account?.provider === 'gmail' &&
        account.direct?.includes('read') &&
        !account.off && (
          <FollowUpButton
            scope={scope}
            address={account.address}
            message={message}
            managed={managedFollowUps === true}
          />
        )}
      <header className="shrink-0 space-y-1">
        <h2 dir="auto" className="text-[22px] font-semibold break-words text-primary">
          {subjectText(message.subject)}
        </h2>
        <p dir="auto" className="text-[13px] break-words text-primary">
          <span className="font-medium">{personName(message.from[0]) || t('Unknown sender')}</span>{' '}
          <span className="text-tertiary">{message.from[0]?.address}</span>
        </p>
        <p className="text-[12px] break-words text-tertiary">
          {t('To: {people}', { people: everyone(message.to) })}
        </p>
        {message.cc.length > 0 && (
          <p className="text-[12px] break-words text-tertiary">
            {t('Cc: {people}', { people: everyone(message.cc) })}
          </p>
        )}
        <p className="flex flex-wrap items-center gap-x-2 text-[12px] text-tertiary">
          <span className="tabular-nums">{longDate(message.date)}</span>
          {account && accounts.length > 1 && (
            <span className="flex items-center gap-1.5">
              <AccountDot color={account.color} />
              {account.address}
            </span>
          )}
        </p>
      </header>
      {message.attachments.length > 0 && <Attachments scope={scope} message={message} />}
      {message.blockedImages > 0 && !open.images && (
        <div className="flex shrink-0 flex-wrap items-center gap-2 rounded-lg bg-surface-muted px-3 py-2">
          <p className="min-w-0 flex-1 text-[12.5px] text-secondary">
            {t('Remote images are hidden to protect your privacy.')}
          </p>
          <Button size="xs" variant="secondary" onClick={onShowImages}>
            {t('Show images')}
          </Button>
        </div>
      )}
      {message.truncated && (
        <p className="shrink-0 text-[12.5px] text-status-warning" role="status">
          {t('This message is longer than what is shown here.')}
        </p>
      )}
      <div className="min-h-60 flex-1">
        {message.html === null ? (
          <pre
            dir="auto"
            className="font-sans text-[15px] leading-relaxed break-words whitespace-pre-wrap text-primary"
          >
            {message.text}
          </pre>
        ) : (
          <MessageFrame html={message.html} images={open.images} />
        )}
      </div>
    </article>
  )
}
