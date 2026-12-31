// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { computerWaitRecheckAt } from './rules'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const QUICK_REFUSALS = 3
const REFUSED_WAIT_MS = 5 * 60_000
// A reset can come early (a raised limit) with nothing to release the queue; look hourly.
const USAGE_WAIT_MS = 60 * 60_000

export function retrySchedule(
  queued: PendingUserMessage,
  {
    usage,
    offlineSince,
  }: { usage: PendingUserMessage['usageHold'] | false; offlineSince: string | undefined },
) {
  // Each try has its own number, which says whether the agent got it (queue-delivery).
  const attempts = (queued.attempts ?? 0) + 1
  // One that found the computer away is no refusal: the count of those starts over.
  const awayTries = offlineSince ? attempts - 1 : queued.awayTries
  const now = Date.now()
  // Each try reads the whole history. A runtime still refusing after a few quick
  // ones is busy for minutes, so every replica's backstop and retry wait it out.
  // A known end of the wait, such as a usage reset, is waited out from the first try.
  const waited = attempts - (awayTries ?? 0) >= QUICK_REFUSALS
  const reset = Math.min(Date.parse((usage || undefined)?.until ?? ''), now + USAGE_WAIT_MS)
  // A send held for an offline computer (MEP-796) looks again now and then; its reconnect wakes it sooner.
  const held = queued.computerWait && offlineSince ? queued.computerWait : undefined
  const retryAfter =
    reset > now
      ? new Date(reset).toISOString()
      : (held && computerWaitRecheckAt(held, now)) ||
        (waited && new Date(now + REFUSED_WAIT_MS).toISOString()) ||
        undefined

  return { attempts, awayTries: awayTries || undefined, now, retryAfter }
}
