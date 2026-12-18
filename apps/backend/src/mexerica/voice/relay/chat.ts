import { randomUUID } from 'node:crypto'

import { getConversationWithMessages } from '@/lib/agent/db'
import { createMessageMetadata } from '@/lib/agent/message-attribution'
import { buildPendingUserMessage } from '@/lib/agent/pending-messages'
import { requeuePendingAtHead } from '@/lib/agent/pending-queue'
import {
  activeRunForSession,
  conversationTurnInFlight,
  getLocalActiveAgentRun,
} from '@/lib/agent/run-admission'
import { turnRunner } from '@/lib/agent/turn-runner'
import {
  findPreviewWaitByRef,
  listPendingPreviewWaits,
  resolvePreviewDecision,
} from '@/lib/claude-code-preview/decision-waiter'
import { signNuphosToken } from '@/lib/identity'
import { logError } from '@/lib/observability'
import { partsToText, persistedMessageToUiMessage } from '@/routes/mcp/transcript'

import { permissionCard } from './card-identity'
import { bergaTookBack, takesVoice } from './engines'
import { saidByVoice } from './origin'
import { queuedRun } from './queued-run'

import type { UIMessage } from 'ai'

/**
 * How the server reaches the conversation and its Bot during a call, without the app: the same
 * reads, waits and turns the chat and `nuphos_ask` use. Small and injected, so tests use a double.
 */

/** A card waiting in the conversation: the tool, title and input its request was made with. */
export type CardFacts = {
  waitId: string
  toolCallId: string
  approvalId: string
  /** The tool's own name, as the agent sent it; never read from the title. */
  tool: string
  title: string
  input: unknown
}

/** How many cards wait and their wait ids, and the one card when only it waits and is known. */
export type Waiting = { count: number; ids: string[]; card: CardFacts | null }

/**
 * A message the chat took, by the id it was created with. `done` settles when the turn that took
 * it is over, with the id the run of that turn stores its reply under, or null when no run is
 * known to have taken it. `queued` is a message that waits behind a turn already running.
 */
export type Sent = { id: string; done?: Promise<string | null>; queued?: true; closed?: true }

export type ChatBridge = {
  working: () => Promise<boolean>
  waiting: () => Promise<Waiting>
  /** The wait still pending for this tool call now, or null. */
  find: (
    toolCallId: string,
  ) => Promise<{ waitId: string; userId: string; sessionId: string } | null>
  /** Allows that one wait once; false when another decision won or it expired. */
  allowOnce: (waitId: string) => Promise<boolean>
  /** Refuses that one wait, as the person's own no; false when another decision won. */
  denyOnce: (waitId: string) => Promise<boolean>
  /** Null when the chat did not take the message. `over` says when the call ended. */
  send: (text: string, over?: () => boolean) => Promise<Sent | null>
  /**
   * What the Bot answered in the run a send started, by the run's reply id. Null when there is
   * none; never another run's answer.
   */
  reply: (runId: string) => Promise<string | null>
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
    denyOnce: checked(bridge.denyOnce, false),
    send: checked(bridge.send, null),
    reply: checked(bridge.reply, null),
  }
}

/** The real bridge for one person's own conversation, checked when the call opened. */
/** The call a bridge serves: whose, in which conversation, and through which provider. */
export type VoiceCall = { userId: string; sessionId: string; teamId?: string; provider?: string }

export function conversationBridge(call: VoiceCall): ChatBridge {
  const { userId, sessionId, teamId } = call
  /** Runs of queued requests already tied to an answer in this call. */
  const told = new Set<string>()
  const history = async (tail?: number) =>
    (await getConversationWithMessages(sessionId, userId, teamId, { tail }))?.messages ?? []

  return {
    working: async () =>
      conversationTurnInFlight(sessionId) ||
      (await activeRunForSession(userId, sessionId)) !== null,
    /**
     * The one card is known by what its request asked when its wait was registered, never by the
     * turn's frames, which can change after. Unknown here, or more than one: the app answers.
     */
    waiting: async () => {
      const waits = (await listPendingPreviewWaits(userId, sessionId)).filter(
        (wait) => wait.kind === 'agent-permission',
      )
      const ids = waits.map((wait) => wait.waitId)
      const only = waits.length === 1 ? waits[0] : undefined
      const known = only?.ref ? permissionCard(only.waitId) : undefined
      const card =
        only?.ref && known
          ? {
              waitId: only.waitId,
              toolCallId: only.ref,
              approvalId: `openab:${only.waitId}`,
              ...known,
            }
          : null

      return { count: ids.length, ids, card }
    },
    find: async (toolCallId) => {
      const wait = await findPreviewWaitByRef('agent-permission', toolCallId)

      return wait && { waitId: wait.waitId, userId: wait.userId, sessionId: wait.sessionId }
    },
    allowOnce: (waitId) =>
      resolvePreviewDecision({ userId, sessionId, waitId, payload: { decision: 'approved' } }),
    denyOnce: (waitId) =>
      resolvePreviewDecision({ userId, sessionId, waitId, payload: { decision: 'rejected' } }),
    send: (text, over) => sendToBot(call, text, history, over, told),
    reply: async (runId) => runReply(await history(REPLY_TAIL), runId),
  }
}

/** The Bot's text the run stored under its reply id, whatever came before or after it. */
export function runReply(
  messages: { messageId: string; role: string; parts: unknown[] }[],
  runId: string,
): string | null {
  const reply = messages.find(
    (message) => message.messageId === runId && message.role === 'assistant',
  )

  return (reply && partsToText(reply.parts)) || null
}

/**
 * The person's words as their own chat message, through the same turn `nuphos_ask` starts. When the
 * last turn ended while this one was claimed, what waited in the queue goes back to it as it was
 * sent, files and all: the queue starts each as its own turn once this one is over.
 */
async function sendToBot(
  call: VoiceCall,
  text: string,
  history: (tail?: number) => Promise<{ messageId: string; role: string; parts: unknown[] }[]>,
  over?: () => boolean,
  told = new Set<string>(),
): Promise<Sent | null> {
  const { userId, sessionId, teamId } = call

  // Nothing is stored, queued or marked for a Bot whose engine takes no requests by voice.
  if (!(await takesVoice(sessionId))) return { id: '', closed: true }
  const metadata = saidByVoice(await createMessageMetadata(userId, 'nuphos'), {
    provider: call.provider ?? 'unknown',
    proven: call.provider === 'openai',
  })
  const pending = buildPendingUserMessage({
    renderedText: text,
    source: 'mcp',
    actorUserId: userId,
    metadata,
  })
  const claim = await turnRunner.claimAgentRunOrEnqueue({ userId, sessionId, message: pending })

  if (claim.mode === 'dropped') return null
  if (claim.mode === 'queued') {
    if (await bergaTookBack(call, pending)) return { id: '', closed: true }
    const taken = async (runId: string) => {
      const ids = (await history(REPLY_TAIL)).map(
        (message) => `${message.role}:${message.messageId}`,
      )
      const asked = ids.indexOf(`user:${pending.id}`)

      return asked >= 0 && ids.indexOf(`assistant:${runId}`) > asked
    }
    // One turn may take two requests of the call: only the first is tied to its answer.
    const once = (runId: string | null) => {
      if (!runId || told.has(runId)) return null
      told.add(runId)

      return runId
    }
    const done = queuedRun({ userId, sessionId, messageId: pending.id, taken, over })
      .then(once)
      .catch((error: unknown) => {
        logError('mexerica.voice.relay.queue_follow_failed', error, { session_id: sessionId })

        return null
      })

    return { id: pending.id, done, queued: true }
  }
  const id = randomUUID()
  const requeued = await requeuePendingAtHead(
    userId,
    sessionId,
    claim.carried.filter((message) => message.id !== pending.id),
  ).then(
    () => true,
    (error: unknown) => {
      logError('mexerica.voice.relay.requeue_failed', error, { session_id: sessionId })

      return false
    },
  )

  if (!requeued) {
    claim.release()

    return null
  }
  try {
    const prior = (await history())
      .map(persistedMessageToUiMessage)
      .filter((message): message is UIMessage => message !== null)
    const messages: UIMessage[] = [
      ...prior,
      { id, role: 'user', metadata, parts: [{ type: 'text', text }] },
    ]
    let runId: string | null = null
    const done = turnRunner
      .runAgentForTrigger({
        userId,
        conversationOwnerUserId: userId,
        nuphosToken: signNuphosToken(userId, TOKEN_SECONDS),
        teamId,
        sessionId,
        messages,
        firstMessage: text,
        source: VOICE_SOURCE,
        frameSink: {
          frame: () => {
            runId ??= getLocalActiveAgentRun(userId, sessionId)?.streamId ?? null
          },
          done: () => undefined,
        },
      })
      .then(
        () => runId,
        (error: unknown) => {
          logError('mexerica.voice.relay.send_failed', error, { session_id: sessionId })

          return runId
        },
      )
      .finally(claim.release)

    return { id, done }
  } catch (error) {
    claim.release()
    throw error
  }
}
