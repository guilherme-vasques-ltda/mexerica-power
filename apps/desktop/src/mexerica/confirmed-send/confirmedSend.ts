// A message sent from outside the conversation it goes to, as the person's own.
// `agentStart` answers before anything is sent: only the stream's own events say what happened.
import { getAgentLocale } from '../../components/agent/panel/textUtils.ts'
import { t } from '../../i18n/index.ts'
import { localizedServerError } from '../serverErrors.ts'

type StreamEvent = {
  type?: string
  error?: unknown
  message?: unknown
  data?: { type?: string; phase?: string }
}

/** Nobody can tell whether the message got there: sending it again could do the work twice. */
export class SendUnconfirmed extends Error {}

/** The server answered in place of a run, and stored nothing. */
class SendRefused extends Error {
  readonly event: StreamEvent

  constructor(event: StreamEvent) {
    super(`Not sent: ${String(event.type)}`)
    this.event = event
  }
}

/** A run opens with these before the server has stored anything (as in useSidechat.tsx). */
const opensRun = ({ type, data }: StreamEvent) =>
  type === 'sse' &&
  (data?.type === 'atlas-turn-start' ||
    (data?.type === 'phase' && data.phase === 'request-accepted'))

// What the server answers in place of a run, before it stores the message.
const REFUSED = new Set([
  'agent-setup-required',
  'computer-wait-offer',
  'conversation-busy',
  'error',
  'runtime-not-ready',
  'topic-send-refused',
])

function notSent(event: StreamEvent, opened: boolean): Error {
  const { type, error } = event

  // Named as every request that outlived its account, so that nothing is shown.
  if (type === 'aborted' || (type === 'error' && error === 'Not signed in'))
    return new Error('AccountChangedError')
  // Once a run opened, only this one says that nothing was stored.
  if (type === 'topic-send-refused' || (!opened && REFUSED.has(type ?? '')))
    return new SendRefused(event)

  return new SendUnconfirmed(`Send unconfirmed: ${String(type)}`)
}

/** Resolves when the stream confirms admission, including a queued send. */
export function waitForConfirmedSend(
  streamId: string,
  dispatch: () => Promise<unknown>,
  confirms?: (type: string | undefined) => boolean,
): Promise<void> {
  return new Promise((resolve, reject) => {
    let opened = false
    // Every stream ends with an `end` event, so the listener never stays open.
    const stop = window.api.onAgentEvent(({ streamId: id, event }) => {
      const received = event as StreamEvent

      // `reset-partial`: the app is trying the same send again.
      if (id !== streamId || received.type === 'reset-partial') return
      if (opensRun(received)) {
        opened = true

        return
      }
      if (received.type === 'sse' && confirms && !confirms(received.data?.type)) return
      stop()
      if (received.type === 'queued' || received.type === 'sse') resolve()
      else reject(notSent(received, opened))
    })

    dispatch().catch((error: unknown) => {
      stop()
      reject(error instanceof Error ? error : new Error(String(error)))
    })
  })
}

/** Sends a new message or an answer to a question. */
export function confirmedSend(
  teamId: string,
  sessionId: string,
  text: string,
  decisionReplyTo?: string,
): Promise<void> {
  const streamId = crypto.randomUUID()

  return waitForConfirmedSend(streamId, () =>
    window.api.agentStart({
      streamId,
      sessionId,
      teamId,
      locale: getAgentLocale(),
      ...(decisionReplyTo && { decisionReplyTo }),
      messages: [{ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
    }),
  )
}

export const unconfirmedText = () => t('Could not confirm what happened to this message.')

/** Why it was refused, in the person's words: never the diagnostics the app keeps with an error. */
function refusal({ type, error, message }: StreamEvent): string {
  // Its own message comes in English, whatever the app's language.
  if (type === 'agent-setup-required')
    return t('Sign in again on its computer, or switch this Bot to another runtime.')
  if (type === 'runtime-not-ready') return t("The runtime isn't ready yet")
  if (type === 'computer-wait-offer') return localizedServerError('runtime_offline', '')
  if (type !== 'error')
    return (typeof message === 'string' && message) || localizedServerError('request_failed', '')
  // formatAgentHttpError's first two lines, or a sentence of the app's own.
  const [first, second] = String(error).split('\n')
  const http = /^Agent chat request failed(?: with (\S+))? \(/.exec(first)

  if (!http) return first
  const known = second && !/^(?:requestId|context)=/.test(second) ? second : ''

  return localizedServerError(http[1], known) || localizedServerError('request_failed', '')
}

/** What to say on the card of a question whose reply did not go through. */
export function replyFailure(error: unknown): string {
  if (error instanceof SendUnconfirmed) return unconfirmedText()
  if (error instanceof SendRefused) return refusal(error.event)
  if (error instanceof Error && error.message === 'AccountChangedError')
    return localizedServerError('unauthorized', '')

  return localizedServerError('request_failed', '')
}
