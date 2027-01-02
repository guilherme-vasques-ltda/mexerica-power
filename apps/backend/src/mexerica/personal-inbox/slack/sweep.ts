// One page of one workspace's queue: read with the token of an account that sees the channel, then
// given to each account waiting for it, after that account's own token confirms the channel.
import { ObjectId } from 'mongodb'

import { inUse } from '../pilot'
import { inboxAccounts } from '../store'
import { withAccess } from '../tokens'
import { InboxError } from '../types'

import { asAccount } from './client'
import { eachInParallel } from './each'
import { channelOf } from './lookups'
import { claimTurn, INTERVAL_MS } from './pace'
import { WINDOW_MS } from './recovery-plan'
import { giveBack, slackRecovery } from './recovery-store'
import { slackThreads } from './store'
import { slackSweeps } from './sweep-store'
import { applyPage } from './sweep-apply'

import type { InboxAccountRow } from '../store'
import type { InboxAccess, InboxDeps } from '../types'
import type { RawMessage } from './apply'
import type { SweepRow } from './sweep-store'

export const PAGE = 15
export const MAX_PAGES = 8
/** A target Slack keeps failing is given up, so it does not hold back the others. */
export const MAX_FAILURES = 10
/** Accounts tried for one turn before it is left for the next. */
const READERS = 5

export type Queue = { workspaceId: string; thread: boolean }

const methodOf = (thread: boolean) => (thread ? 'conversations.replies' : 'conversations.history')

/** `cut`: there was more, past the page cap. */
type Page = {
  messages: RawMessage[]
  cursor?: { oldest: string } | { latest: string }
  cut: boolean
}

/** Null when this account does not see the channel. */
async function readPage(
  access: InboxAccess,
  target: SweepRow,
  deps: InboxDeps,
): Promise<Page | null> {
  const { channelId, threadTs, oldest, latest } = target

  if (!(await channelOf(access, channelId, deps)).visible) return null
  const params = { channel: channelId, oldest, latest, limit: String(PAGE) }
  const reply = await asAccount(
    access,
    methodOf(threadTs !== ''),
    threadTs ? { ...params, ts: threadTs } : params,
    deps,
  )
  const all = Array.isArray(reply.messages) ? (reply.messages as RawMessage[]) : []
  // Replies always bring the parent, inside the interval or not.
  const messages = all.filter((message) => {
    const at = typeof message.ts === 'string' ? Number(message.ts) : Number.NaN

    return at > Number(oldest) && at < Number(latest)
  })
  const stamps = messages
    .map((message) => message.ts as string)
    .sort((a, b) => Number(a) - Number(b))
  // History comes newest first and shrinks from the end; replies come oldest first.
  const edge = threadTs ? stamps.at(-1) : stamps[0]
  const more = reply.has_more === true && edge !== undefined
  const within = more && target.pages + 1 < MAX_PAGES

  return {
    messages,
    cut: more && !within,
    ...(within && { cursor: threadTs ? { oldest: edge } : { latest: edge } }),
  }
}

/** Part of what these accounts were waiting for is not going to be read. */
export const notReadInFull = (accountIds: string[]) =>
  slackRecovery().updateMany(
    { accountId: { $in: accountIds }, plan: { $exists: true } },
    { $set: { 'plan.truncated': true } },
  )

async function giveUp(target: SweepRow) {
  await notReadInFull(target.need)
  await slackSweeps().deleteOne({ _id: target._id })
}

/** An account signed out meanwhile, or whose team no longer has the Inbox, gets the interval back, for when it is signed in again. */
async function waiting(target: SweepRow): Promise<InboxAccountRow[]> {
  const accounts = await inboxAccounts()
    .find({ _id: { $in: target.need.map((id) => new ObjectId(id)) } })
    .toArray()
  const active = accounts.filter(inUse)
  const out = accounts.filter((account) => !inUse(account))

  if (out.length > 0) {
    const ids = out.map((account) => account._id.toHexString())
    const at = (ts: string) => Math.floor(Number(ts) * 1000)

    await giveBack(ids, at(target.oldest), at(target.latest))
    await slackSweeps().updateOne({ _id: target._id }, { $pull: { need: { $in: ids } } })
  }

  return active
}

type Read = { page: Page; reader: InboxAccountRow; generation: number }

/** Asks with one account after another until one can read; undefined when the turn ends without. */
async function readWithAny(
  target: SweepRow,
  accounts: InboxAccountRow[],
  deps: InboxDeps,
): Promise<Read | undefined> {
  const able = accounts.filter((each) => !target.skip?.includes(each._id.toHexString()))

  // Nobody waiting for it can read it: there is nothing of theirs there.
  if (able.length === 0) {
    await slackSweeps().deleteOne({ _id: target._id })

    return undefined
  }
  const cannot = (reader: InboxAccountRow) =>
    slackSweeps().updateOne({ _id: target._id }, { $addToSet: { skip: reader._id.toHexString() } })

  for (const reader of able.slice(0, READERS)) {
    try {
      const read = await withAccess(reader._id, deps, (access) => readPage(access, target, deps))

      if (read.value) return { page: read.value, reader, generation: read.generation }
      await cannot(reader)
    } catch (error) {
      if (!(error instanceof InboxError)) throw error
      if (error.kind === 'access') await cannot(reader)
      else if (error.kind === 'failed') {
        if (target.failures + 1 >= MAX_FAILURES) await giveUp(target)
        else await slackSweeps().updateOne({ _id: target._id }, { $inc: { failures: 1 } })

        return undefined
      } else if (error.kind === 'rate_limited') {
        return undefined
      }
      // `auth`: the account was marked to sign in again, and another one reads.
    }
  }

  return undefined
}

/**
 * The same page again, later and only for the accounts it could not be written for; after too many
 * tries they are told it was not read.
 */
async function retryFor(target: SweepRow, missed: string[], now: number) {
  const failures = target.failures + 1

  if (failures >= MAX_FAILURES) await notReadInFull(missed)
  else {
    const after = new Date(now + failures * INTERVAL_MS)

    await slackSweeps().insertOne({ ...target, _id: new ObjectId(), need: missed, failures, after })
  }
  await slackSweeps().updateOne({ _id: target._id }, { $pull: { need: { $in: missed } } })
}

/** What fell out of the day that is read back, and says so to who was waiting. */
async function expire(queue: Queue, now: number) {
  const before = `${Math.floor((now - WINDOW_MS) / 1000)}.000000`
  const old = await slackSweeps()
    .find({ workspaceId: queue.workspaceId, latest: { $lte: before } })
    .toArray()

  await eachInParallel(old, giveUp)
}

/** One request of one method for one workspace, if its turn is free. */
export async function sweepQueue(queue: Queue, deps: InboxDeps): Promise<void> {
  const { workspaceId, thread } = queue
  const now = deps.now?.() ?? Date.now()

  await expire(queue, now)
  const where = {
    workspaceId,
    threadTs: thread ? { $ne: '' } : '',
    after: { $not: { $gt: new Date(now) } },
  }

  if (!(await slackSweeps().countDocuments(where, { limit: 1 }))) return
  if (!(await claimTurn(workspaceId, methodOf(thread), now))) return
  // The one longest without a turn; marked as started before asking, so nobody joins it midway.
  const target = await slackSweeps().findOneAndUpdate(
    where,
    { $set: { sweptAt: new Date(now), started: true } },
    { sort: { sweptAt: 1 }, returnDocument: 'after' },
  )

  if (!target) return
  const accounts = await waiting(target)

  if (accounts.length === 0) {
    await slackSweeps().deleteOne({ _id: target._id })

    return
  }
  const background = { ...deps, background: true as const }
  const read = await readWithAny(target, accounts, background)

  if (!read) return
  const { page, reader, generation } = read
  // Signed in again, or reinstalled, while the page was read: it is not kept.
  const current = await inboxAccounts().findOne({ _id: reader._id })

  if (!current || !inUse(current) || current.generation !== generation) return
  const followed = await slackThreads()
    .find({ accountId: { $in: target.need }, channelId: target.channelId, following: true })
    .toArray()

  const missed = await applyPage(
    target.channelId,
    page.messages,
    accounts,
    followed,
    reader,
    background,
  )

  if (page.cut) await notReadInFull(target.need)
  if (missed.length > 0) await retryFor(target, missed, now)
  if (!page.cursor || missed.length === accounts.length) {
    await slackSweeps().deleteOne({ _id: target._id })
  } else {
    await slackSweeps().updateOne(
      { _id: target._id },
      { $set: { ...page.cursor, failures: 0 }, $inc: { pages: 1 } },
    )
  }
}
