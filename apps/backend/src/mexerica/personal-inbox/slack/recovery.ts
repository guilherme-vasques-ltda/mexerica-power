// Reading back what was missed, only in channels the account already has: history for channels,
// replies for followed threads. One sweep per account at a time, and by default one request a
// minute per method, fifteen messages a page, a day back and a few pages per target. Accounts are
// swept side by side, a few at a time.
import { randomUUID } from 'node:crypto'
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import { inboxAccounts } from '../store'
import { withAccess } from '../tokens'
import { InboxError } from '../types'

import { applyMessage, readMessage } from './apply'
import { asAccount } from './client'
import { channelOf } from './lookups'
import { planFor } from './recovery-plan'
import { BEAT_MS, beat, noteFinished, recoveryReady, slackRecovery } from './recovery-store'
import { slackThreads } from './store'

import type { InboxAccountRow } from '../store'
import type { InboxAccess, InboxDeps } from '../types'
import type { RawMessage } from './apply'
import type { SweepTarget } from './recovery-store'

export const INTERVAL_MS = 60_000
export const PAGE = 15
export const MAX_PAGES = 8
/** A target Slack keeps failing is given up, so it does not hold back the others. */
export const MAX_FAILURES = 10
const LEASE_MS = 60_000
const CONCURRENCY = 16
const CHECK_MS = 60 * 60_000

/** `cut`: there was more, past the page cap. */
type Page = { messages: RawMessage[]; next: SweepTarget; cut: boolean }

async function readPage(access: InboxAccess, target: SweepTarget, deps: InboxDeps): Promise<Page> {
  const { channelId, threadTs, oldest, latest } = target
  const pages = target.pages + 1

  if (!(await channelOf(access, channelId, deps)).visible) {
    return { messages: [], next: { ...target, done: true }, cut: false }
  }
  const params = { channel: channelId, oldest, latest, limit: String(PAGE) }
  const reply = await asAccount(
    access,
    threadTs ? 'conversations.replies' : 'conversations.history',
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

  return {
    messages,
    cut: more && pages >= MAX_PAGES,
    next: {
      ...target,
      ...(edge && (threadTs ? { oldest: edge } : { latest: edge })),
      pages,
      done: !more || pages >= MAX_PAGES,
    },
  }
}

type Method = 'history' | 'replies'

const isThread = (method: Method) => method === 'replies'
const nextAtOf = (method: Method) =>
  method === 'history' ? ('nextHistoryAt' as const) : ('nextRepliesAt' as const)

/** No access ends the target; so does failing over and over, and then part was not read. */
async function noteFailure(
  held: Record<string, string>,
  at: number,
  target: SweepTarget,
  error: InboxError,
) {
  if (error.kind !== 'access' && error.kind !== 'failed') return
  const failures = (target.failures ?? 0) + 1
  const given = error.kind === 'failed' && failures >= MAX_FAILURES

  await slackRecovery().updateOne(held, {
    $set: {
      [`plan.targets.${at}.failures`]: failures,
      [`plan.targets.${at}.done`]: given || error.kind === 'access',
      ...(given && { 'plan.truncated': true }),
    },
  })
}

/** One request of one method for an account, if it is due and something is left. */
async function sweepOne(
  account: InboxAccountRow,
  leaseId: string,
  method: Method,
  deps: InboxDeps,
): Promise<void> {
  const accountId = account._id.toHexString()
  const held = { accountId, 'lease.id': leaseId }
  const row = await slackRecovery().findOne(held)
  const now = deps.now?.() ?? Date.now()
  const at = row?.plan?.targets.findIndex(
    (target) => !target.done && (target.threadTs !== '') === isThread(method),
  )

  if (!row?.plan || at === undefined || at < 0) return
  if ((row[nextAtOf(method)]?.getTime() ?? 0) > now) return
  const target = row.plan.targets[at]!
  const wait = (until: number) =>
    slackRecovery().updateOne(held, { $set: { [nextAtOf(method)]: new Date(until) } })
  let page: Page
  let generation: number

  // Written before asking: a process that dies mid-request does not ask again at once.
  await wait(now + INTERVAL_MS)
  try {
    const read = await withAccess(account._id, deps, (access) => readPage(access, target, deps))

    page = read.value
    generation = read.generation
  } catch (error) {
    if (!(error instanceof InboxError)) throw error
    if (error.retryAt) await wait(Math.max(error.retryAt, now + INTERVAL_MS))
    await noteFailure(held, at, target, error)

    return
  }
  // Signed in again, or reinstalled, while the page was read: it is not kept.
  const current = await inboxAccounts().findOne({ _id: account._id })

  if (current?.status !== 'active' || current.generation !== generation) return
  if (!(await slackRecovery().findOne(held))) return
  const followed = new Set(
    (await slackThreads().find({ accountId, following: true }).toArray()).map(
      (thread) => `${thread.channelId}:${thread.threadTs}`,
    ),
  )

  for (const raw of page.messages) {
    const message = readMessage(raw, target.channelId)

    if (!message) continue
    const inThread = followed.has(`${message.channelId}:${message.threadTs}`)

    await applyMessage(current, message, inThread, now)
  }
  await slackRecovery().updateOne(held, {
    $set: { [`plan.targets.${at}`]: page.next, ...(page.cut && { 'plan.truncated': true }) },
  })
}

export async function sweepAccount(accountId: string, deps: InboxDeps = {}): Promise<void> {
  const now = deps.now?.() ?? Date.now()
  const lease = { id: randomUUID(), until: new Date(now + LEASE_MS) }
  const leased = await slackRecovery().findOneAndUpdate(
    {
      accountId,
      $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: new Date(now) } }],
    },
    { $set: { lease, sweptAt: new Date(now) } },
    { returnDocument: 'after' },
  )

  if (!leased) return
  const held = { accountId, 'lease.id': lease.id }

  try {
    const account = await inboxAccounts().findOne({ _id: new ObjectId(accountId) })

    if (!account) {
      await slackRecovery().deleteOne(held)

      return
    }
    if (account.status !== 'active') return
    if (leased.gaps.length > 0) {
      const plan = await planFor(leased, account.createdAt, now)

      // Only the intervals planned here are taken: one that arrived meanwhile stays.
      await slackRecovery().updateOne(held, {
        $set: { plan },
        $pullAll: { gaps: leased.gaps },
      })
    }
    await sweepOne(account, lease.id, 'history', deps)
    await sweepOne(account, lease.id, 'replies', deps)
    await noteFinished(held, now)
  } finally {
    await slackRecovery().updateOne(held, { $unset: { lease: '' } })
  }
}

async function eachInParallel<T>(items: T[], work: (item: T) => Promise<unknown>) {
  let next = 0
  const worker = async () => {
    while (next < items.length) {
      await work(items[next++]!).catch((error: unknown) => {
        logError('mexerica.personal_inbox.slack.recovery', error)
      })
    }
  }

  await Promise.all(Array.from({ length: Math.min(CONCURRENCY, items.length) }, worker))
}

/**
 * An account with no thread has nothing that would ask Slack anything, so a token that ended
 * without its event would go unnoticed: it is asked about now and then.
 */
async function checkToken(accountId: string, deps: InboxDeps) {
  const now = new Date(deps.now?.() ?? Date.now())

  await slackRecovery().updateOne({ accountId }, { $set: { checkedAt: now } })
  if (await slackThreads().countDocuments({ accountId }, { limit: 1 })) return
  const account = await inboxAccounts().findOne({ _id: new ObjectId(accountId) })

  if (account?.status !== 'active') return
  await withAccess(account._id, deps, (access) => asAccount(access, 'auth.test', {}, deps))
}

/** A step for each account with something left to read, longest waiting first. */
async function sweep(deps: InboxDeps) {
  const pending = await slackRecovery()
    .find({ $or: [{ 'gaps.0': { $exists: true } }, { 'plan.targets.done': false }] })
    .sort({ sweptAt: 1 })
    .project<{ accountId: string }>({ accountId: 1 })
    .toArray()

  await eachInParallel(pending, ({ accountId }) => sweepAccount(accountId, deps))
  const before = new Date((deps.now?.() ?? Date.now()) - CHECK_MS)
  const unchecked = await slackRecovery()
    .find({ $or: [{ checkedAt: { $exists: false } }, { checkedAt: { $lte: before } }] })
    .project<{ accountId: string }>({ accountId: 1 })
    .toArray()

  await eachInParallel(unchecked, ({ accountId }) => checkToken(accountId, deps))
}

/** One turn of both, for the suites: the server runs each on a timer of its own. */
export async function recoveryTick(deps: InboxDeps = {}): Promise<void> {
  await recoveryReady()
  await beat(deps.now?.() ?? Date.now())
  await sweep(deps)
}

function every(ms: number, work: () => Promise<unknown>) {
  let running = false
  const turn = () => {
    if (running) return
    running = true
    void work()
      .catch((error: unknown) => logError('mexerica.personal_inbox.slack.recovery', error))
      .finally(() => {
        running = false
      })
  }

  setInterval(turn, ms).unref()
  setTimeout(turn, 0).unref()
}

export function startSlackRecovery(): void {
  // The sign of life never waits for a sweep: a long one must not read as silence.
  every(BEAT_MS, () => beat(Date.now()))
  every(BEAT_MS, async () => {
    await recoveryReady()
    await sweep({})
  })
}
