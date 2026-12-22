// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'
import { recordGoodRuns } from '@/mexerica/trigger-good-run'

import { requeueTurnQueue } from './session-released'
import { writeRunSettled } from './trigger-anomaly-write'
import { agentTriggers } from './trigger-db'
import { firesBySlot, triggerIdOf } from './trigger-missed-runs'
import { LOST_TURN, lostTurnFate, requeuedAfter } from './undelivered-send'

import type { PendingUserMessage } from './pending-messages'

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
  unmarkRead: ((cutOff?: PendingUserMessage[]) => Promise<PendingUserMessage[]>) | undefined,
  ranTools: boolean,
  { reportUndelivered }: { reportUndelivered: Report },
): Promise<void> {
  const failed = (error: unknown) => {
    logError('agent.thread.lost_turn_check_failed', error, { session_id: data.targetSessionId })
  }
  let fate: Awaited<ReturnType<typeof lostTurnFate>>

  try {
    fate = await lostTurnFate(data)
  } catch (error) {
    failed(error)
    fate = 'unknown'
  }
  try {
    if (fate === 'kept' || fate === 'finished') {
      await settleFires(messages)
      if (fate === 'finished') await recordGoodRuns(messages)

      return
    }
    // Whether the turn went on is unknown: none of its fires is reconciled as run.
    if (fate === 'unknown') return
    const again = await requeuedAfter(data, messages, ranTools)
    const [head, ...rest] = ((await unmarkRead?.(messages)) ?? messages).filter(again)

    await requeueTurnQueue(data.userId, data.targetSessionId, rest, head)
    // An answer in it was read: requeuedAfter said the cut, and it stays answered (#5109).
    await reportUndelivered(
      data,
      messages.filter((m) => !again(m)),
      LOST_TURN,
    )
  } catch (error) {
    failed(error)
  }
}
