// Where a reply stands: what a row says, and the only ways it moves on.
import { inboxReplies } from './reply-store'

import type { InboxReplyRow } from './reply-store'
import type { InboxReplyRefusal } from './types'

/** A send still marked `sending` this long after it started died with its process. */
export const STALE_MS = 60_000
/** How long a post may still go out once it was started: well past the request's own timeout. */
export const POST_MS = 30_000
/** Not finding a message only counts once the source had this long to show it. */
export const GRACE_MS = 90_000
/** A settled reply is kept this long; one not confirmed stays until it is. */
export const KEPT_MS = 7 * 24 * 60 * 60_000

export type ReplyResult = {
  operationId: string
  state: 'sending' | 'sent' | 'unknown' | 'failed'
  /** `unrecorded`: there is nothing about this operation here, so only the source can tell. */
  reason?: InboxReplyRefusal | 'unrecorded'
  /** The person may now say what they found at the source. */
  canResolve?: true
}

export function resultOf(row: InboxReplyRow): ReplyResult {
  const { operationId, state, reason, confirmable } = row

  return {
    operationId,
    state: state === 'posting' ? 'sending' : state,
    ...(reason && { reason }),
    ...(state === 'unknown' && confirmable && { canResolve: true }),
  }
}

/** Nothing can still be on its way from the process that started it. */
export const stale = (row: InboxReplyRow, now: number) =>
  (row.state === 'sending' && now - row.startedAt.getTime() >= STALE_MS) ||
  (row.state === 'posting' && now >= (row.postBy?.getTime() ?? 0))

/** When the send is over, whatever became of it. */
export const deadlineOf = (row: InboxReplyRow) =>
  row.postBy?.getTime() ?? row.startedAt.getTime() + STALE_MS

export async function settle(
  row: InboxReplyRow,
  change: {
    state: 'sent' | 'unknown' | 'failed'
    reason?: InboxReplyRefusal
    scannedTo?: string
    message?: string
    confirmable?: true
  },
  now: number,
): Promise<ReplyResult> {
  const open = change.state === 'unknown'
  const updated = await inboxReplies().findOneAndUpdate(
    // What was seen sent is the truth, whatever was concluded meanwhile.
    { _id: row._id, ...(change.state !== 'sent' && { open: true }) },
    {
      $set: {
        ...change,
        updatedAt: new Date(now),
        ...(open ? { open } : { expiresAt: new Date(now + KEPT_MS) }),
      },
      ...(!open && { $unset: { open: '' as const } }),
    },
    { returnDocument: 'after' },
  )

  return resultOf(updated ?? (await inboxReplies().findOne({ _id: row._id })) ?? row)
}

/**
 * Takes the turn away from a send that is not posting any more: it can no longer post. False when
 * it took another step first.
 */
export async function abandon(row: InboxReplyRow, now: number): Promise<boolean> {
  const taken = await inboxReplies().updateOne(
    { _id: row._id, state: row.state, ...(row.postBy && { postBy: row.postBy }) },
    { $set: { state: 'unknown', updatedAt: new Date(now) } },
  )

  return taken.matchedCount === 1
}

/**
 * The one swap that lets a send post: nothing concluded it meanwhile. `again` for the same process
 * trying once more with a renewed token, which keeps the turn it already has.
 */
export async function claimPost(row: InboxReplyRow, now: number, again: boolean): Promise<boolean> {
  const claimed = await inboxReplies().updateOne(
    { _id: row._id, state: again ? 'posting' : 'sending', open: true },
    { $set: { state: 'posting', postBy: new Date(now + POST_MS), updatedAt: new Date(now) } },
  )

  return claimed.matchedCount === 1
}
