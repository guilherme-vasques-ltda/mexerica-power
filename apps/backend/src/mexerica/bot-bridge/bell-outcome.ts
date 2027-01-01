// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { withTransaction } from '@/lib/db'

import { RING_CHECKS, RING_GAP_MS } from './bell-rules'
import { saveReceipts } from './receipts'
import { bridgeLinks } from './store'

import type { Bell } from './bell-rules'
import type { Link } from './store'
import type { UpdateFilter } from 'mongodb'

type Due = Link & { bell: Bell }
export type Delivery = { ok: true } | { ok: false; failed: 'rejected' | 'unreachable' }
export const releaseClaim = { 'bell.claim': '', 'bell.claimUntil': '' } as const

function myClaim(link: Due) {
  return { _id: link._id, 'bell.claim': link.bell.claim, revoked: { $ne: true as const } }
}

/** A test scheduled or a message that arrived while the worker was deciding stays due. */
export async function rescheduleBell(link: Due, update: UpdateFilter<Link>) {
  const mine = myClaim(link)
  const seen = link.turns.map((turn) => turn.id)
  const saved = await bridgeLinks().updateOne(
    {
      ...mine,
      'bell.testResult.id': link.bell.testResult?.id ?? { $exists: false },
      turns: { $not: { $elemMatch: { id: { $nin: seen } } } },
    },
    update,
  )

  if (!saved.matchedCount)
    await bridgeLinks().updateOne(mine, { $unset: { ...releaseClaim, 'bell.attempts': '' } })
}

export async function recordRing(
  link: Due,
  sent: Delivery,
  ids: string[],
  now: Date,
  attempts: number,
) {
  const recordedAt = new Date()
  const mine = myClaim(link)
  const accepted = sent.ok && ids.length > 0
  const previousHour = link.bell.hour
  const sameHour =
    previousHour && now.getTime() - previousHour.start.getTime() < 3_600_000
      ? previousHour
      : undefined
  const minutes = RING_CHECKS[attempts - 1] ?? RING_CHECKS[2]

  await withTransaction(async (session) => {
    const current = await bridgeLinks().findOne(mine, { session, projection: { bell: 1 } })

    if (!current?.bell) return
    const test = current.bell.testResult
    const testing = test?.status === 'scheduled'
    const completed = testing && test.id === link.bell.testResult?.id
    const pendingTest = testing && !completed
    const testOnlyFailure = !sent.ok && completed && ids.length === 0
    const saved = await bridgeLinks().findOneAndUpdate(
      mine,
      {
        $set: {
          'bell.attemptedAt': recordedAt,
          ...(!current.bell.off && {
            'bell.attempts': pendingTest ? 0 : attempts,
            'bell.lastAttemptIds': ids,
            'bell.dueAt': new Date(
              pendingTest ? recordedAt.getTime() + RING_GAP_MS : now.getTime() + minutes * 60_000,
            ),
          }),
          'bell.hour': { start: sameHour?.start ?? now, count: (sameHour?.count ?? 0) + 1 },
          ...(sent.ok ? { 'bell.notifiedAt': recordedAt } : { 'bell.failed': sent.failed }),
          ...(testOnlyFailure && { 'bell.testOnlyFailure': true as const }),
          ...(completed && {
            'bell.testResult': {
              ...test,
              status: sent.ok ? 'accepted' : sent.failed,
              completedAt: recordedAt,
            },
          }),
          ...(accepted && { 'turns.$[target].noticeAcceptedAt': recordedAt }),
        },
        $unset: {
          ...releaseClaim,
          ...(!pendingTest && { 'bell.test': '' as const }),
          ...(sent.ok ? { 'bell.failed': '' } : {}),
          ...(!testOnlyFailure && { 'bell.testOnlyFailure': '' as const }),
        },
      },
      {
        session,
        returnDocument: 'after',
        ...(accepted && {
          arrayFilters: [
            {
              'target.id': { $in: ids },
              'target.expiresAt': { $gt: recordedAt },
              'target.state': { $ne: 'canceled' },
              'target.noticeAcceptedAt': { $exists: false },
            },
          ],
        }),
      },
    )

    if (saved && accepted)
      await saveReceipts(
        saved,
        saved._id,
        saved.turns.filter(
          (turn) =>
            turn.noticeAcceptedAt?.getTime() === recordedAt.getTime() && ids.includes(turn.id),
        ),
        session,
      )
  })
}
