import { Clock3, LoaderCircle, Mail } from 'lucide-react'
import { useState } from 'react'

import {
  localDateTime,
  localInstants,
} from '../../../../../packages/notice-rule/src/local-date-time.ts'
import { Modal } from '../../components/Modal'
import { Button } from '../../components/ui/button'
import { Checkbox } from '../../components/ui/checkbox'
import { fieldClass } from '../../components/ui/input-group'
import { toast } from '../../components/ui/toast'
import { locale, t } from '../../i18n'
import { queryClient } from '../../lib/query/client'
import { ModalBody, ModalFooter } from '../dialog/ModalLayout'

import { mailClient } from './client'
import { mailError, mailErrorCode } from './errors'
import { modeLabel } from './follow-up-label'
import { FollowUpDeadline } from './FollowUpDeadline'
import { stockTermsFrom } from './follow-up-stock-terms'
import { FollowUpStockFields } from './FollowUpStockFields'
import { FollowUpDecisionPicker } from './FollowUpDecisionPicker'
import { mailKeys } from './keys'
import { useMailState } from './queries'

import type { DecisionLink } from '../../../shared/mexerica/project-decisions'
import type { Message } from '../../../shared/mexerica/mail-contract'
import type { FollowUpCard, FollowUpIntent, Mode } from '../../../shared/mexerica/mail-follow-ups'
import type { MailScope } from './client'
import type { StockFields } from './follow-up-stock-terms'

export type FollowUpProps = {
  scope: MailScope
  address: string
  message: Message
  current?: FollowUpCard
  managed?: boolean
  reviewedCheck?: string
  onClose?: () => void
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
}: FollowUpProps & {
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
  const mail = useMailState(scope, managed === true && mine)
  const canLinkDecision =
    managed === true &&
    (mode === 'reply' || (mode === 'mine' && mail.data?.mail.ownReplyDecisionLinks === true))
  const [date, setDate] = useState(
    current ? localDateTime(new Date(current.dueAt), timeZone) : (intent?.localTime ?? ''),
  )
  const [linkedDecision, setLinkedDecision] = useState<DecisionLink | null>()
  const [linkIncomplete, setLinkIncomplete] = useState(false)
  const [consent, setConsent] = useState('')
  const [stockFields, setStockFields] = useState<StockFields | null>()
  const [recordingStock, setRecordingStock] = useState(false)
  const [busy, setBusy] = useState(false)
  const [openedAt] = useState(() => Date.now())
  const instants = localInstants(date, timeZone)
  const at = instants.length === 1 ? instants[0] : instants.find((instant) => instant === ambiguity)
  const due = at === undefined ? Number.NaN : Date.parse(at)
  const valid = due > openedAt
  const zones = [...new Set([timeZone, clock, 'UTC', ...Intl.supportedValuesOf('timeZone')])]
  const available = managed === true
  const identity = [scope.userId, scope.teamId, message.accountId, address, message.id, peer]
  const schedule = [mode, reference, at, timeZone, available, current?.version, reviewedCheck]
  const decision = linkedDecision === undefined ? current?.linkedDecision : linkedDecision
  const canTrackStock = mine && managed === true && mail.data?.mail.followUpStock === true
  const stockCondition = stockFields && stockTermsFrom(stockFields, timeZone, openedAt)
  const stockIncomplete = canTrackStock && Boolean(stockFields && !stockCondition)
  const terms = JSON.stringify([identity, schedule, decision, linkIncomplete, stockCondition])
  const agree = consent === terms
  const enabled =
    valid &&
    agree &&
    !busy &&
    !recordingStock &&
    !stockIncomplete &&
    (!canLinkDecision || !linkIncomplete) &&
    (mode !== 'approval' || numbers.includes(reference))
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
        ...(canLinkDecision && linkedDecision !== undefined
          ? { decisionLink: linkedDecision }
          : {}),
        ...(mode === 'approval' ? { reference } : {}),
        ...(canTrackStock && stockCondition !== undefined ? { stockCondition } : {}),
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
          <Button disabled={!enabled} focusableWhenDisabled={busy} onClick={() => void save()}>
            {busy && <LoaderCircle aria-hidden className="size-4 motion-safe:animate-spin" />}
            {t('Confirm')}
          </Button>
        </ModalFooter>
      }
    >
      <ModalBody className="space-y-3">
        <div className="flex items-start gap-2.5 rounded-xl border border-line-control bg-surface-raised p-3">
          <span className="grid size-8 shrink-0 place-items-center rounded-lg bg-state-selected text-link">
            <Mail aria-hidden className="size-[17px]" />
          </span>
          <div className="min-w-0 space-y-1 text-xs text-secondary [overflow-wrap:anywhere]">
            <p className="text-[14px] font-semibold text-primary" dir="auto">
              {message.subject}
            </p>
            <p>
              {t('Account')} · <bdi>{address}</bdi>
            </p>
            <p>
              {mine ? t('From') : t('To')} · <bdi>{peer}</bdi>
            </p>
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
                className={
                  value === mode
                    ? 'bg-state-selected text-link enabled:hover:bg-state-selected'
                    : undefined
                }
                disabled={value === 'approval' && !numbers.length && mode !== 'approval'}
                onClick={() => {
                  setMode(value)
                  if (value !== mode) setLinkIncomplete(false)
                }}
              >
                {modeLabel(value)}
              </Button>
            ))}
          </div>
        )}
        {canLinkDecision && (
          <FollowUpDecisionPicker
            scope={scope}
            current={
              linkedDecision === undefined ? current?.linkedDecision : (linkedDecision ?? undefined)
            }
            onChange={(value, incomplete) => {
              setLinkIncomplete(incomplete)
              setLinkedDecision(value)
            }}
          />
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
        <FollowUpDeadline
          {...{
            date,
            valid,
            setDate,
            ambiguity,
            setAmbiguity,
            timeZone,
            zones,
            setTimeZone,
            instants,
          }}
        />
        {canTrackStock && (
          <FollowUpStockFields
            scope={scope}
            current={current}
            zone={timeZone}
            fields={stockFields}
            record={recordingStock}
            busy={busy}
            openedAt={openedAt}
            onChange={setStockFields}
            onRecord={setRecordingStock}
          />
        )}
        {valid && (
          <p className="flex items-start gap-2 rounded-lg bg-surface-canvas p-2 text-xs text-secondary">
            <Clock3 aria-hidden className="size-3.5 shrink-0 text-diff-added" />
            <span>
              {t('Next check')} ·{' '}
              <bdi className="font-medium tabular-nums text-primary">
                {new Date(mine ? Math.max(openedAt, due - 3600000) : due).toLocaleString(locale, {
                  timeZone,
                  dateStyle: 'medium',
                  timeStyle: 'long',
                })}
              </bdi>
            </span>
          </p>
        )}
        <p role="status" className="text-xs text-secondary">
          {available
            ? t(
                'Berga checks even with the app closed, then about every 15 minutes while pending. Focus, quiet hours and Do not disturb pause checks.',
              )
            : t('Keep the Control tower or your private Berga chat open for checks.')}
        </p>
        <label className="flex cursor-pointer items-start gap-2 rounded-lg border border-line-control p-3 text-[13px] leading-snug text-secondary transition-colors duration-150 focus-within:border-line-focus hover:bg-state-hover motion-reduce:transition-none">
          <Checkbox
            checked={agree}
            disabled={!valid || busy || linkIncomplete || stockIncomplete || recordingStock}
            onCheckedChange={(checked) => setConsent(checked ? terms : '')}
            className="shrink-0"
          />
          {t('Let Berga check this conversation, including Sent. Nothing will be sent.')}
        </label>
      </ModalBody>
    </Modal>
  )
}
