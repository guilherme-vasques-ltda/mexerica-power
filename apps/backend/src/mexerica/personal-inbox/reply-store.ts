// What is kept of each reply: ids, a hash of the text and where it stands. It expires once settled.
import { db } from '@/lib/db'

import type { Owner } from './store'
import type { InboxReplyRefusal } from './types'
import type { Collection, ObjectId } from 'mongodb'

export type InboxReplyRow = Owner & {
  _id: ObjectId
  /** Named by the app, so a repeat of the request is recognised. */
  operationId: string
  accountId: string
  generation: number
  key: string
  textHash: string
  /** `posting`: it was let through to post, until `postBy`. */
  state: 'sending' | 'posting' | 'sent' | 'unknown' | 'failed'
  postBy?: Date
  /** The source's id of the message, once known: it cannot stand for another reply. */
  message?: string
  /** Looked for after the send was over, and still not certain: the person may settle it. */
  confirmable?: true
  /** Present while it is not settled: one at a time for each account and item. */
  open?: true
  reason?: InboxReplyRefusal
  /** How far a check has read without finding it. */
  scannedTo?: string
  startedAt: Date
  updatedAt: Date
  expiresAt?: Date
}

export const inboxReplies = (): Collection<InboxReplyRow> =>
  db().collection<InboxReplyRow>('mexerica_inbox_replies')

let indexes: Promise<unknown> | null = null

export function repliesReady(): Promise<unknown> {
  indexes ??= Promise.all([
    inboxReplies().createIndex({ teamId: 1, userId: 1, operationId: 1 }, { unique: true }),
    inboxReplies().createIndex(
      { accountId: 1, key: 1 },
      { unique: true, partialFilterExpression: { open: true } },
    ),
    inboxReplies().createIndex({ userId: 1 }),
    inboxReplies().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}
