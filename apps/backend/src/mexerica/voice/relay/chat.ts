import { randomUUID } from 'node:crypto'

import { getConversationWithMessages } from '@/lib/agent/db'
import { frameEvent } from '@/lib/agent/live-turn'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { activeRunForSession, agentRuns, conversationTurnInFlight } from '@/lib/agent/run-admission'
import { getActiveAgentRunForSession, readAgentRunFrames } from '@/lib/agent/run-store'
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

/** How many cards wait, and the one card when exactly one waits and its facts are known. */
export type Waiting = { count: number; card: CardFacts | null }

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
const FRAME_WINDOW = 2_000
const TOKEN_SECONDS = 60 * 60 * 8
const VOICE_SOURCE = 'mexerica.voice'

type Event = Record<string, unknown>

/**
 * The tools of the running turn, by call id, and the approval each one asks, from its frames.
 * A card is known only when its approval names the wait (`openab:<waitId>`) and its tool's name
 * and input both arrived; anything else stays unknown and voice allows nothing.
 */
export function cardFromFrames(frames: string[], wait: { waitId: string; ref?: string }) {
  let tool: { name: string; input: unknown } | undefined
  let approvalId: string | undefined

  for (const frame of frames) {
    const event = frameEvent(frame) as Event | null

    if (!event || event.toolCallId !== wait.ref) continue
    if (
      event.type === 'tool-input-available' &&
      typeof event.toolName === 'string' &&
      'input' in event
    )
      tool = { name: event.toolName, input: event.input }
    else if (event.type === 'tool-approval-request' && typeof event.approvalId === 'string')
      approvalId = event.approvalId
  }
  if (!tool || !wait.ref || approvalId !== `openab:${wait.waitId}`) return null

  return {
    waitId: wait.waitId,
    toolCallId: wait.ref,
    approvalId,
    toolName: tool.name,
    input: tool.input,
  }
}

/** The running turn's newest frames, from this replica or the shared mirror. */
async function runningFrames(userId: string, sessionId: string): Promise<string[]> {
  for (const run of agentRuns.values())
    if (run.userId === userId && run.sessionId === sessionId && !run.done)
      return run.frames.slice(-FRAME_WINDOW)
  const active = await getActiveAgentRunForSession(userId, sessionId)

  if (!active) return []

  return (await readAgentRunFrames(userId, active.streamId, FRAME_WINDOW))?.frames ?? []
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
    waiting: async () => {
      const waits = (await listPendingPreviewWaits(userId, sessionId)).filter(
        (wait) => wait.kind === 'agent-permission',
      )
      const only = waits.length === 1 ? waits[0] : undefined

      return {
        count: waits.length,
        card: only ? cardFromFrames(await runningFrames(userId, sessionId), only) : null,
      }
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
