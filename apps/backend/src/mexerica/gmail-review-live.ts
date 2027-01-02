// The Gmail review (MEP-805) wired to this server: MongoDB, the live local and
// Composio checks, and the sweep that expires proposals and gives up on attempts
// that ran out of time. The sweep never sends.
import { randomUUID } from 'node:crypto'

import { config } from '@/config'
import { logError } from '@/lib/observability'

import { readRemoteState, sendOnce } from './gmail-review-composio'
import { recipientSource } from './gmail-review-recipient'
import { liveLocalState } from './gmail-review-local'
import { STUCK_AFTER_MS, createGmailReviewService } from './gmail-review-service'
import { gmailReviewSealer } from './gmail-review-sealing'
import { gmailReviewStore } from './gmail-review-store'
import { withGmailSuspension } from './gmail-suspension'

import type { ContentSealer } from './gmail-review-sealing'

/** On with the flag and a key to seal pending messages with; never stored in clear. */
export const reviewEnabledWith = (flag: boolean, sealer: Pick<ContentSealer, 'available'>) =>
  flag && sealer.available()

/** Off: no new proposal or decision; receipts can still be read and data still expires. */
export const gmailReviewEnabled = () =>
  reviewEnabledWith(config.mexericaGmailReview.enabled, gmailReviewSealer)

export const liveGmailReviewService = createGmailReviewService({
  store: gmailReviewStore,
  recipientSource,
  local: withGmailSuspension(liveLocalState),
  remote: (local) => readRemoteState(local),
  send: (body, timeoutMs) => sendOnce(body, timeoutMs),
  now: () => Date.now(),
  newId: () => randomUUID(),
})

const SWEEP_EVERY_MS = 60_000

export function startGmailReviewSweep(): () => void {
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      await gmailReviewStore.expirePending()
      await gmailReviewStore.giveUpStuck(STUCK_AFTER_MS)
    } catch (error) {
      logError('mexerica.gmail_review.sweep_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_EVERY_MS)

  timer.unref()
  void sweep()

  return () => {
    clearInterval(timer)
  }
}
