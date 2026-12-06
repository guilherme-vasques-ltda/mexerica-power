import { randomUUID } from 'node:crypto'

import { getConversationWithMessages } from '@/lib/agent/db'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { requeuePendingAtHead } from '@/lib/agent/pending-queue'
import { activeRunForSession, conversationTurnInFlight } from '@/lib/agent/run-admission'
import {
  findPreviewWaitByRef,
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { signNuphosToken } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { partsToText, persistedMessageToUiMessage } from '@/routes/mcp/transcript'

import type { UIMessage } from 'ai'

/**
 * How the server reaches the conversation and its Bot during a call, without the app: the same
 * reads, waits and turns the chat and `nuphos_ask` use. Small and injected, so tests use a double.
 */

/** A card waiting in the conversation, with its tool's name and input read on the server. */
export type CardFacts = {
  waitId: string
  toolCallId: string
  approvalId: string
  toolName: string
  input: unknown
}

/** How many cards wait and their wait ids, and the one card when only it waits and is known. */
export type Waiting = { count: number; ids: string[]; card: CardFacts | null }

/**
 * A message the chat took, by the id it was created with. `done` settles when the turn it started
 * is over; a message handed to a turn already running has none.
 */
export type Sent = { id: string; done?: Promise<void> }

export type ChatBridge = {
  working: () => Promise<boolean>
  waiting: () => Promise<Waiting>
  /** The wait still pending for this tool call now, or null. */
  find: (
    toolCallId: string,
  ) => Promise<{ waitId: string; userId: string; sessionId: string } | null>
  /** Allows that one wait once; false when another decision won or it expired. */
  allowOnce: (waitId: string) => Promise<boolean>
  /** Null when the chat did not take the message. */
  send: (text: string) => Promise<Sent | null>
  /**
   * What the Bot answered to that one message: the Bot's text right after it and before anyone
   * else's next message. Null when there is none; never another turn's answer.
   */
  reply: (messageId: string) => Promise<string | null>
}

/** The answer is looked for among this many latest messages. */
const REPLY_TAIL = 30
const TOKEN_SECONDS = 60 * 60 * 8
const VOICE_SOURCE = 'mexerica.voice'

/**
 * The bridge, checked again before every read and every write: the sign-in must still be live, and
 * the person still in the team, owning the conversation and able to write in it. When that is
 * gone, nothing is read or sent, and `lost` ends the call. Checks asked at once share one look.
 */
export function guarded(
  bridge: ChatBridge,
  mayUse: () => Promise<boolean>,
  lost: () => void,
): ChatBridge {
  let looking: Promise<boolean> | undefined
  const check = () => {
    looking ??= mayUse()
      .catch(() => false)
      .finally(() => {
        looking = undefined
      })

    return looking
  }
  const checked =
    <T extends unknown[], R>(act: (...args: T) => Promise<R>, otherwise: R) =>
    async (...args: T) => {
      if (await check()) return act(...args)
      lost()

      return otherwise
    }

  return {
    working: checked(bridge.working, false),
    waiting: checked(bridge.waiting, { count: 0, ids: [], card: null }),
    find: checked(bridge.find, null),
    allowOnce: checked(bridge.allowOnce, false),
    send: checked(bridge.send, null),
    reply: checked(bridge.reply, null),
  }
}

/** The real bridge for one person's own conversation, checked when the call opened. */
export function conversationBridge(call: {
  userId: string
  sessionId: string
  teamId?: string
}): ChatBridge {
  const { userId, sessionId, teamId } = call
  const history = async (tail?: number) =>
    (await getConversationWithMessages(sessionId, userId, teamId, { tail }))?.messages ?? []

  return {
    working: async () =>
      conversationTurnInFlight(sessionId) ||
      (await activeRunForSession(userId, sessionId)) !== null,
    /**
     * An agent's permission wait keeps only its call id, not the request's own tool and input,
     * and the turn's frames can change after the card is shown: no card is known on the server,
     * so voice allows nothing and the app shows it.
     */
    waiting: async () => {
      const ids = (await listPendingPreviewWaits(userId, sessionId))
        .filter((wait) => wait.kind === 'agent-permission')
        .map((wait) => wait.waitId)

      return { count: ids.length, ids, card: null }
    },
    find: async (toolCallId) => {
      const wait = await findPreviewWaitByRef('agent-permission', toolCallId)

      return wait && { waitId: wait.waitId, userId: wait.userId, sessionId: wait.sessionId }
    },
    allowOnce: (waitId) =>
      resolvePreviewDecision({ userId, sessionId, waitId, payload: { decision: 'approved' } }),
    send: (text) => sendToBot(call, text, history),
    reply: async (messageId) => replyTo(await history(REPLY_TAIL), messageId),
  }
}

/** The Bot's text that follows the message with this id, up to the next message of a person. */
export function replyTo(
  messages: { messageId: string; role: string; parts: unknown[] }[],
  messageId: string,
): string | null {
  const at = messages.findIndex((message) => message.messageId === messageId)
  const after = at < 0 ? [] : messages.slice(at + 1)
  const next = after.findIndex((message) => message.role !== 'assistant')
  const texts = (next < 0 ? after : after.slice(0, next))
    .map((message) => partsToText(message.parts))
    .filter(Boolean)

  return texts.length ? texts.join('\n') : null
}

/**
 * The person's words as their own chat message, through the same turn `nuphos_ask` starts. When the
 * last turn ended while this one was claimed, what waited in the queue goes back to it as it was
 * sent, files and all: the queue starts each as its own turn once this one is over.
 */
async function sendToBot(
  call: { userId: string; sessionId: string; teamId?: string },
  text: string,
  history: () => Promise<{ messageId: string; role: string; parts: unknown[] }[]>,
): Promise<Sent | null> {
  const { userId, sessionId, teamId } = call
  const { claimAgentRunOrEnqueue, runAgentForTrigger } = await import('@/routes/agent')
  const metadata = await createMessageMetadata(userId, 'nuphos')
  const pending = buildPendingUserMessage({
    renderedText: text,
    source: VOICE_SOURCE,
    actorUserId: userId,
    metadata,
  })
  const claim = await claimAgentRunOrEnqueue({ userId, sessionId, message: pending })

  if (claim.mode === 'dropped') return null
  if (claim.mode === 'queued') return { id: pending.id }
  const id = randomUUID()

  try {
    await requeuePendingAtHead(
      userId,
      sessionId,
      claim.carried.filter((message) => message.id !== pending.id),
    )
    const prior = (await history())
      .map(persistedMessageToUiMessage)
      .filter((message): message is UIMessage => message !== null)
    const messages: UIMessage[] = [
      ...prior,
      { id, role: 'user', metadata, parts: [{ type: 'text', text }] },
    ]
    const done = runAgentForTrigger({
      userId,
      conversationOwnerUserId: userId,
      nuphosToken: signNuphosToken(userId, TOKEN_SECONDS),
      teamId,
      sessionId,
      messages,
      firstMessage: text,
      source: VOICE_SOURCE,
    })
      .then(
        () => undefined,
        (error: unknown) => {
          logError('mexerica.voice.relay.send_failed', error, { session_id: sessionId })
        },
      )
      .finally(claim.release)

    return { id, done }
  } catch (error) {
    claim.release()
    throw error
  }
}
