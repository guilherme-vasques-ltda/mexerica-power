// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { useRef, useState } from 'react'

import { Button } from '../../components/ui/button'
import { toast } from '../../components/ui/toast'
import { useCurrentUser } from '../../hooks/useCurrentUser'
import { t } from '../../i18n'

import { keepSentTest, readSentTest } from './roundTrip'
import { SentRoundTrip } from './SentRoundTrip'
import { bridgeCall } from './useExternalBots'

import type { BridgeLink } from '../../../shared/mexerica/bot-bridge'
import type { AgentPersistedMessage } from '../../api/agent-types'

function sample() {
  const request = crypto.randomUUID()
  const expected = t('ORCHARD {n}', { n: 10 + (parseInt(request.slice(0, 8), 16) % 90) })

  return { request, expected, text: t('Reply with only: {answer}', { answer: expected }) }
}

/** Optional: one sample question, followed by its own receipt until its own reply arrives. */
export function RoundTripTest({
  teamId,
  channel,
  bot,
  messages,
  refresh,
  onOpenConversation,
}: {
  teamId: string
  channel: string
  bot: BridgeLink
  /** The conversation's messages, to show the reply that arrived. */
  messages: AgentPersistedMessage[]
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
    const { request, expected, text } = question

    try {
      const { id } = await bridgeCall<{ id: string }>(teamId, {
        kind: 'ask',
        id: bot.id,
        channel,
        request,
        text,
      })
      const test = { requestId: id, expected }

      keepSentTest(teamId, userId, bot.id, test)
      await refresh()
      setSent(test)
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
        <SentRoundTrip
          teamId={teamId}
          userId={userId}
          channel={channel}
          bot={bot}
          messages={messages}
          sent={sent}
          onAgain={() => setSent(undefined)}
          onOpenConversation={onOpenConversation}
        />
      ) : (
        <>
          <p>{t('If you like, send this sample question and see the reply arrive.')}</p>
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
