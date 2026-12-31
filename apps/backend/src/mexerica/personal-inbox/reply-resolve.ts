// The way out of a reply that stays unconfirmed: the person looked at the source and says what is
// there. Nothing is sent by this.
import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'

import { KEPT_MS, resultOf, settle } from './reply-state'
import { inboxReplies, repliesReady } from './reply-store'

import type { ReplyResult } from './reply-state'
import type { InboxReplyRow } from './reply-store'
import type { Owner } from './store'
import type { InboxDeps } from './types'

/** Remembers an operation nothing was known about, so a request that arrives late posts nothing. */
async function remember(owner: Owner, operationId: string, sent: boolean, now: number) {
  await inboxReplies().insertOne({
    ...owner,
    operationId,
    accountId: '',
    key: '',
    textHash: '',
    generation: 0,
    state: sent ? 'sent' : 'failed',
    startedAt: new Date(now),
    updatedAt: new Date(now),
    expiresAt: new Date(now + KEPT_MS),
  } as unknown as InboxReplyRow)
}

export async function resolveReply(
  owner: Owner,
  operationId: string,
  sent: boolean,
  deps: InboxDeps = {},
): Promise<ReplyResult> {
  await repliesReady()
  const now = deps.now?.() ?? Date.now()
  const concluded = sent
    ? ({ state: 'sent' } as const)
    : ({ state: 'failed', reason: 'not_found' } as const)
  const row = await inboxReplies().findOne({ ...owner, operationId })

  if (!row) {
    try {
      await remember(owner, operationId, sent, now)

      return { operationId, ...concluded }
    } catch (error) {
      // It arrived in between: that record is the one to answer about.
      if (!(error instanceof MongoServerError && error.code === 11_000)) throw error

      return resolveReply(owner, operationId, sent, deps)
    }
  }
  if (!row.open) return resultOf(row)
  if (row.state !== 'unknown' || !row.confirmable) {
    throw new AppError(409, 'personal_inbox_reply_unsettled', 'Check this reply first')
  }

  return settle(row, concluded, now)
}
