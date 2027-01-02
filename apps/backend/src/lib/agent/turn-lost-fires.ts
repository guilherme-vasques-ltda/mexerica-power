// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'
import { cutGoneApprovals } from '@/mexerica/decision-cards/gone-approvals'
import { tellTurnLost } from '@/mexerica/local-turn-disconnect'

import { channelIdOf } from './channel-wake'
import { NEVER_DELIVERED } from './lost-prompt'
import { requeueTurnQueue } from './session-released'
import { writeRunSettled } from './trigger-anomaly-write'
import { agentTriggers } from './trigger-db'
import { firesBySlot, triggerIdOf } from './trigger-missed-runs'
import { LOST_TURN, lostTurnFate, requeuedAfter } from './undelivered-send'

import type { LostPrompt } from './lost-prompt'
import type { PendingUserMessage } from './pending-messages'

type Unmark = (cutOff?: PendingUserMessage[], keepRead?: boolean) => Promise<PendingUserMessage[]>

type Report = (
  data: { userId: string; teamId: string; targetSessionId: string; locale?: string },
  messages: readonly PendingUserMessage[],
  reason: string,
) => Promise<void>

/**
 * The Triggers whose fires a lost turn started, recorded when the turn ends, as for any turn:
 * `lastRunAt` and the end of a run of failures. Their slots and outage wait for the restart
 * check (reportIfRestarted), so a later failure is never undone by it. A failed write is logged.
 */
export async function recordFiresStarted(messages: readonly PendingUserMessage[]): Promise<void> {
  for (const id of new Set(messages.map(triggerIdOf))) {
    if (!id) continue
    await agentTriggers()
      .updateOne(
        { _id: new ObjectId(id) },
        { $set: { lastRunAt: new Date() }, $unset: { failedRunCount: '' } },
      )
      .catch((error: unknown) => {
        logError('agent.trigger.started_record_failed', error, { trigger_id: id })
      })
  }
}

/** A kept turn's fires settle their slots and outage only (writeRunSettled), no counter. */
async function settleFires(messages: readonly PendingUserMessage[]): Promise<void> {
  for (const { id, dueAt, startedAt } of firesBySlot(messages))
    await writeRunSettled(agentTriggers(), id, startedAt, dueAt).catch((error: unknown) => {
      logError('agent.trigger.ran_record_failed', error, { trigger_id: id })
    })
}

/**
 * A turn whose runtime connection dropped; its fires already count as started
 * (recordFiresStarted). Their slots and outage are settled only once a restart is ruled in or
 * out, never before (MEP-781): a runtime that kept the turn ran them; a restart after a tool cut
 * them off (requeuedAfter records it on the entry a sweep may already hold); one before any tool
 * sends them again, and their run settles them later. When the runtime proves neither
 * (lostTurnFate), nothing is settled. Until a proof a sweep's "did not run" and the marker stay,
 * so no window loses the occurrence or alerts it twice.
 */
export async function reportIfRestarted(
  data: Parameters<Report>[0],
  messages: PendingUserMessage[],
  unmarkRead: Unmark | undefined,
  ranTools: boolean,
  {
    reportUndelivered,
    lost,
    acted,
  }: { reportUndelivered: Report; lost?: LostPrompt; acted?: boolean },
): Promise<void> {
  const failed = (error: unknown) => {
    logError('agent.thread.lost_turn_check_failed', error, { session_id: data.targetSessionId })
  }
  let fate: Awaited<ReturnType<typeof lostTurnFate>>

  try {
    fate = await lostTurnFate({ ...data, lost })
  } catch (error) {
    failed(error)
    fate = 'unknown'
  }
  try {
    if (fate === 'kept') {
      await settleFires(messages)

      return
    }
    // Whether the turn went on is unknown: none of its fires is reconciled as run.
    if (fate === 'unknown') return
    const undelivered = fate === 'undelivered'

    await cutGoneApprovals(data.targetSessionId)
    if (fate === 'unstarted' && messages.every((m) => m.chat) && (await lost?.askAgain?.())) return

    // What the turn drained from the queue into the same prompt waits again too.
    if (undelivered) await lost?.putBack()
    // The agent never had these, so a person's send goes again as a wake or a fire does.
    const again = undelivered
      ? (message: PendingUserMessage) =>
          Boolean(message.chat ?? channelIdOf(message) ?? triggerIdOf(message))
      : await requeuedAfter(data, messages, ranTools, acted)
    // Posts an agent acted on stay read, unless it never had them.
    const cut = await unmarkRead?.(messages, acted && !undelivered)
    const [head, ...rest] = (cut ?? messages).filter(again)

    await requeueTurnQueue(data.userId, data.targetSessionId, rest, head)
    // An answer in it was read: requeuedAfter said the cut, and it stays answered (#5109).
    await reportUndelivered(
      data,
      messages.filter((m) => !again(m)),
      undelivered ? NEVER_DELIVERED : LOST_TURN,
    )
  } catch (error) {
    failed(error)
  }
}

/**
 * A turn whose computer went away. Once it is back, a person's own sends that their agent never had
 * go again, and a turn it is no longer running is said to be lost. What else a turn carries was
 * settled when it ended, so nothing more is sent.
 */
export async function sendAgainIfUndelivered(
  data: Parameters<Report>[0],
  messages: PendingUserMessage[],
  unmarkRead: ((cutOff?: PendingUserMessage[]) => Promise<PendingUserMessage[]>) | undefined,
  lost: LostPrompt | undefined,
): Promise<void> {
  if (!lost) return
  // Only a person's sends go again as they were. Any other, its agent is asked about (MEP-3161).
  const sends = messages.every((message) => message.chat)

  try {
    const fate = await lostTurnFate({ ...data, ...(sends || lost.askAgain ? { lost } : {}) })

    if (fate === 'kept' || fate === 'unknown') return
    if (fate !== 'undelivered' || !sends) {
      await cutGoneApprovals(data.targetSessionId)
      if (fate === 'restarted' || !(await lost.askAgain?.())) await tellTurnLost(data, lost.id)

      return
    }
    await lost.putBack()
    const [head, ...rest] = (await unmarkRead?.(messages)) ?? messages

    await requeueTurnQueue(data.userId, data.targetSessionId, rest, head)
  } catch (error) {
    logError('agent.thread.lost_turn_check_failed', error, { session_id: data.targetSessionId })
  }
}
