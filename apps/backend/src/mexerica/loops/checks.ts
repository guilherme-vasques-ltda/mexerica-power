// Loops (MEP-994): the writes shared by the owner's actions and the sweep: put a loop's next check
// in the reminders, take it back, end the loop.
import { cancelReminder, createReminder } from '@/lib/agent/reminders'

import { checkPrompt, MAX_OUTCOME, OPEN_STATUSES } from './policy'
import { endedExpiry, loops } from './store'

import type { LoopStatus } from './policy'
import type { Loop } from './store'
import type { LoopVerdictRecord } from './verdict'

/** One key per planned check: a retried schedule finds the reminder it already made. */
const dedupeKey = (
  loop: Pick<Loop, '_id' | 'checks' | 'gateSkips' | 'merge' | 'scheduleVersion'>,
  at: Date,
) =>
  `loop-${loop.merge ? 'merge-' : ''}${loop._id.toHexString()}-${String(loop.checks + 1)}-${String(loop.gateSkips ?? 0)}-${String(at.getTime())}${loop.scheduleVersion ? '-' + String(loop.scheduleVersion) : ''}`

/**
 * Puts the planned check (`nextCheckAt`) of an active loop in the reminders, once, and records
 * which reminder it is.
 */
export async function scheduleCheck(loop: Loop, now: Date): Promise<void> {
  const at = loop.nextCheckAt

  if (!at) return
  const due = new Date(Math.max(at.getTime(), now.getTime() + 5_000))
  const { reminder, created } = await createReminder(
    {
      userId: loop.userId,
      teamId: loop.teamId,
      callerSessionId: loop.sessionId,
      text: checkPrompt({ ...loop, id: loop._id.toHexString(), at: due }),
      dueAt: due.toISOString(),
      kind: 'alarm',
      dedupeKey: dedupeKey(loop, at),
    },
    now,
  )

  const linked = await loops().updateOne(
    {
      _id: loop._id,
      status: 'active',
      scheduleVersion: loop.scheduleVersion ?? { $exists: false },
      reminderId: { $exists: false },
    },
    { $set: { reminderId: reminder._id.toHexString(), updatedAt: now } },
  )

  if (
    created &&
    !linked.matchedCount &&
    !(await loops().findOne({ _id: loop._id, reminderId: reminder._id.toHexString() }))
  )
    await cancelReminder(
      { userId: loop.userId, sessionId: loop.sessionId },
      reminder._id.toHexString(),
    )
}

export async function endLoop(
  loop: Pick<Loop, '_id'>,
  status: LoopStatus,
  outcome: string,
  now: Date,
  from: LoopStatus[] = [...OPEN_STATUSES],
  verdict?: LoopVerdictRecord,
  expectedUpdatedAt?: Date,
): Promise<Loop | null> {
  return loops().findOneAndUpdate(
    {
      _id: loop._id,
      status: { $in: from },
      ...(expectedUpdatedAt ? { updatedAt: expectedUpdatedAt } : {}),
    },
    {
      $set: {
        status,
        outcome: outcome.slice(0, MAX_OUTCOME),
        ...(verdict ? { verdict } : {}),
        endedAt: now,
        expireAt: endedExpiry(now),
        updatedAt: now,
      },
      $unset: { nextCheckAt: '' },
    },
    { returnDocument: 'after' },
  )
}

/**
 * Takes back the pending check, when no delivery has claimed it yet. The loop lets go of it first,
 * so the sweep never reads the cancelled reminder as a check someone else cancelled.
 */
export async function withdrawCheck(loop: Loop, now: Date): Promise<boolean> {
  const { reminderId } = loop

  if (!reminderId) return true
  const released = await loops().updateOne(
    { _id: loop._id, reminderId },
    { $unset: { reminderId: '' }, $set: { updatedAt: now } },
  )

  if (released.modifiedCount === 0) return false
  try {
    await cancelReminder({ userId: loop.userId, sessionId: loop.sessionId }, reminderId)

    return true
  } catch {
    // Already being delivered: point back at it, so the sweep counts it and stops there.
    await loops().updateOne(
      { _id: loop._id, reminderId: { $exists: false } },
      { $set: { reminderId } },
    )

    return false
  }
}
