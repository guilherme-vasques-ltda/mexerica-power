// The monthly question: after every 30 days with the automatic checks on, the member is asked to
// keep or pause them. Pure rules, no database; no answer changes nothing.
import { DAY } from './brief-policy'

export const REVIEW_PERIOD_MS = 30 * DAY

export type AutopilotReviewFields = {
  /** Start of the current period, moved forward by the time the checks spent stopped. */
  reviewSince?: Date
  /** When the checks stopped; that time does not count toward the period. */
  reviewHeldAt?: Date
  /** Automatic checks that ran in the current period. */
  reviewScans?: number
  /** Notices from automatic checks the member opened in the current period. */
  reviewOpened?: number
  /** The open question, with the counts of the period it closed. The next period replaces it. */
  reviewAsk?: { at: Date; scans: number; opened: number }
}

const counted = (field: string) => ({ $ifNull: [field, 0] })

/** The claim's step that opens the period and, once it is over, asks and starts the next one. */
export function reviewClaimStage(now: Date) {
  const over = {
    $lte: [{ $ifNull: ['$reviewSince', now] }, new Date(now.getTime() - REVIEW_PERIOD_MS)],
  }

  return {
    $set: {
      reviewSince: { $cond: [over, now, { $ifNull: ['$reviewSince', now] }] },
      reviewScans: { $cond: [over, 0, counted('$reviewScans')] },
      reviewOpened: { $cond: [over, 0, counted('$reviewOpened')] },
      reviewAsk: {
        $cond: [
          over,
          { at: now, scans: counted('$reviewScans'), opened: counted('$reviewOpened') },
          '$reviewAsk',
        ],
      },
    },
  }
}

export const countedScan = { reviewScans: { $add: [counted('$reviewScans'), 1] } }

/** Stopping the checks answers the question; the period waits for them to come back. */
export const REVIEW_CLOSED = { reviewAsk: '' } as const

/** What a settings change does to the period when it stops the checks or brings them back. */
export function reviewTransition(
  current: AutopilotReviewFields & { scheduleEnabled: boolean; paused: boolean },
  nextActive: boolean,
  now: Date,
): { set: Partial<AutopilotReviewFields>; unset: Record<string, ''> } {
  const { reviewSince, reviewHeldAt } = current

  if (!nextActive) {
    const wasActive = current.scheduleEnabled && !current.paused

    return { set: wasActive ? { reviewHeldAt: now } : {}, unset: REVIEW_CLOSED }
  }
  if (!reviewHeldAt) return { set: {}, unset: {} }
  const stopped = now.getTime() - reviewHeldAt.getTime()

  return {
    set: reviewSince ? { reviewSince: new Date(reviewSince.getTime() + stopped) } : {},
    unset: { reviewHeldAt: '' },
  }
}
