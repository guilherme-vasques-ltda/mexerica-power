// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { computerWaitRecheckAt } from './rules'

import type { PendingUserMessage } from '@/lib/agent/pending-message-types'

const QUICK_REFUSALS = 3
const REFUSED_WAIT_MS = 5 * 60_000
// Memory frees up whenever a reply ends there, and the computer itself waits before refusing.
const MEMORY_WAIT_MS = 30_000
// A reset can come early (a raised limit) with nothing to release the queue; look hourly.
const USAGE_WAIT_MS = 60 * 60_000

export function retrySchedule(
  queued: PendingUserMessage,
  {
    usage,
    memory = false,
    offlineSince,
  }: {
    usage: PendingUserMessage['usageHold'] | false
    memory?: boolean
    offlineSince: string | undefined
  },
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
  const resetAhead = reset > now
  // Out of usage with no reset ahead, each wait doubles, up to the hourly look. Only such refusals
  // in a row count, not the busy tries or known resets before them.
  const unknownTries = usage && !resetAhead ? (queued.usageHold?.unknownTries ?? 0) + 1 : 0
  const doublings = Math.max(0, unknownTries - QUICK_REFUSALS)
  const wait = Math.min(REFUSED_WAIT_MS * 2 ** doublings, USAGE_WAIT_MS)
  // A send held for an offline computer (MEP-796) looks again now and then; its reconnect wakes it sooner.
  const held = queued.computerWait && offlineSince ? queued.computerWait : undefined
  const retryAfter = resetAhead
    ? new Date(reset).toISOString()
    : (held && computerWaitRecheckAt(held, now)) ||
      (memory && new Date(now + MEMORY_WAIT_MS).toISOString()) ||
      (waited && new Date(now + wait).toISOString()) ||
      undefined

  const usageHold = usage ? { ...usage, ...(unknownTries && { unknownTries }) } : undefined

  return { attempts, awayTries: awayTries || undefined, now, retryAfter, usageHold }
}
