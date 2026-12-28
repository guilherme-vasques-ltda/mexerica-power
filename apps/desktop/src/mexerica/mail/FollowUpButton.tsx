import { useState } from 'react'

import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { mailClient } from './client'
import { mailError, mailErrorCode } from './errors'
import { modeLabel } from './follow-up-label'
import { mailKeys } from './keys'

import type { MailScope } from './client'
import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard, Mode } from '../../../shared/mexerica/mail-follow-ups'

type Props = {
  scope: MailScope
  address: string
  message: Message
  current?: FollowUpCard
  onClose?: () => void
}

function localDate(iso: string) {
  const date = new Date(iso)

  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 16)
}

export function FollowUpButton(props: Props) {
  const { message, address } = props
  const [open, setOpen] = useState(false)
  const sender = message.from[0]?.address.toLowerCase()
  const recipient = message.to[0]?.address.toLowerCase()

  if (
    !sender ||
    !recipient ||
    sender === recipient ||
    message.cc.length ||
    message.from.length !== 1 ||
    message.to.length !== 1 ||
    (sender !== address && recipient !== address)
  )
    return null

  return (
    <>
      <Button size="sm" className="self-start" variant="secondary" onClick={() => setOpen(true)}>
        {props.current ? t('Edit') : t('Reminder')}
      </Button>
      {open && (
        <Schedule
          {...props}
          mine={sender !== address}
          peer={sender === address ? recipient : sender}
          close={() => {
            setOpen(false)
            props.onClose?.()
          }}
        />
      )}
    </>
  )
}

function Schedule({
  scope,
  message,
  address,
  mine,
  peer,
  current,
  close,
}: Props & { mine: boolean; peer: string; close: () => void }) {
  const numbers = message.subject.split(/\D+/u).filter((value) => value && value.length <= 16)
  const [reference, setReference] = useState(
    current?.reference ?? (numbers.length === 1 ? numbers[0] : '') ?? '',
  )
  const [mode, setMode] = useState<Mode>(current?.mode ?? (mine ? 'mine' : 'reply'))
  const [date, setDate] = useState(current ? localDate(current.dueAt) : '')
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const at = new Date(date)
  const valid = at.getTime() > openedAt && localDate(at.toISOString()) === date
  const enabled = valid && agree && !busy && (mode !== 'approval' || numbers.includes(reference))
  const save = async () => {
    if (!enabled) return
    setBusy(true)
    try {
      await mailClient(scope).changeReminder({
        action: 'save',
        accountId: message.accountId,
        messageId: message.id,
        peer,
        mode,
        version: current?.version,
        dueAt: at.toISOString(),
        timeZone,
        sentConsent: true,
        ...(mode === 'approval' ? { reference } : {}),
      })
      await queryClient.invalidateQueries({ queryKey: mailKeys.reminders(scope) })
      toast.success(t('Saved'))
      close()
    } catch (error) {
      if (mailErrorCode(error) === 'mail_sign_in_access')
        toast.error(t("Turn on Email in Berga's notices first."))
      else mailError(t('Could not save'), error)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Modal
      open
      title={t('Reminder')}
      onClose={busy ? undefined : close}
      footer={
        <ModalFooter>
          <Button disabled={!enabled} onClick={() => void save()}>
            {t('Save')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3">
        <div className="break-words">
          <div className="font-medium text-primary" dir="auto">
            {message.subject}
          </div>
          <div>
            {t('Account')} · <bdi>{address}</bdi>
          </div>
          <div>
            {mine ? t('From') : t('To')} · <bdi>{peer}</bdi>
          </div>
        </div>
        {mine ? (
          <p>{modeLabel('mine')}</p>
        ) : (
          <div className="flex flex-wrap gap-1">
            {(['reply', 'approval'] as const).map((value) => (
              <Button
                key={value}
                size="sm"
                variant={value === mode ? 'secondary' : 'ghost'}
                aria-pressed={value === mode}
                disabled={value === 'approval' && !numbers.length}
                onClick={() => setMode(value)}
              >
                {modeLabel(value)}
              </Button>
            ))}
          </div>
        )}
        {mode === 'approval' && (
          <label className="block">
            {t('Reference')} · {t('Subject')}
            <input
              className={`${fieldClass} h-9`}
              type="text"
              inputMode="numeric"
              maxLength={16}
              value={reference}
              onChange={(e) => setReference(e.target.value)}
              aria-invalid={!numbers.includes(reference)}
            />
          </label>
        )}
        <label className="block">
          {t('Deadline')} · <bdi>{timeZone}</bdi>
          <input
            className={`${fieldClass} h-9`}
            type="datetime-local"
            value={date}
            aria-invalid={!!date && !valid}
            onChange={(e) => setDate(e.target.value)}
          />
        </label>
        {valid && (
          <p className="text-xs">
            {t('Reminder')} ·{' '}
            {new Date(
              mine ? Math.max(openedAt, at.getTime() - 3600000) : at.getTime(),
            ).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'long' })}
          </p>
        )}
        <label className="flex items-start gap-2">
          <Checkbox checked={agree} onCheckedChange={setAgree} />
          {t('Let Berga check this conversation, including Sent. Nothing will be sent.')}
        </label>
      </ModalBody>
    </Modal>
  )
}
