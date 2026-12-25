// The delivery summary (MEP-1297): the newest walkthrough of a conversation opens in its page;
// with none, a short translated request goes to the Bot through the app's own message path.
import { getAgentLocale } from '../../../components/agent/panel/textUtils.ts'
import { t } from '../../../i18n/index.ts'
import { conversationProjectId } from '../../projects/sidebar.ts'

import type { DeliverableSummary } from './contract.ts'

const timeOf = (iso: string) => {
  const value = Date.parse(iso)

  return Number.isNaN(value) ? 0 : value
}

/** The newest walkthrough of one conversation, by creation time, then by last update. */
export function newestWalkthrough(
  items: readonly DeliverableSummary[],
  sessionId: string,
): DeliverableSummary | undefined {
  return items
    .filter((item) => item.kind === 'walkthrough' && item.source.sessionId === sessionId)
    .toSorted(
      (a, b) =>
        timeOf(b.createdAt) - timeOf(a.createdAt) ||
        timeOf(b.updatedAt) - timeOf(a.updatedAt) ||
        b.id.localeCompare(a.id),
    )[0]
}

/** Whether a Bot runtime gets the project tools: one runs the conversation and it is not the
 *  included AI, which only chats. */
export const runtimeHasProjectTools = (agentRuntime: unknown): boolean =>
  typeof agentRuntime === 'string' && agentRuntime !== '' && agentRuntime !== 'mexerica-engine'

/** Whether the conversation's Bot has the deliverables tool: it runs in its project on a Bot
 *  runtime with project tools. */
export function conversationCanAskDeliverables(
  conversation: object | null | undefined,
  projectId: string,
): boolean {
  if (!conversation) return false
  const row = conversation as { agentRuntime?: unknown; kind?: unknown }

  if (row.kind === 'channel' || !runtimeHasProjectTools(row.agentRuntime)) return false

  return conversationProjectId(conversation) === projectId
}

/** The short request the conversation's Bot receives when the person asks for a summary. */
export const deliverySummaryRequest = () =>
  t("Create the walkthrough of what changed in this delivery, in the project's Deliverables area.")

type StreamEvent = { type?: string; error?: unknown; data?: { type?: string; phase?: string } }

/** Nobody can tell whether the message got there: sending it again could do the work twice. */
class SendUnconfirmed extends Error {}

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

function notSent({ type, error }: StreamEvent, opened: boolean): Error {
  // Named as every request that outlived its account, so that nothing is shown.
  if (type === 'aborted' || (type === 'error' && error === 'Not signed in'))
    return new Error('AccountChangedError')
  // Once a run opened, only this one says that nothing was stored.
  if (type === 'topic-send-refused' || (!opened && REFUSED.has(type ?? '')))
    return new Error(`Not sent: ${String(type)}`)

  return new SendUnconfirmed(`Send unconfirmed: ${String(type)}`)
}

// Requests still without an outcome. Leaving the page does not cancel one, so the same request
// from a page opened again waits for it instead of going twice.
const waiting = new Map<string, Promise<void>>()

/**
 * Sends a request as the person's own message in the conversation, as the chat does. Resolves
 * once the server has it; rejects when it does not, or nobody can tell: see `sendFailure`.
 */
export function sendToBot(teamId: string, sessionId: string, text: string): Promise<void> {
  const key = JSON.stringify([teamId, sessionId, text])
  const running = waiting.get(key)

  if (running) return running
  const sent = send(teamId, sessionId, text).finally(() => waiting.delete(key))

  waiting.set(key, sent)

  return sent
}

function send(teamId: string, sessionId: string, text: string): Promise<void> {
  // `agentStart` answers before anything is sent: only the stream's own events say what happened.
  const streamId = crypto.randomUUID()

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
      stop()
      if (received.type === 'queued' || received.type === 'sse') resolve()
      else reject(notSent(received, opened))
    })

    window.api
      .agentStart({
        streamId,
        sessionId,
        teamId,
        locale: getAgentLocale(),
        messages: [{ id: crypto.randomUUID(), role: 'user', parts: [{ type: 'text', text }] }],
      })
      .catch((error: unknown) => {
        stop()
        reject(error instanceof Error ? error : new Error(String(error)))
      })
  })
}

/** What to say about a request that did not go through: `title` only when it surely did not. */
export const sendFailure = (error: unknown, title: string) =>
  error instanceof SendUnconfirmed ? t('Could not confirm what happened to this message.') : title

export const requestDeliverySummary = (teamId: string, sessionId: string) =>
  sendToBot(teamId, sessionId, deliverySummaryRequest())
