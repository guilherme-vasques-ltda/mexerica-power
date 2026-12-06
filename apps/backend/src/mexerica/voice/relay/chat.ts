import { randomUUID } from 'node:crypto'

import { getConversationWithMessages } from '@/lib/agent/db'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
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

export type ChatLine = { role: 'person' | 'bot'; text: string }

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

export type ChatBridge = {
  recent: (count: number) => Promise<ChatLine[]>
  working: () => Promise<boolean>
  waiting: () => Promise<Waiting>
  /** The wait still pending for this tool call now, or null. */
  find: (
    toolCallId: string,
  ) => Promise<{ waitId: string; userId: string; sessionId: string } | null>
  /** Allows that one wait once; false when another decision won or it expired. */
  allowOnce: (waitId: string) => Promise<boolean>
  /** False when the chat did not take the message. */
  send: (text: string) => Promise<boolean>
}

export const RECENT_MAX = 20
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
    recent: checked(bridge.recent, []),
    working: checked(bridge.working, false),
    waiting: checked(bridge.waiting, { count: 0, ids: [], card: null }),
    find: checked(bridge.find, null),
    allowOnce: checked(bridge.allowOnce, false),
    send: checked(bridge.send, false),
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
    recent: async (count) =>
      (await history(Math.min(Math.max(1, count), RECENT_MAX))).flatMap((message) => {
        const text = partsToText(message.parts)

        if (!text || (message.role !== 'user' && message.role !== 'assistant')) return []

        return [{ role: message.role === 'user' ? 'person' : 'bot', text } as ChatLine]
      }),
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
  }
}

/** The person's words as their own chat message, through the same turn `nuphos_ask` starts. */
async function sendToBot(
  call: { userId: string; sessionId: string; teamId?: string },
  text: string,
  history: () => Promise<{ messageId: string; role: string; parts: unknown[] }[]>,
): Promise<boolean> {
  const { userId, sessionId, teamId } = call
  const { claimAgentRunOrEnqueue, runAgentForTrigger } = await import('@/routes/agent')
  const metadata = await createMessageMetadata(userId, 'nuphos')
  const claim = await claimAgentRunOrEnqueue({
    userId,
    sessionId,
    message: buildPendingUserMessage({
      renderedText: text,
      source: VOICE_SOURCE,
      actorUserId: userId,
      metadata,
    }),
  })

  if (claim.mode === 'dropped') return false
  if (claim.mode === 'queued') return true
  try {
    const prior = (await history())
      .map(persistedMessageToUiMessage)
      .filter((message): message is UIMessage => message !== null)
    const messages: UIMessage[] = [
      ...prior,
      ...claim.carried.map((message): UIMessage => ({
        id: message.id,
        role: 'user',
        metadata: message.metadata,
        parts: [{ type: 'text', text: message.renderedText }],
      })),
      { id: randomUUID(), role: 'user', metadata, parts: [{ type: 'text', text }] },
    ]

    void runAgentForTrigger({
      userId,
      conversationOwnerUserId: userId,
      nuphosToken: signNuphosToken(userId, TOKEN_SECONDS),
      teamId,
      sessionId,
      messages,
      firstMessage: text,
      source: VOICE_SOURCE,
    })
      .catch((error: unknown) => {
        logError('mexerica.voice.relay.send_failed', error, { session_id: sessionId })
      })
      .finally(claim.release)
  } catch (error) {
    claim.release()
    throw error
  }

  return true
}
