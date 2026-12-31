// Turning the unplanned intervals of an account into what its workspace has to read back: the
// channels it already has and the threads it follows.
import { ObjectId } from 'mongodb'

import { inboxAccounts } from '../store'

import { slackRecovery } from './recovery-store'
import { slackThreads } from './store'
import { unwant, want } from './sweep-store'

import type { InboxAccountRow } from '../store'
import type { RecoveryRow, SweepPlan } from './recovery-store'
import type { Wanted } from './sweep-store'

export const WINDOW_MS = 24 * 60 * 60_000
/** Read past both ends: Slack's clock is not this one, and a repeat changes nothing. */
const MARGIN_MS = 60_000

const tsOf = (at: number) => `${Math.floor(at / 1000)}.${String(at % 1000).padStart(3, '0')}000`

async function wantedBy(accountId: string, oldest: string, latest: string): Promise<Wanted[]> {
  const threads = await slackThreads().find({ accountId }).toArray()
  const channels = [...new Set(threads.map((each) => each.channelId))]

  return [
    ...channels.map((channelId) => ({ channelId, threadTs: '', oldest, latest })),
    ...threads
      .filter((each) => each.following)
      .map(({ channelId, threadTs }) => ({ channelId, threadTs, oldest, latest })),
  ]
}

export async function planAccount(
  row: RecoveryRow,
  account: InboxAccountRow,
  now: number,
): Promise<void> {
  // An interval still open ahead is read once it is over.
  const due = row.gaps.filter((each) => each.to.getTime() <= now)

  if (due.length === 0) return
  const start = Math.min(...due.map((each) => each.from.getTime()))
  const end = Math.max(...due.map((each) => each.to.getTime()))
  const from = Math.max(start, now - WINDOW_MS)

  // Nothing of it is inside the window when it ends before it.
  if (end > from) {
    // Never before the account existed here.
    const oldest = tsOf(Math.max(from - MARGIN_MS, account.createdAt.getTime()))
    const wanted = await wantedBy(row.accountId, oldest, tsOf(end + MARGIN_MS))

    await want(account.workspaceId, row.accountId, wanted)
  }
  const earliest = (other?: Date) => new Date(Math.min(start, other?.getTime() ?? start))
  const last = (other?: Date) => new Date(Math.max(end, other?.getTime() ?? end))
  const plan: SweepPlan = {
    from: new Date(Math.min(from, row.plan?.from.getTime() ?? from)),
    to: last(row.plan?.to),
    noticeFrom: earliest(row.plan?.noticeFrom),
    noticeTo: last(row.plan?.noticeTo),
    truncated: from > start || row.plan?.truncated === true,
  }

  // Only the intervals planned here are taken: one that arrived meanwhile stays.
  await slackRecovery().updateOne(
    { accountId: row.accountId },
    { $set: { plan }, $pullAll: { gaps: due } },
  )
}

/** Every account with an interval to plan, before anything is read, so they share what they can. */
export async function planAll(now: number) {
  const rows = await slackRecovery()
    .find({ 'gaps.to': { $lte: new Date(now) } })
    .toArray()

  for (const row of rows) {
    const account = await inboxAccounts().findOne({ _id: new ObjectId(row.accountId) })

    if (!account) {
      await slackRecovery().deleteOne({ accountId: row.accountId })
      await unwant([row.accountId])
    } else if (account.status === 'active') {
      await planAccount(row, account, now)
    }
  }
}
