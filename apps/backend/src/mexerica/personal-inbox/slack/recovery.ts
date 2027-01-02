// Reading back what was missed, only in channels the accounts already have: history for channels,
// replies for followed threads. The queue is the workspace's, since Slack's limits are: one request
// a minute per method, fifteen messages a page, a day back and a few pages per target.
import { ObjectId } from 'mongodb'

import { logError } from '@/lib/observability'

import { inUse } from '../pilot'
import { inboxAccounts } from '../store'
import { withAccess } from '../tokens'

import { asAccount } from './client'
import { eachInParallel } from './each'
import { paceReady } from './pace'
import { planAll } from './recovery-plan'
import { BEAT_MS, beat, noteFinished, recoveryReady, slackRecovery } from './recovery-store'
import { sweepQueue } from './sweep'
import { slackSweeps, sweepsReady } from './sweep-store'

import type { InboxDeps } from '../types'
import type { Queue } from './sweep'

export { MAX_FAILURES, MAX_PAGES, PAGE } from './sweep'

/** A token nothing has used for this long is asked about. */
const CHECK_MS = 60 * 60_000

const ready = () => Promise.all([recoveryReady(), sweepsReady(), paceReady()])

/** One call that worked says the token still holds; a token that ended without its event does not. */
async function checkToken(accountId: string, deps: InboxDeps) {
  const now = new Date(deps.now?.() ?? Date.now())

  await slackRecovery().updateOne({ accountId }, { $set: { checkedAt: now } })
  const account = await inboxAccounts().findOne({ _id: new ObjectId(accountId) })

  if (!account || !inUse(account)) return
  await withAccess(account._id, deps, (access) => asAccount(access, 'auth.test', {}, deps))
}

async function checkTokens(deps: InboxDeps) {
  const before = new Date((deps.now?.() ?? Date.now()) - CHECK_MS)
  const older = (field: string) => ({
    $or: [{ [field]: { $exists: false } }, { [field]: { $lte: before } }],
  })
  const unproven = await slackRecovery()
    .find({ broken: false, $and: [older('provenAt'), older('checkedAt')] })
    .project<{ accountId: string }>({ accountId: 1 })
    .toArray()

  await eachInParallel(unproven, ({ accountId }) => checkToken(accountId, deps))
}

/** A turn for each workspace and method with something left to read. */
async function sweep(deps: InboxDeps) {
  await planAll(deps.now?.() ?? Date.now())
  const queues = await slackSweeps()
    .aggregate<{ _id: Queue }>([
      {
        $group: { _id: { workspaceId: '$workspaceId', thread: { $ne: ['$threadTs', ''] } } },
      },
    ])
    .toArray()

  await eachInParallel(queues, ({ _id }) => sweepQueue(_id, deps))
  await noteFinished(deps.now?.() ?? Date.now())
  await checkTokens(deps)
}

/** One turn of both, for the suites: the server runs each on a timer of its own. */
export async function recoveryTick(deps: InboxDeps = {}): Promise<void> {
  await ready()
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
    await ready()
    await sweep({})
  })
}
