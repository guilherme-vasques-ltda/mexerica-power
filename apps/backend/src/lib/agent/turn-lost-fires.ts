// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import { requeueTurnQueue } from './session-released'
import { agentTriggers } from './trigger-db'
import { recordFiresRan, triggerIdOf } from './trigger-missed-runs'
import { LOST_TURN, lostTurnFate, requeuedAfter } from './undelivered-send'

import type { PendingUserMessage } from './pending-messages'

type Report = (
  data: { userId: string; teamId: string; targetSessionId: string; locale?: string },
  messages: readonly PendingUserMessage[],
  reason: string,
) => Promise<void>

/**
 * The Triggers whose fires a lost turn started: they ran as far as `lastRunAt` and a run of
 * failures go, but no slot is reconciled as run and no outage closed. A failed write is logged.
 */
async function recordFiresStarted(messages: readonly PendingUserMessage[]): Promise<void> {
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

/**
 * A turn whose runtime connection dropped. Its Triggers' fires are settled only once a restart
 * is ruled in or out, never before (MEP-781): a runtime that kept the turn ran them; a restart
 * after a tool cut them off (requeuedAfter records it on the entry a sweep may already hold);
 * one before any tool sends them again, and their run records them later. When the runtime
 * proves neither (lostTurnFate), they only started. Until a proof a sweep's "did not run" and
 * the marker stay, so no window loses the occurrence or alerts it twice.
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
    if (fate === 'kept') {
      await recordFiresRan(messages)

      return
    }
    // Whether the turn went on is unknown: its fires started, but none is reconciled as run.
    if (fate === 'unknown') {
      await recordFiresStarted(messages)

      return
    }
    const again = await requeuedAfter(data, messages, ranTools)

    // Fires cut off after a tool are not sent again; the turn did start them.
    if (ranTools) await recordFiresStarted(messages)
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
