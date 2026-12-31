// Read, dismissed and snoozed live here only and hold up to one version of an item: new activity
// brings the row back. The mark sent replaces one on another version, newer or older, since a source
// may take activity back.
import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'

import { accountNotFound, ownedAccount } from './accounts'
import { inboxMarks } from './store'

import type { InboxMarkRow, Owner } from './store'
import type { UpdateFilter } from 'mongodb'

export const MARK_ACTIONS = ['read', 'unread', 'dismiss', 'snooze', 'restore'] as const

export type MarkInput = {
  accountId: string
  key: string
  version: number
  action: (typeof MARK_ACTIONS)[number]
  until?: string
}

export const keyOf = (accountId: string, ref: string) => `${accountId}:${ref}`

export function refOf(accountId: string, key: string): string {
  const prefix = keyOf(accountId, '')

  if (!key.startsWith(prefix) || key.length === prefix.length) throw accountNotFound()

  return key.slice(prefix.length)
}

function changeOf({ action, until }: MarkInput, now: number): UpdateFilter<InboxMarkRow> {
  if (action === 'read') return { $set: { read: true } }
  if (action === 'unread') return { $set: { read: false } }
  if (action === 'dismiss') return { $set: { dismissed: true }, $unset: { snoozedUntil: '' } }
  if (action === 'restore') return { $unset: { dismissed: '', snoozedUntil: '' } }
  const snoozedUntil = new Date(until ?? '')

  if (Number.isNaN(snoozedUntil.getTime()) || snoozedUntil.getTime() <= now) {
    throw new AppError(400, 'invalid_request', 'Choose a time ahead')
  }

  return { $set: { snoozedUntil }, $unset: { dismissed: '' } }
}

export async function setMark(owner: Owner, input: MarkInput, now = Date.now()): Promise<void> {
  const { accountId, key, version } = input

  await ownedAccount(owner, accountId)
  refOf(accountId, key)
  const change = changeOf(input, now)

  const write = async () => {
    await inboxMarks().deleteOne({ accountId, key, version: { $ne: version } })
    await inboxMarks().updateOne(
      { accountId, key, version },
      { ...change, $set: { ...change.$set, updatedAt: new Date(now) }, $setOnInsert: owner },
      { upsert: true },
    )
  }

  await write().catch((error: unknown) => {
    // Another mark on the same item was written in between: this one goes over it.
    if (!(error instanceof MongoServerError && error.code === 11_000)) throw error

    return write()
  })
}

export async function marksOf(owner: Owner, accountIds: string[]) {
  const rows = await inboxMarks()
    .find({ ...owner, accountId: { $in: accountIds } })
    .toArray()

  return new Map(rows.map((row) => [row.key, row]))
}

/** The item as the person left it, or null when they dismissed this version. */
export function markedItem<T extends { version: number }>(item: T, mark?: InboxMarkRow) {
  const held = mark && item.version <= mark.version ? mark : undefined

  if (held?.dismissed) return null

  return {
    ...item,
    read: held?.read === true,
    ...(held?.snoozedUntil && { snoozedUntil: held.snoozedUntil.toISOString() }),
  }
}
