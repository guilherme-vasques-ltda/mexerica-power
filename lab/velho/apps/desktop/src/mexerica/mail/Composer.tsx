// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { X } from 'lucide-react'
import { useState } from 'react'

import { ConfirmDialog } from '../../components/ConfirmDialog'
import { Button } from '../../components/ui/button'
import { IconButton } from '../../components/ui/icon-button'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { t } from '../../i18n'

import { ComposerAttachments } from './ComposerAttachments'
import { ComposerNotes, ComposerNotice } from './ComposerNotice'
import { describeMailError } from './errors'
import { MAIL_LIMITS } from '../../../shared/mexerica/mail-contract'
import { AccountDot } from './parts'
import { composerActions } from './use-composer-actions'
import { useDraft } from './use-draft'

import type { MailScope } from './client'
import type { MailAccount } from '../../../shared/mexerica/mail-contract'
import type { DraftFields } from './draft-fields'
import type { ComposerStart } from './use-draft'

const inputClass = `${fieldClass} h-8 min-w-0 flex-1 text-[13px]`

function Line({
  label,
  name,
  value,
  readOnly,
  onEdit,
}: {
  label: string
  name: keyof DraftFields
  value: string
  readOnly: boolean
  onEdit: (patch: Partial<DraftFields>) => void
}) {
  return (
    <label className="flex shrink-0 items-center gap-2">
      <span className="w-16 shrink-0 text-[12px] text-secondary">{label}</span>
      <input
        className={inputClass}
        name={name}
        dir="auto"
        autoComplete="off"
        maxLength={name === 'subject' ? MAIL_LIMITS.subjectChars : undefined}
        readOnly={readOnly}
        value={value}
        onChange={(event) => onEdit({ [name]: event.target.value.replace(/[\r\n\0]/gu, ' ') })}
      />
    </label>
  )
}

function From({
  accounts,
  accountId,
  disabled,
  onChange,
}: {
  accounts: MailAccount[]
  accountId: string
  disabled: boolean
  onChange: (accountId: string) => void
}) {
  return (
    <div className="flex shrink-0 items-center gap-2">
      <span className="w-16 shrink-0 text-[12px] text-secondary">{t('From|email')}</span>
      <AppSelect
        size="sm"
        className="min-w-0 flex-1"
        triggerClassName="w-full"
        ariaLabel={t('From|email')}
        value={accountId}
        disabled={disabled}
        options={accounts.map((account) => ({
          value: account.id,
          label: (
            <span className="flex items-center gap-2">
              <AccountDot color={account.color} />
              {account.address}
            </span>
          ),
        }))}
        onValueChange={onChange}
      />
    </div>
  )
}

export function Composer({
  scope,
  accounts,
  refusalFor,
  start,
  onClose,
  onFlush,
}: {
  scope: MailScope
  accounts: MailAccount[]
  /** Why nothing can be sent from an account, if it cannot. */
  refusalFor: (accountId: string) => string | undefined
  start: ComposerStart
  onClose: () => void
  onFlush: (saving: Promise<unknown>) => void
}) {
  const { session, snapshot } = useDraft(scope, start, onFlush)
  const { fields, draft, files, leftOut, busy, unconfirmed, dirty } = snapshot
  const refusal = refusalFor(fields.accountId)
  const [copies, setCopies] = useState(() => Boolean(fields.cc || fields.bcc))
  const [discarding, setDiscarding] = useState(false)
  const actions = composerActions(scope, session, onClose)
  const locked = busy === 'sending' || (draft !== null && draft.state !== 'draft')
  const leaving = busy === 'sending' || draft?.state === 'sending'
  const isReply = draft?.isReply ?? Boolean(start.prefill?.replyTo)
  const edit = (patch: Partial<DraftFields>) => session.edit(patch)
  const hasSomething = Boolean(draft) || dirty
  const hasRecipient = [fields.to, fields.cc, fields.bcc].some((value) => value.trim())
  const title = isReply ? t('Reply') : start.prefill?.forward ? t('Forward|email') : t('New email')
  let status = ''

  if (busy === 'saving') status = t('Saving…')
  else if (busy === 'attaching') status = t('Uploading…')
  else if (draft && !dirty && draft.state === 'draft') status = t('Draft saved')

  return (
    <section aria-label={title} className="flex min-h-0 flex-1 flex-col gap-2 overflow-y-auto p-4">
      <div className="flex shrink-0 items-center gap-2 pr-[calc(var(--dock-toggle-pad)-1rem)]">
        <h2 className="min-w-0 flex-1 truncate text-[15px] font-semibold text-primary">{title}</h2>
        <span className="text-[12px] text-tertiary" role="status">
          {status}
        </span>
        <IconButton label={t('Close')} icon={<X aria-hidden />} onClick={onClose} />
      </div>
      <ComposerNotice
        snapshot={snapshot}
        onReopen={() => void actions.reopen()}
        onRefresh={() => void actions.refresh()}
        onChecked={() => session.acknowledge()}
        onCopyFiles={() => void actions.copyFiles()}
      />
      <ComposerNotes
        notes={[
          start.note,
          leftOut.length > 0 &&
            t('These files did not fit and were left out: {files}', { files: leftOut.join(', ') }),
        ]}
      />
      <From
        accounts={accounts}
        accountId={fields.accountId}
        disabled={
          locked ||
          files !== null ||
          (isReply && accounts.some((item) => item.id === fields.accountId))
        }
        onChange={(accountId) => edit({ accountId })}
      />
      <Line label={t('To|email')} name="to" value={fields.to} readOnly={locked} onEdit={edit} />
      {copies ? (
        <>
          <Line label={t('Cc')} name="cc" value={fields.cc} readOnly={locked} onEdit={edit} />
          <Line label={t('Bcc')} name="bcc" value={fields.bcc} readOnly={locked} onEdit={edit} />
        </>
      ) : (
        <Button size="xs" variant="ghost" className="self-start" onClick={() => setCopies(true)}>
          {t('Add Cc and Bcc')}
        </Button>
      )}
      <Line
        label={t('Subject')}
        name="subject"
        value={fields.subject}
        readOnly={locked}
        onEdit={edit}
      />
      <textarea
        className={`${fieldClass} min-h-40 flex-1 resize-none py-2 text-[13px] leading-relaxed`}
        dir="auto"
        aria-label={t('Message|email')}
        maxLength={MAIL_LIMITS.bodyChars}
        readOnly={locked}
        value={fields.text}
        onChange={(event) => edit({ text: event.target.value })}
      />
      <ComposerAttachments
        attachments={draft?.attachments ?? []}
        disabled={locked || busy === 'attaching'}
        onAdd={(files) => void actions.attach(files)}
        onRemove={(id) => void actions.detach(id)}
      />
      {refusal && (
        <p className="shrink-0 text-[12.5px] text-status-warning" role="status">
          {describeMailError(refusal)}
        </p>
      )}
      <div className="flex shrink-0 items-center gap-2">
        {(!draft || draft.state === 'draft') && (
          <Button
            disabled={
              locked ||
              Boolean(refusal) ||
              busy === 'attaching' ||
              unconfirmed ||
              files !== null ||
              !hasRecipient
            }
            onClick={() => void actions.send()}
          >
            {busy === 'sending' ? t('Sending…') : t('Send')}
          </Button>
        )}
        <Button
          variant="ghost"
          className="ms-auto"
          disabled={leaving}
          onClick={() => (hasSomething ? setDiscarding(true) : onClose())}
        >
          {t('Discard draft')}
        </Button>
      </div>
      <ConfirmDialog
        open={discarding}
        destructive
        title={t('Discard this draft?')}
        description={t("The text and the files are deleted. You can't undo this.")}
        confirmLabel={t('Discard draft')}
        onClose={() => setDiscarding(false)}
        onConfirm={async () => {
          setDiscarding(false)
          await actions.discard()
        }}
      />
    </section>
  )
}
