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
import {
  abandon,
  claimPost,
  deadlineOf,
  GRACE_MS,
  POST_MS,
  resultOf,
  settle,
  stale,
} from './reply-state'
import { inboxReplies, repliesReady } from './reply-store'
import { inboxAccounts } from './store'
import { withAccess } from './tokens'
import { InboxError } from './types'

import type { ReplyResult } from './reply-state'
import type { InboxReplyRow } from './reply-store'
import type { InboxAccountRow, Owner } from './store'
import type { InboxDeps, InboxReplies, InboxSendOutcome } from './types'

export { GRACE_MS, POST_MS, STALE_MS } from './reply-state'
export type { ReplyResult } from './reply-state'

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

type ReplyInput = {
  accountId: string
  operationId: string
  key: string
  text: string
  /** Whether the person saw that the destination is shared with another company. */
  shared?: boolean
}

/** The same id gives the same result; with another text or destination it is refused. */
async function same(row: InboxReplyRow, input: ReplyInput, textHash: string, now: number) {
  if (row.accountId !== input.accountId || row.key !== input.key || row.textHash !== textHash) {
    throw new AppError(409, 'personal_inbox_reply_conflict', 'That operation was another reply')
  }

  if (!stale(row, now)) return resultOf(row)
  await abandon(row, now)

  return resultOf((await inboxReplies().findOne({ _id: row._id })) ?? row)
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
  }
  const before = await inboxReplies().findOne({ accountId, key, open: true })

  if (before && stale(before, now)) await abandon(before, now)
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

const refusalOf = ({ kind }: InboxError) => {
  if (kind === 'failed') return 'unreachable' as const

  return kind === 'rate_limited' ? ('rate_limited' as const) : ('access' as const)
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
  // Asked right before posting: the last moment the send can still be stopped.
  let turn = false
  const stillCurrent = async () => {
    const current = await inboxAccounts().findOne({ ...owner, _id: account._id })
    const same = current?.status === 'active' && current.generation === account.generation

    if (!same) return false
    turn = await claimPost(opened.row, now(), turn)

    return turn
  }
  const seenShared = input.shared === true
  let outcome: InboxSendOutcome

  try {
    const reply = { ref, text: clean(text), operationId, seenShared, stillCurrent }
    const sent = await withAccess(account._id, deps, (access) => replies.send(access, reply, deps))

    outcome = sent.value
  } catch (error) {
    // A source only throws before anything was posted; anything else is not known.
    outcome =
      error instanceof InboxError
        ? { state: 'failed', reason: refusalOf(error) }
        : { state: 'unknown' }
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
    rows.map((row) => {
      const state = stale(row, now) ? ('unknown' as const) : resultOf(row).state
      const canResolve = resultOf(row).canResolve

      return [row.key, { operationId: row.operationId, state, ...(canResolve && { canResolve }) }]
    }),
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

  if (!row) return { operationId, state: 'unknown', reason: 'unrecorded', canResolve: true }
  const now = deps.now?.() ?? Date.now()
  const onItsWay = row.state === 'sending' || row.state === 'posting'

  if (!row.open || (onItsWay && !stale(row, now))) return resultOf(row)
  // It took another step while this was being decided.
  if (onItsWay && !(await abandon(row, now))) return checkReply(owner, operationId, deps)

  return lookFor(owner, row, deps, now)
}

/** Ids of messages already known to be other replies: none of them can stand for this one. */
const takenBy = async ({ accountId, key, operationId }: InboxReplyRow) =>
  new Set(
    await inboxReplies().distinct('message', {
      accountId,
      key,
      operationId: { $ne: operationId },
      message: { $exists: true },
    }),
  )

async function lookFor(
  owner: Owner,
  row: InboxReplyRow,
  deps: InboxDeps,
  now: number,
): Promise<ReplyResult> {
  const { operationId } = row
  const account = await ownedAccount(owner, row.accountId)
  const replies = repliesOf(account)
  const taken = await takenBy(row)
  // A message carrying a mark is only ever the reply that mark names.
  const matches = (text: string, mark?: string, message?: string) =>
    mark !== undefined
      ? mark === operationId
      : !(message && taken.has(message)) && hashOf(operationId, text) === row.textHash
  const look = {
    ref: refOf(row.accountId, row.key),
    since: row.startedAt.getTime(),
    from: row.scannedTo,
    matches,
    taken: (message: string) => taken.has(message),
  }
  const unsure = (scannedTo?: string) =>
    settle(
      row,
      {
        state: 'unknown',
        ...(scannedTo && { scannedTo }),
        ...(now >= deadlineOf(row) && { confirmable: true }),
      },
      now,
    )
  let found: Awaited<ReturnType<InboxReplies['find']>>

  try {
    if (account.status !== 'active') return await unsure()
    const read = await withAccess(account._id, deps, (access) => replies.find(access, look, deps))

    found = read.value
  } catch (error) {
    if (!(error instanceof InboxError)) throw error

    return unsure()
  }
  if (found.found) {
    return settle(row, { state: 'sent', ...(found.message && { message: found.message }) }, now)
  }
  const tried = row.postBy ? row.postBy.getTime() - POST_MS : row.startedAt.getTime()

  if (found.complete && now - tried >= GRACE_MS) {
    return settle(row, { state: 'failed', reason: 'not_found' }, now)
  }

  return unsure(found.complete ? undefined : found.from)
}
