// What is left to read after a silence: one cursor per known channel and followed thread.
import { slackThreads } from './store'

import type { RecoveryRow, SweepPlan, SweepTarget } from './recovery-store'

export const WINDOW_MS = 24 * 60 * 60_000
/** Read past both ends: Slack's clock is not this one, and a repeat changes nothing. */
const MARGIN_MS = 60_000

const tsOf = (at: number) => `${Math.floor(at / 1000)}.${String(at % 1000).padStart(3, '0')}000`

const sameTarget = (a: SweepTarget, channelId: string, threadTs: string) =>
  a.channelId === channelId && a.threadTs === threadTs

/**
 * Adds the unplanned intervals to what is left to read, for every known channel and followed
 * thread. Cursors already moved stay where they are; a target not started yet just grows.
 */
export async function planFor(row: RecoveryRow, since: Date, now: number): Promise<SweepPlan> {
  const start = Math.min(...row.gaps.map((each) => each.from.getTime()))
  const end = Math.max(...row.gaps.map((each) => each.to.getTime()))
  const windowStart = now - WINDOW_MS
  const from = Math.max(start, windowStart)
  // Never before the account existed here.
  const oldest = tsOf(Math.max(from - MARGIN_MS, since.getTime()))
  const latest = tsOf(end + MARGIN_MS)
  const left = (row.plan?.targets ?? []).filter((target) => !target.done)
  const expired = left.filter((target) => Number(target.latest) * 1000 <= windowStart)
  const targets = left.filter((target) => !expired.includes(target))
  const add = (channelId: string, threadTs: string) => {
    const waiting = targets.find((t) => t.pages === 0 && sameTarget(t, channelId, threadTs))

    if (!waiting) {
      // Done at once when nothing of the interval is inside the window.
      targets.push({ channelId, threadTs, oldest, latest, pages: 0, done: end <= from })

      return
    }
    if (Number(oldest) < Number(waiting.oldest)) waiting.oldest = oldest
    if (Number(latest) > Number(waiting.latest)) waiting.latest = latest
    waiting.done = false
  }
  const threads = await slackThreads().find({ accountId: row.accountId }).toArray()

  for (const channelId of [...new Set(threads.map((each) => each.channelId))].sort((a, b) =>
    a.localeCompare(b),
  ))
    add(channelId, '')
  for (const thread of threads.filter((each) => each.following))
    add(thread.channelId, thread.threadTs)
  const earliest = (other?: Date) => new Date(Math.min(start, other?.getTime() ?? start))
  const last = (other?: Date) => new Date(Math.max(end, other?.getTime() ?? end))

  return {
    from: new Date(Math.min(from, row.plan?.from.getTime() ?? from)),
    to: last(row.plan?.to),
    noticeFrom: earliest(row.plan?.noticeFrom),
    noticeTo: last(row.plan?.noticeTo),
    truncated: from > start || expired.length > 0 || row.plan?.truncated === true,
    targets,
  }
}
