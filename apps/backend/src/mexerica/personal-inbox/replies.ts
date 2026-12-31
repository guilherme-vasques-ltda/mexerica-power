// A reply sent in the person's name, once. The app names the operation; the server records it
// before anything leaves, never the text, and when the answer does not come back it only looks for
// the message at the source. It never sends again by itself. No source is named here.
import { createHash } from 'node:crypto'
import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { ownedAccount } from './accounts'
import { inboxUnavailable, requireProvider } from './availability'
import { refOf } from './marks'
import { inboxReplies, repliesReady } from './reply-store'
import { inboxAccounts } from './store'
import { withAccess } from './tokens'
import { InboxError } from './types'

import type { InboxReplyRow } from './reply-store'
import type { InboxAccountRow, Owner } from './store'
import type { InboxDeps, InboxReplies, InboxReplyRefusal, InboxSendOutcome } from './types'

/** A send still marked `sending` this long after it started died with its process. */
export const STALE_MS = 60_000
/** Not finding a message only counts once the source had this long to show it. */
export const GRACE_MS = 90_000
const KEPT_MS = 7 * 24 * 60 * 60_000

export type ReplyResult = {
  operationId: string
  state: InboxReplyRow['state']
  reason?: InboxReplyRefusal
}

const resultOf = ({ operationId, state, reason }: InboxReplyRow): ReplyResult => ({
  operationId,
  state,
  ...(reason && { reason }),
})

const clean = (text: string) => text.replaceAll('\r\n', '\n').trim()

const hashOf = (operationId: string, text: string) =>
  createHash('sha256')
    .update(`${operationId}\n${clean(text)}`)
    .digest('hex')

function repliesOf(row: InboxAccountRow): InboxReplies {
  const provider = requireProvider(row.source)

  if (!provider.replies) throw inboxUnavailable()

  return provider.replies
}

async function settle(
  row: InboxReplyRow,
  change: Pick<InboxReplyRow, 'state'> & { reason?: InboxReplyRefusal; scannedTo?: string },
  now: number,
): Promise<ReplyResult> {
  const open = change.state === 'unknown'
  const updated = await inboxReplies().findOneAndUpdate(
    // What was seen sent is the truth, whatever was concluded meanwhile.
    { _id: row._id, ...(change.state !== 'sent' && { open: true }) },
    {
      $set: { ...change, updatedAt: new Date(now), ...(open && { open }) },
      ...(!open && { $unset: { open: '' as const } }),
    },
    { returnDocument: 'after' },
  )

  return resultOf(updated ?? (await inboxReplies().findOne({ _id: row._id })) ?? row)
}

const stale = (row: InboxReplyRow, now: number) =>
  row.state === 'sending' && now - row.startedAt.getTime() >= STALE_MS

type ReplyInput = { accountId: string; operationId: string; key: string; text: string }

/** The same id gives the same result; with another text or destination it is refused. */
async function same(row: InboxReplyRow, input: ReplyInput, textHash: string, now: number) {
  if (row.accountId !== input.accountId || row.key !== input.key || row.textHash !== textHash) {
    throw new AppError(409, 'personal_inbox_reply_conflict', 'That operation was another reply')
  }

  return stale(row, now) ? settle(row, { state: 'unknown' }, now) : resultOf(row)
}

/** Records the operation, or gives back the one already recorded. */
async function open(
  owner: Owner,
  account: InboxAccountRow,
  input: ReplyInput,
  textHash: string,
  now: number,
): Promise<{ row: InboxReplyRow } | { done: ReplyResult }> {
  const { accountId, operationId, key } = input
  const row = {
    ...owner,
    operationId,
    accountId,
    key,
    textHash,
    generation: account.generation,
    state: 'sending' as const,
    open: true as const,
    startedAt: new Date(now),
    updatedAt: new Date(now),
    expiresAt: new Date(now + KEPT_MS),
  }

  await inboxReplies().updateMany(
    { accountId, key, state: 'sending', startedAt: { $lte: new Date(now - STALE_MS) } },
    { $set: { state: 'unknown' } },
  )
  try {
    const { insertedId } = await inboxReplies().insertOne({ ...row } as InboxReplyRow)

    return { row: { ...row, _id: insertedId } }
  } catch (error) {
    if (!(error instanceof MongoServerError && error.code === 11_000)) throw error
  }
  const existing = await inboxReplies().findOne({ ...owner, operationId })

  if (existing) return { done: await same(existing, input, textHash, now) }
  throw new AppError(409, 'personal_inbox_reply_busy', 'A reply to this item is not settled yet')
}

export async function sendReply(
  owner: Owner,
  input: ReplyInput,
  deps: InboxDeps = {},
): Promise<ReplyResult> {
  const { accountId, operationId, key, text } = input
  const account = await ownedAccount(owner, accountId)
  const replies = repliesOf(account)
  const ref = refOf(accountId, key)
  const textHash = hashOf(operationId, text)
  const now = () => deps.now?.() ?? Date.now()

  await repliesReady()
  const known = await inboxReplies().findOne({ ...owner, operationId })

  if (known) return same(known, input, textHash, now())
  if (account.status !== 'active') {
    throw new AppError(409, 'personal_inbox_reconnect', 'Connect this account again')
  }
  if (!replies.allowed(account.scopes)) {
    throw new AppError(403, 'personal_inbox_reply_not_allowed', 'Replying was not allowed')
  }
  const opened = await open(owner, account, input, textHash, now())

  if ('done' in opened) return opened.done
  const stillCurrent = async () => {
    const current = await inboxAccounts().findOne({ ...owner, _id: account._id })

    return current?.status === 'active' && current.generation === account.generation
  }
  let outcome: InboxSendOutcome

  try {
    const sent = await withAccess(account._id, deps, (access) =>
      replies.send(access, { ref, text: clean(text), operationId, stillCurrent }, deps),
    )

    outcome = sent.value
  } catch (error) {
    // A source only throws before anything was posted; anything else is not known.
    outcome =
      error instanceof InboxError ? { state: 'failed', reason: 'access' } : { state: 'unknown' }
  }
  logEvent('info', 'mexerica.personal_inbox.reply', {
    source: account.source,
    state: outcome.state,
  })

  return settle(opened.row, outcome, now())
}

/**
 * The replies not settled yet, by item key: any device of the person can check them, since the
 * check needs no text.
 */
export async function openReplies(owner: Owner, now: number) {
  await repliesReady()
  const rows = await inboxReplies()
    .find({ ...owner, open: true })
    .toArray()

  return new Map(
    rows.map((row) => [
      row.key,
      { operationId: row.operationId, state: stale(row, now) ? ('unknown' as const) : row.state },
    ]),
  )
}

/** Looks at the source for a reply whose answer never came. */
export async function checkReply(
  owner: Owner,
  operationId: string,
  deps: InboxDeps = {},
): Promise<ReplyResult> {
  await repliesReady()
  const row = await inboxReplies().findOne({ ...owner, operationId })

  if (!row) throw new AppError(404, 'personal_inbox_reply_missing', 'No such reply')
  const now = deps.now?.() ?? Date.now()

  if (!row.open || (row.state === 'sending' && !stale(row, now))) return resultOf(row)
  const account = await ownedAccount(owner, row.accountId)
  const replies = repliesOf(account)
  const matches = (text: string, mark?: string) =>
    mark === operationId || hashOf(operationId, text) === row.textHash
  const look = {
    ref: refOf(row.accountId, row.key),
    since: row.startedAt.getTime(),
    from: row.scannedTo,
    matches,
  }
  let found: Awaited<ReturnType<InboxReplies['find']>>

  try {
    if (account.status !== 'active') return await settle(row, { state: 'unknown' }, now)
    const read = await withAccess(account._id, deps, (access) => replies.find(access, look, deps))

    found = read.value
  } catch (error) {
    if (!(error instanceof InboxError)) throw error

    return settle(row, { state: 'unknown' }, now)
  }
  if (found.found) return settle(row, { state: 'sent' }, now)
  if (found.complete && now - row.startedAt.getTime() >= GRACE_MS) {
    return settle(row, { state: 'failed', reason: 'not_found' }, now)
  }

  return settle(
    row,
    { state: 'unknown', ...(!found.complete && found.from && { scannedTo: found.from }) },
    now,
  )
}
