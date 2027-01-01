// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { DAY, localDay } from '../berga/brief-policy'

import type { Quote, Pointer } from './evidence'
import type { ReviewDueDeps } from './scheduler'

/** First instant of another calendar day. A local night can skip midnight
 * or be an hour longer, so adding 24 hours would drift. */
export function nextNight(now: Date, timeZone: string) {
  const date = new Intl.DateTimeFormat('en-CA', { timeZone })
  const day = date.format(now)
  let lo = now.getTime()
  let hi = lo + 2 * DAY

  while (hi - lo > 1) {
    const mid = Math.floor((hi + lo) / 2)

    if (date.format(mid) === day) lo = mid
    else hi = mid
  }

  return new Date(hi)
}

export function previousDay(now: Date, timeZone: string) {
  const today = localDay(now, timeZone)
  let end = nextNight(new Date(now.getTime() - 3 * DAY), timeZone)
  let start = end

  while (localDay(end, timeZone) < today) {
    start = end
    end = nextNight(start, timeZone)
  }

  return { start, end, day: localDay(start, timeZone) }
}

export async function dreamingDue(deps: ReviewDueDeps) {
  const controls = deps.controls()

  if (!controls) return
  for (let n = 0; n < 4; n++) {
    const now = deps.now()
    const dreamClaim = new Date(now.getTime() + 3600000)
    const account = await deps
      .settings()
      .findOneAndUpdate(
        { dreamingEnabled: true, paused: false, nextDream: { $lte: now } },
        { $set: { nextDream: dreamClaim } },
        { sort: { nextDream: 1 }, returnDocument: 'after' },
      )

    if (!account) break
    await controls.scan(
      { userId: account.userId, teamId: account.teamId },
      { revision: account.revision, dreamClaim },
    )
  }
}

// Older statements can attest the original, but a replacement needs a signal
// from the reviewed day. Keep existing pending suggestions until decided.
export function nightlyEvidence(
  item: { kind: string; refs: Pointer[] } | undefined,
  quotes: Quote[],
  since: Date,
) {
  if (!item) return false
  if (item.kind === 'stale') return true
  // Earlier citations may attest the original, never a new replacement.
  const latest = item.refs.at(-1)

  if (!latest) return false
  const refs = item.kind === 'conflict' || item.kind === 'correction' ? [latest] : item.refs

  return quotes.some(
    (q) =>
      q.at >= since &&
      refs.some((ref) => ref.id.equals(q.pointer.id) && ref.hash === q.pointer.hash),
  )
}
