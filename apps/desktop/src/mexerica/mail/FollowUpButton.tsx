import { useState } from 'react'

import {
  localDateTime,
  localInstants,
} from '../../../../../packages/notice-rule/src/local-date-time.ts'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { AppSelect } from '../../components/ui/select'
import { toast } from '../../components/ui/toast'
import { t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { mailClient } from './client'
import { mailError, mailErrorCode } from './errors'
import { modeLabel } from './follow-up-label'
import { followUpPeer } from './follow-up-peer'
import { mailKeys } from './keys'

import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard, FollowUpIntent, Mode } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'

type Props = {
  scope: MailScope
  address: string
  message: Message
  current?: FollowUpCard
  managed?: boolean
  reviewedCheck?: string
  onClose?: () => void
}

export function FollowUpButton(props: Props) {
  const { message, address } = props
  const [open, setOpen] = useState(false)
  const peer = followUpPeer(message, address)

  if (!peer) return null

  return (
    <>
      <Button size="sm" className="self-start" variant="secondary" onClick={() => setOpen(true)}>
        {props.current ? t('Edit') : t('Reminder')}
      </Button>
      {open && (
        <Schedule
          {...props}
          {...peer}
          close={() => {
            setOpen(false)
            props.onClose?.()
          }}
        />
      )}
    </>
  )
}

export function Schedule({
  scope,
  message,
  address,
  mine,
  peer,
  current,
  intent,
  managed,
  reviewedCheck,
  close,
  back,
}: Props & {
  mine: boolean
  peer: string
  close: () => void
  back?: () => void
  intent?: Extract<FollowUpIntent, { action: 'prepare' }>
  managed?: boolean
}) {
  const numbers = message.subject.split(/\D+/u).filter((value) => value && value.length <= 16)
  const clock = Intl.DateTimeFormat().resolvedOptions().timeZone
  const [timeZone, setTimeZone] = useState(() => {
    const zone = current?.timeZone ?? intent?.timeZone ?? clock

    try {
      return new Intl.DateTimeFormat('en-US', { timeZone: zone }).resolvedOptions().timeZone
    } catch {
      return clock
    }
  })
  const [ambiguity, setAmbiguity] = useState('')
  const [reference, setReference] = useState(
    current?.reference ?? intent?.reference ?? (numbers.length === 1 ? numbers[0] : '') ?? '',
  )
  const proposedMode = intent?.mode === 'approval' ? 'approval' : 'reply'
  const [mode, setMode] = useState<Mode>(mine ? 'mine' : (current?.mode ?? proposedMode))
  const [date, setDate] = useState(
    current ? localDateTime(new Date(current.dueAt), timeZone) : (intent?.localTime ?? ''),
  )
  const [agree, setAgree] = useState(false)
  const [busy, setBusy] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const instants = localInstants(date, timeZone)
  const at = instants.length === 1 ? instants[0] : instants.find((instant) => instant === ambiguity)
  const due = at === undefined ? Number.NaN : Date.parse(at)
  const valid = due > openedAt
  const zones = [...new Set([timeZone, clock, 'UTC', ...Intl.supportedValuesOf('timeZone')])]
  const available = managed ?? true
  const enabled = valid && agree && !busy && (mode !== 'approval' || numbers.includes(reference))
  const save = async () => {
    if (!enabled || !at) return
    setBusy(true)
    try {
      await mailClient(scope).changeReminder({
        action: 'save',
        accountId: message.accountId,
        messageId: message.id,
        peer,
        mode,
        version: current?.version,
        dueAt: at,
        ...(available ? { localTime: date, reviewedCheck } : {}),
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
          {back && (
            <Button variant="secondary" disabled={busy} onClick={back}>
              {t('Back')}
            </Button>
          )}
          <Button disabled={!enabled} onClick={() => void save()}>
            {t('Confirm')}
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
                disabled={value === 'approval' && !numbers.length && mode !== 'approval'}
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
            aria-invalid={Boolean(date) && !valid}
            onChange={(e) => {
              setDate(e.target.value)
              setAmbiguity('')
            }}
          />
        </label>
        <AppSelect
          ariaLabel={t('Time zone')}
          value={timeZone}
          onValueChange={(zone) => {
            setTimeZone(zone)
            setAmbiguity('')
          }}
          options={zones.map((zone) => ({ value: zone, label: <bdi>{zone}</bdi> }))}
        />
        {Boolean(date) && !instants.length && <p>{t('Choose a valid local time.')}</p>}
        {instants.length > 1 && (
          <AppSelect
            ariaLabel={t('Choose the exact time')}
            value={ambiguity}
            onValueChange={setAmbiguity}
            options={instants.map((instant) => ({ value: instant, label: <bdi>{instant}</bdi> }))}
          />
        )}
        {valid && (
          <p className="text-xs">
            {t('Reminder')} ·{' '}
            {new Date(mine ? Math.max(openedAt, due - 3600000) : due).toLocaleString(undefined, {
              timeZone,
              dateStyle: 'medium',
              timeStyle: 'long',
            })}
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
