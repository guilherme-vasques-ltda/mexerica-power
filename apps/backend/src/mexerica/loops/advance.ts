// Loops (MEP-994): the sweep's work. A delivered check is counted and followed by the next one;
// a check the conversation can no longer receive ends its loop; each check's turn usage is added.
import { ObjectId } from 'mongodb'

import { reminders } from '@/lib/agent/reminders'
import { agentTokenUsage } from '@/lib/agent/token-usage-db'
import { logError, logEvent } from '@/lib/observability'

import { endLoop, scheduleCheck } from './checks'
import { nextCheckAt, OPEN_STATUSES } from './policy'
import { loops, MAX_WAKES_KEPT } from './store'

import type { Loop, LoopWake } from './store'

/** The turn a check starts is told apart from the person's own by its source. */
export const CHECK_TURN_SOURCE = 'agent.resource'
/** A check's turn usage is looked for once this long has passed, and only within the window. */
export const COUNT_AFTER_MS = 15 * 60_000
export const COUNT_WINDOW_MS = 60 * 60_000
const BATCH = 200

// Delivery starts a turn. Give the last check time to report before the sweep expires its loop.
const finishing = (loop: Loop, now: Date) =>
  !!loop.followUpKey && !loop.merge && now.getTime() - loop.updatedAt.getTime() < 10 * 60_000

/** A check was handed to the conversation (or skipped by a gate): advance and schedule next. */
async function checkDelivered(
  loop: Loop,
  wake: LoopWake,
  now: Date,
  skippedByGate = false,
): Promise<void> {
  const advanced = await loops().findOneAndUpdate(
    { _id: loop._id, reminderId: wake.reminderId },
    {
      $inc: skippedByGate ? { gateSkips: 1 } : { checks: 1 },
      $push: { wakes: { $each: [wake], $slice: -MAX_WAKES_KEPT } },
      $set: { updatedAt: now },
      $unset: { reminderId: '', nextCheckAt: '' },
    },
    { returnDocument: 'after' },
  )

  if (!advanced || advanced.status !== 'active') return
  const next = nextCheckAt(advanced, now)

  if (!next) {
    if (finishing(advanced, now)) return
    await endLoop(advanced, 'exhausted', 'not settled by the last check', now, ['active'])
    logEvent('info', 'mexerica.loop.exhausted', { loop_id: advanced._id.toHexString() })

    return
  }
  const planned = await loops().findOneAndUpdate(
    { _id: advanced._id, status: 'active', reminderId: { $exists: false } },
    { $set: { nextCheckAt: next } },
    { returnDocument: 'after' },
  )

  if (planned) await scheduleCheck(planned, now)
}

/**
 * Follows every scheduled check: a delivered one is counted and followed by the next, one the
 * conversation can no longer receive ends the loop. Returns how many loops moved.
 */
export async function advanceLoops(now = new Date()): Promise<number> {
  const pending = await loops()
    .find({ status: { $in: [...OPEN_STATUSES] }, reminderId: { $exists: true } })
    .limit(BATCH)
    .toArray()
  const ids = pending.flatMap((loop) =>
    loop.reminderId && ObjectId.isValid(loop.reminderId) ? [new ObjectId(loop.reminderId)] : [],
  )
  const found = new Map(
    (
      await reminders()
        .find({ _id: { $in: ids }, status: { $ne: 'pending' } })
        .toArray()
    ).map((reminder) => [reminder._id.toHexString(), reminder]),
  )
  let moved = 0

  for (const loop of pending) {
    const reminder = found.get(loop.reminderId ?? '')

    if (!reminder) continue
    try {
      if (reminder.status === 'delivered') {
        const skippedByGate = reminder.skippedByGate === true

        await checkDelivered(
          loop,
          {
            reminderId: reminder._id.toHexString(),
            at: reminder.dispatchedAt ?? now,
            ...(skippedByGate ? { skippedByGate: true, tokens: 0, counted: true } : {}),
          },
          now,
          skippedByGate,
        )
      } else
        await endLoop(
          loop,
          'cancelled',
          reminder.status === 'cancelled'
            ? 'its check was cancelled'
            : 'the conversation can no longer be woken',
          now,
        )
      moved += 1
    } catch (error) {
      logError('mexerica.loop.advance_failed', error, { loop_id: loop._id.toHexString() })
    }
  }

  return moved + (await rescheduleMissing(now))
}

/** An active loop left without its next check (a crash between the two writes) gets it back. */
async function rescheduleMissing(now: Date): Promise<number> {
  const orphans = await loops()
    .find({
      status: 'active',
      reminderId: { $exists: false },
      updatedAt: { $lte: new Date(now.getTime() - 60_000) },
    })
    .limit(BATCH)
    .toArray()

  for (const loop of orphans) {
    const next = loop.nextCheckAt ?? nextCheckAt(loop, now)

    try {
      if (next) await scheduleCheck({ ...loop, nextCheckAt: next }, now)
      else if (!finishing(loop, now))
        await endLoop(loop, 'exhausted', 'not settled by the last check', now, ['active'])
    } catch (error) {
      logError('mexerica.loop.reschedule_failed', error, { loop_id: loop._id.toHexString() })
    }
  }

  return orphans.length
}

/** Tokens of the first check turn that ran in the conversation after `at`, if any did. */
export async function checkTurnTokens(sessionId: string, at: Date): Promise<number | undefined> {
  const rows = await agentTokenUsage()
    .find(
      {
        sessionId,
        kind: 'step_total',
        turnSource: CHECK_TURN_SOURCE,
        createdAt: { $gte: at, $lt: new Date(at.getTime() + COUNT_WINDOW_MS) },
      },
      { projection: { createdAt: 1, tokens: 1 } },
    )
    .sort({ createdAt: 1 })
    .limit(20)
    .toArray()
  const first = rows[0]?.createdAt.getTime()

  if (first === undefined) return undefined

  return rows
    .filter((row) => row.createdAt.getTime() === first)
    .reduce((sum, row) => sum + (row.tokens.totalTokens ?? 0), 0)
}

/** Adds each settled check's turn usage to its loop, once per check. */
export async function countLoopTokens(now = new Date()): Promise<number> {
  const before = new Date(now.getTime() - COUNT_AFTER_MS)
  const due = await loops()
    .find({ wakes: { $elemMatch: { counted: { $ne: true }, at: { $lte: before } } } })
    .limit(BATCH)
    .toArray()
  let counted = 0

  for (const loop of due) {
    for (const wake of loop.wakes) {
      if (wake.counted || wake.at.getTime() > before.getTime()) continue
      const tokens = await checkTurnTokens(loop.sessionId, wake.at)
      const done = await loops().updateOne(
        {
          _id: loop._id,
          wakes: { $elemMatch: { reminderId: wake.reminderId, counted: { $ne: true } } },
        },
        {
          $set: {
            'wakes.$.counted': true,
            ...(tokens === undefined ? {} : { 'wakes.$.tokens': tokens }),
          },
          $inc: { tokens: tokens ?? 0 },
        },
      )

      counted += done.modifiedCount
    }
  }

  return counted
}
