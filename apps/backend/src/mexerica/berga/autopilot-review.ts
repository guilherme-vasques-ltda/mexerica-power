// The stored side of the monthly question: counting the notices opened and taking the answer.
import { z } from 'zod'

import { AppError } from '@/lib/errors'
import { zv } from '@/lib/validate'

import { PAUSE_REASON_UNSET } from './autopilot-guards-policy'
import { REVIEW_CLOSED } from './autopilot-review-policy'
import { recordScheduleEvent } from './autopilot-schedule-events'
import { autopilotSettings } from './autopilot-scheduler-store'
import { normalizeAutopilotScope } from './autopilot-settings-policy'
import { autopilotProposals } from './autopilot-store'

import type { AutopilotProposalView } from './autopilot-store'
import type { Scope } from './proposal-store'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { Hono } from 'hono'

const reviewAnswer = z
  .object({ askedAt: z.string().datetime(), decision: z.enum(['keep', 'pause']) })
  .strict()

export type AutopilotReviewAnswer = z.infer<typeof reviewAnswer>

/** Adds the scheduled notices shown for the first time to the period's count. */
export async function countOpenedNotices(
  scope: Scope,
  shown: readonly Pick<AutopilotProposalView, 'id' | 'analyzedAt'>[],
  readThrough: Date | undefined,
): Promise<void> {
  const normalized = normalizeAutopilotScope(scope)
  const ids = shown
    .filter((item) => !readThrough || Date.parse(item.analyzedAt) > readThrough.getTime())
    .map((item) => item.id)
  const opened = await autopilotProposals().countDocuments({
    ...normalized,
    _id: { $in: ids },
    scheduled: true,
  })

  if (opened > 0) {
    await autopilotSettings().updateOne(normalized, { $inc: { reviewOpened: opened } })
  }
}

/** Takes the answer to the question the member saw; an older or answered one changes nothing. */
export async function answerAutopilotReview(
  scope: Scope,
  { askedAt, decision }: AutopilotReviewAnswer,
  now = new Date(),
): Promise<{ ok: true }> {
  const pause = decision === 'pause'
  const updated = await autopilotSettings().updateOne(
    {
      ...normalizeAutopilotScope(scope),
      scheduleEnabled: true,
      paused: false,
      'reviewAsk.at': new Date(askedAt),
    },
    pause
      ? {
          $set: { paused: true, reviewHeldAt: now, updatedAt: now },
          $unset: {
            nextScanAt: '',
            scanLeaseId: '',
            scanDueAt: '',
            ...PAUSE_REASON_UNSET,
            ...REVIEW_CLOSED,
          },
          $inc: { revision: 1 },
        }
      : { $unset: REVIEW_CLOSED },
  )

  if (updated.modifiedCount !== 1) {
    throw new AppError(
      409,
      'berga_autopilot_review_closed',
      'This question was already answered or replaced. Refresh and try again.',
    )
  }
  await recordScheduleEvent(scope, { event: pause ? 'review_paused' : 'review_kept' }, now)

  return { ok: true }
}

export function registerAutopilotReview(app: Hono<{ Variables: TeamAuthVariables }>) {
  app.post('/autopilot/review', zv('json', reviewAnswer), async (c) =>
    c.json(
      await answerAutopilotReview(
        { teamId: c.get('teamId'), userId: c.get('userId') },
        c.req.valid('json'),
      ),
    ),
  )
}
