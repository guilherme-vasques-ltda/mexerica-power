// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Check, Circle } from 'lucide-react'
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { locale, t } from '../../i18n'

import { CitrusProgress } from './CitrusProgress'
import { ago } from './connectionState'
import { receiptText } from './receiptState'
import { keepSentTest, readSentTest, roundTripSteps } from './roundTrip'
import { useNow } from './stateText'
import { useBridgeReceipts } from './useBridgeReceipts'
import { bridgeCall } from './useExternalBots'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { RoundTripStep } from './roundTrip'

function sample() {
  const request = crypto.randomUUID()

  return {
    request,
    text: t('Reply with only: ORCHARD {n}', { n: 10 + (parseInt(request.slice(0, 8), 16) % 90) }),
  }
}

function stepText(kind: RoundTripStep['kind'], service: string) {
  switch (kind) {
    case 'notice':
      return t('{service} accepted the notice', { service })
    case 'visit':
      return t('{service} checked this conversation', { service })
    case 'pickup':
      return t('{service} picked up the question', { service })
    case 'reply':
      return t('Reply to this question saved')
  }
}

/** Optional: one sample question, followed by its own receipt until its own reply is saved. */
export function RoundTripTest({
  teamId,
  channel,
  bot,
  refresh,
  onOpenConversation,
}: {
  teamId: string
  channel: string
  bot: BridgeLink
  refresh: () => Promise<unknown>
  onOpenConversation: () => void
}) {
  const userId = useCurrentUser()?.id ?? ''
  const [sent, setSent] = useState(() => readSentTest(teamId, userId, bot.id))
  const [question, setQuestion] = useState(sample)
  const [busy, setBusy] = useState(false)
  const sending = useRef(false)

  async function send() {
    if (sending.current) return
    sending.current = true
    setBusy(true)
    try {
      const { id } = await bridgeCall<{ id: string }>(teamId, {
        kind: 'ask',
        id: bot.id,
        channel,
        ...question,
      })

      keepSentTest(teamId, userId, bot.id, id)
      await refresh()
      setSent(id)
      setQuestion(sample)
    } catch (error) {
      toast.apiError(t('Could not send the message'), error, {
        fallback: t('Check your connection and try again.'),
      })
    } finally {
      sending.current = false
      setBusy(false)
    }
  }

  return (
    <section className="space-y-3 text-[13px] text-secondary">
      <h2 className="text-[16px] font-semibold text-main">{t('Test a question and its reply')}</h2>
      {sent ? (
        <SentTest
          teamId={teamId}
          userId={userId}
          channel={channel}
          bot={bot}
          requestId={sent}
          onAgain={() => setSent(undefined)}
          onOpenConversation={onOpenConversation}
        />
      ) : (
        <>
          <p>
            {t(
              'If you like, send this sample question to the conversation and follow it until the reply is saved.',
            )}
          </p>
          <p className="rounded-md bg-surface-sunken px-3 py-2 text-main">{question.text}</p>
          <Button
            type="button"
            variant="secondary"
            size="sm"
            disabled={busy}
            onClick={() => void send()}
          >
            {busy ? t('Sending…') : t('Send question')}
          </Button>
        </>
      )}
    </section>
  )
}

function SentTest({
  teamId,
  userId,
  channel,
  bot,
  requestId,
  onAgain,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  channel: string
  bot: BridgeLink
  requestId: string
  onAgain: () => void
  onOpenConversation: () => void
}) {
  const now = useNow()
  const service = bot.name
  const { receipts, failed, retry } = useBridgeReceipts(
    teamId,
    userId,
    channel,
    [{ id: `bridge-request-${requestId}` }],
    { links: [bot], requestReceipts: true },
  )
  const receipt = receipts.get(requestId)
  const steps = roundTripSteps(bot, channel, receipt)
  const done = steps.filter((step) => step.at).length
  const answered = receipt?.state === 'answered'
  const stopped = receipt?.state === 'expired' || receipt?.state === 'canceled'
  const open = receipt && !answered && !stopped

  if (failed && !receipt)
    return (
      <div className="flex flex-wrap items-center gap-2">
        <p>{t('Could not load the result of the test.')}</p>
        <Button type="button" variant="secondary" size="sm" onClick={retry}>
          {t('Try again')}
        </Button>
      </div>
    )

  return (
    <>
      <p className="flex items-center gap-2 text-main" role="status">
        <CitrusProgress done={done} total={steps.length} />
        {t('{done} of {total}', { done, total: steps.length })}
      </p>
      <ol className="space-y-2">
        {steps.map(({ kind, at }) => (
          <li key={kind} className="flex items-center gap-2">
            {at ? (
              <Check className="size-4 shrink-0 text-status-success" aria-hidden />
            ) : (
              <Circle className="size-4 shrink-0 text-tertiary" aria-hidden />
            )}
            <span className={at ? 'text-main' : undefined}>{stepText(kind, service)}</span>
            <span className="ms-auto shrink-0 text-[12px] text-tertiary">
              {at ? ago(at, now, locale) : t('Not yet')}
            </span>
          </li>
        ))}
      </ol>
      {receipt && (stopped || receipt.state === 'recoverable') && (
        <p className="text-status-warning">{receiptText(receipt, service, now)}</p>
      )}
      {answered ? (
        <p>
          {t(
            'The reply to this question arrived. This does not confirm that {service} will check in again by itself.',
            { service },
          )}
        </p>
      ) : (
        !stopped &&
        receipt?.state !== 'claimed' && (
          <p>{t('Ask for a check-in in {service} or wait for its next visit.', { service })}</p>
        )
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onOpenConversation}>
          {t('View conversation')}
        </Button>
        {!open && (
          <Button type="button" variant="ghost" size="sm" onClick={onAgain}>
            {t('Test again')}
          </Button>
        )}
      </div>
    </>
  )
}
