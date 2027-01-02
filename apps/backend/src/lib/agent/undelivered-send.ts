// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A person's send that will not run is never just gone: it stays in its
// conversation, followed by why, for everyone who reads it.
import { randomUUID } from 'node:crypto'

import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { mustNotRunAgain } from '@/lib/claude-code-preview/runtime-refusal'
import { logError, logEvent } from '@/lib/observability'
import { keepUndeliveredComputerWait } from '@/mexerica/computer-wait/notice'
import { cutGoneApprovals } from '@/mexerica/decision-cards/gone-approvals'
import { isLateApprovalNotice, markLateApprovalDelivery } from '@/mexerica/decision-cards/store'
import { tellTurnLost } from '@/mexerica/local-turn-disconnect'

import { channelIdOf } from './channel-wake'
import { noteReplyFailed } from './reply-failed'
import { appendConversationMessages } from './db'
import { reopenInputRequest } from './db/pending-decision'
import { NEVER_DELIVERED, reclaimLostPrompt, takeUnstarted } from './lost-prompt'
import { systemSender } from './message-metadata'
import { recordFiresDropped, triggerIdOf } from './trigger-missed-runs'

import type { InputRequest } from './db/pending-decision'
import type { LostPrompt } from './lost-prompt'
import type { PendingUserMessage } from './pending-messages'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

/** Stores a person's send that will not run, and why, where everyone in the conversation sees it. */
export async function keepUndeliveredSend(
  data: { userId: string; teamId?: string; targetSessionId: string },
  message: PendingUserMessage,
  notice: string,
): Promise<void> {
  if (!data.teamId || !message.chat) return
  await appendConversationMessages({
    sessionId: data.targetSessionId,
    userId: data.userId,
    teamId: data.teamId,
    messages: [
      {
        id: message.chat.message.id,
        role: 'user',
        parts: message.chat.message.parts,
        ...(message.metadata ? { metadata: message.metadata } : {}),
      },
      // Nuphos's notice, shown as its event line, never as the agent's reply.
      {
        id: `${message.id}-undelivered`,
        role: 'user',
        parts: [{ type: 'text', text: notice }],
        metadata: systemSender('nuphos', 'Nuphos'),
      },
    ],
  }).catch((error: unknown) => {
    logError('agent.chat.undelivered_store_failed', error, {
      session_id: data.targetSessionId,
      message_id: message.id,
    })
  })
}

const EARLIER_ANSWER = /^> Your earlier answer .*\n\n/

/**
 * A person's answer its agent never read is not kept as given: the question is
 * open again, in the conversation and the Inbox, and its body says why.
 */
export async function reopenUndeliveredAnswer(
  data: { userId: string; targetSessionId: string },
  request: InputRequest,
  reason: string,
): Promise<void> {
  await reopenInputRequest(data.targetSessionId, data.userId, {
    ...request,
    // Only the latest failure is said.
    body: `> Your earlier answer ${reason}\n\n${request.body?.replace(EARLIER_ANSWER, '') ?? ''}`,
    // The queue stores it as JSON.
    askedAt: new Date(request.askedAt),
  }).catch((error: unknown) => {
    logError('agent.decision.reopen_failed', error, { session_id: data.targetSessionId })
  })
}

type TurnFate = 'restarted' | 'unstarted' | 'undelivered' | 'kept' | 'unknown'

/**
 * A turn whose runtime connection dropped is left to the runtime, which keeps
 * running it through a network blip and reports back as usual. The runtime
 * clears `lastOutcome` when it takes a prompt and sets it when the prompt ends,
 * so a runtime back on the air that is not running the turn and has no outcome
 * restarted under it (an OOMKill, an update): the turn is gone.
 *
 * MEP-781: what that says of the turn. `kept` only when the runtime proves it: back on the air
 * and running it or holding its outcome. `unknown` when nothing does: no reattach under way, one
 * superseded or shutting down, or a state that tells neither. `undelivered` when the runtime gave
 * the prompt back: its agent never had it. One a person stopped meanwhile reads as `unknown`.
 * `unstarted` is a restart whose agent proved it had begun no tool (MEP-3161).
 */
export async function lostTurnFate(data: {
  teamId?: string
  targetSessionId: string
  lost?: LostPrompt
}): Promise<TurnFate> {
  const session = sessionsByConversation.get(`${data.teamId}:${data.targetSessionId}`)

  while (session?.reattached) {
    const { reattached } = session
    // A reattach that gave up lost the turn as surely as a restart (#5543).
    const back = await reattached.catch(() => 'gave up' as const)

    if (back === 'gave up') return 'restarted'
    // False means superseded or shutting down; only a session back on the air says anything.
    if (!back) return 'unknown'
    try {
      return await askTurnFate(session, data, () => session.reattached !== reattached)
    } catch (error) {
      // The connection dropped under the question: it is asked again once the session is back.
      if (session.reattached === reattached) throw error
    }
  }

  return 'unknown'
}

async function askTurnFate(
  session: TeamSession,
  data: { targetSessionId: string; lost?: LostPrompt },
  dropped: () => boolean,
): Promise<TurnFate> {
  const prompt = await reclaimLostPrompt(session, data.targetSessionId, data.lost).catch(
    (error: unknown) => {
      if (dropped()) throw error

      // An older runtime does not know the request.
      return 'taken' as const
    },
  )

  if (prompt === 'undelivered') return 'undelivered'
  if (prompt === 'stopped') return 'unknown'
  const { state, lastOutcome } = await session.client.getSessionExecutionState(
    session.openabSessionId,
  )

  logEvent('info', 'agent.chat.lost_turn_checked', {
    session_id: data.targetSessionId,
    state,
    outcome: Boolean(lastOutcome),
  })
  if (lastOutcome) return 'kept'
  if (state === 'active') return 'kept'
  if (state !== 'idle' && state !== 'dormant' && state !== 'interrupted') return 'unknown'
  const { lost, targetSessionId } = data

  return lost?.askAgain && (await takeUnstarted(session, targetSessionId, lost))
    ? 'unstarted'
    : 'restarted'
}

/** Whether a restart lost the turn; anything short of that proof reads as no. */
export async function runtimeRestarted(data: {
  teamId?: string
  targetSessionId: string
}): Promise<boolean> {
  return (await lostTurnFate(data)) === 'restarted'
}

/**
 * A person's turn in the app that its runtime's restart cut off: the message is sent again when the
 * agent never had it, and otherwise the conversation says the cut. `localTurnKey` is the turn of a
 * person's computer, whose cut is said as its dropped connection.
 */
export async function noteLostTurn(data: {
  userId: string
  teamId: string
  targetSessionId: string
  lost?: LostPrompt
  localTurnKey?: string
}): Promise<void> {
  try {
    const fate = await lostTurnFate(data)

    if (fate === 'undelivered' && (await data.lost?.putBack())) return
    if (fate === 'kept' || fate === 'unknown') return
    await cutGoneApprovals(data.targetSessionId)
    if (fate === 'unstarted' && (await data.lost?.askAgain?.())) return
    if (data.localTurnKey && fate !== 'undelivered')
      return await tellTurnLost(data, data.localTurnKey)
    await sayTurnCutOff(
      data,
      `This message ${fate === 'undelivered' ? NEVER_DELIVERED : LOST_TURN}`,
    )
  } catch (error) {
    logError('agent.chat.lost_turn_check_failed', error, { session_id: data.targetSessionId })
  }
}

/** The line a conversation shows when a restart cut off its turn; failing to write it stops nothing else. */
async function sayTurnCutOff(
  data: { userId: string; teamId?: string; targetSessionId: string },
  text: string,
): Promise<void> {
  if (!data.teamId) return
  await appendConversationMessages({
    sessionId: data.targetSessionId,
    userId: data.userId,
    teamId: data.teamId,
    messages: [
      {
        id: `turn-cut-off:${randomUUID()}`,
        role: 'user',
        parts: [{ type: 'text', text }],
        metadata: systemSender('nuphos', 'Nuphos'),
      },
    ],
  }).catch((error: unknown) => {
    logError('agent.chat.lost_turn_note_failed', error, { session_id: data.targetSessionId })
  })
}

export const LOST_TURN =
  'was cut off: the runtime restarted or could not be reached again during that turn, which may have stopped partway or finished just before.'

/**
 * Keeps a message that will not run: a channel's wake notice as that channel's
 * couldn't-reply record, a person's send or answer in the conversation where
 * its people see it.
 */
export async function keepUndelivered(
  data: { userId: string; teamId?: string; targetSessionId: string },
  message: PendingUserMessage,
  reason: string,
  /** The failure, which decides whether a signed-out Bot's owner is told; none uses reason. */
  error?: unknown,
  /** The queue stopped waiting for the turn's usage limit. */
  gaveUp = false,
): Promise<void> {
  if (
    reason !== LOST_TURN &&
    isLateApprovalNotice(message) &&
    (await markLateApprovalDelivery(
      { sessionId: data.targetSessionId, teamId: data.teamId, userId: data.userId },
      message.id,
      'failed',
    ))
  )
    return
  // An answer the agent acted on was read too; its chat says the reply failed.
  const acted = mustNotRunAgain(error)
  const channelId = channelIdOf(message) ?? (acted ? message.answers?.channelId : undefined)

  if (channelId) {
    logEvent('warn', 'agent.channel.wake_undelivered', {
      channel_id: channelId,
      session_id: data.targetSessionId,
      message_id: message.id,
      reason,
    })
    await noteReplyFailed(
      channelId,
      data.targetSessionId,
      error ?? new Error(reason),
      undefined,
      gaveUp,
    )
  }
  // A send held for its computer is said without its text, which its sender gets back as a draft.
  if (message.chat && message.computerWait)
    await keepUndeliveredComputerWait({ ...message, computerWait: message.computerWait }, reason)
  else if (message.chat) await keepUndeliveredSend(data, message, `This message ${reason}`)
  // An answer whose turn a restart cut off was read: it stays answered (#5109), see requeuedAfter.
  if (message.answers && reason !== LOST_TURN && !acted)
    await reopenUndeliveredAnswer(data, message.answers, reason)
}

/**
 * Tells which of the messages a restart that cut off a turn the queue sends again, since a wake or
 * a Trigger's fire has nobody to tell (#5370). None is once the agent `acted`: it would do it twice.
 * A wake whose chat has the answer it posted before
 * the restart is not among them (#5554), nor is a fire that already ran a tool, which sending
 * again would run a second time (#6001): that fire is dropped, and the owner hears of it once.
 * An answer it delivered was read and stays answered (#5109); the conversation says the cut
 * once, unless a person's send in the turn already does.
 */
export async function requeuedAfter(
  data: { userId: string; teamId?: string; targetSessionId: string },
  messages: readonly PendingUserMessage[],
  ranTools: boolean,
  acted = false,
) {
  if (ranTools) await recordFiresDropped(messages)
  const again = (message: PendingUserMessage) =>
    acted ? undefined : (channelIdOf(message) ?? (ranTools ? undefined : triggerIdOf(message)))
  const kept = messages.filter((message) => !again(message))

  const answered = kept.some((m) => m.answers)

  if ((answered || acted) && !kept.some((m) => m.chat)) {
    const turn = answered ? 'The turn your answer started' : 'This turn'
    const next = acted ? ' It was not run again: ask the agent to continue if you want.' : ''

    await sayTurnCutOff(data, `${turn} ${LOST_TURN}${next}`)
  }

  return again
}
