// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Check, Circle } from 'lucide-react'

import { Button } from '../../components/ui/button'
import { textOf } from '../../components/channels/channelReply'
import { locale, t } from '../../i18n'

import { ago } from './connectionState'
import { plainText, receiptText } from './receiptState'
import { isExpected, roundTripSteps } from './roundTrip'
import { useNow } from './stateText'
import { useBridgeReceipts } from './useBridgeReceipts'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { BridgeReceipt } from '../../../shared/mexerica/bot-bridge-receipts'
import type { AgentPersistedMessage } from '../../api/agent-types'
import type { RoundTripStep, SentTest } from './roundTrip'

function stepText(kind: RoundTripStep['kind'], service: string) {
  switch (kind) {
    case 'notice':
      return t('{service} got the notice', { service })
    case 'visit':
      return t('{service} opened the conversation', { service })
    case 'pickup':
      return t('{service} took the question', { service })
    case 'reply':
      return t('The reply arrived')
  }
}

/** The time alone today, and with its day on any other. */
function clock(at: string, now: number) {
  const date = new Date(at)
  const today = date.toDateString() === new Date(now).toDateString()

  return date.toLocaleString(locale, {
    ...(!today && { day: 'numeric', month: 'short' }),
    hour: 'numeric',
    minute: '2-digit',
  })
}

/** What to expect or do now, for a question that has no reply yet. */
function nextText(receipt: BridgeReceipt, service: string, now: number) {
  const time = clock(receipt.expiresAt, now)

  switch (receipt.state) {
    case 'pending':
      return t(
        '{service} has until {time} to come for the question. If you don’t want to wait, open {service} and ask it to check Mexerica.',
        { service, time },
      )
    case 'claimed':
      return t('Wait for the reply until {time}.', { time })
    case 'recoverable':
      return t(
        '{service} took the question and has not replied. Open {service} and ask it to check Mexerica by {time}.',
        { service, time },
      )
    case 'expired':
      return receipt.fetchedAt
        ? t(
            '{service} took the question but did not reply by {time}. Test again, then open {service} and ask it to check Mexerica.',
            { service, time },
          )
        : t(
            '{service} did not come for the question by {time}. Test again, then open {service} and ask it to check Mexerica.',
            { service, time },
          )
    case 'answered':
    case 'canceled':
      return receiptText(receipt, service, now)
  }
}

/** One sent question: what its receipt proves, and what came back beside what was asked for. */
export function SentRoundTrip({
  teamId,
  userId,
  channel,
  bot,
  messages,
  sent,
  onAgain,
  onOpenConversation,
}: {
  teamId: string
  userId: string
  channel: string
  bot: BridgeLink
  messages: AgentPersistedMessage[]
  sent: SentTest
  onAgain: () => void
  onOpenConversation: () => void
}) {
  const now = useNow()
  const service = bot.name
  const { receipts, loading, failed, retry } = useBridgeReceipts(
    teamId,
    userId,
    channel,
    [{ id: `bridge-request-${sent.requestId}` }],
    { links: [bot], requestReceipts: true },
  )
  const receipt = receipts.get(sent.requestId)
  const answered = receipt?.state === 'answered'
  const open = receipt && ['pending', 'claimed', 'recoverable'].includes(receipt.state)
  const message = messages.find(({ id }) => id === `bridge-reply-${sent.requestId}`)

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
      <ol className="space-y-2" aria-live="polite">
        {roundTripSteps(bot, channel, receipt).map(({ kind, at }) => (
          <li key={kind} className="flex items-center gap-2">
            {at ? (
              <Check className="size-4 shrink-0 text-action-primary" aria-hidden />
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
      {receipt && !answered && <p>{nextText(receipt, service, now)}</p>}
      {answered && (
        <Outcome
          bot={bot}
          expected={sent.expected}
          reply={message && plainText(textOf(message)).trim()}
        />
      )}
      <div className="flex flex-wrap gap-2">
        <Button type="button" variant="secondary" size="sm" onClick={onOpenConversation}>
          {t('View conversation')}
        </Button>
        {!open && (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            disabled={!receipt && loading}
            onClick={onAgain}
          >
            {t('Test again')}
          </Button>
        )}
      </div>
    </>
  )
}

function Outcome({ bot, expected, reply }: { bot: BridgeLink; expected: string; reply?: string }) {
  const service = bot.name
  const different = reply !== undefined && !isExpected(reply, expected)

  return (
    <>
      {reply !== undefined && (
        <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1 rounded-md bg-surface-sunken px-3 py-2">
          <dt>{t('Expected reply')}</dt>
          <dd className="text-main">{expected}</dd>
          <dt>{t('Reply that arrived')}</dt>
          <dd className="line-clamp-3 break-words text-main">{reply}</dd>
        </dl>
      )}
      <p>
        {different
          ? t(
              'The reply arrived, but it is not the expected one. The connection works; {service} wrote something else.',
              { service },
            )
          : bot.bell
            ? t(
                'It worked this time. For {service} to come back by itself, its routine must be on.',
                { service },
              )
            : t(
                'It worked this time. For {service} to come back by itself, its schedule must be on.',
                { service },
              )}
      </p>
    </>
  )
}
