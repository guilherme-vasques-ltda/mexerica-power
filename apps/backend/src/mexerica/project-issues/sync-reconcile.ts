// Brings one Task's issue up to date, held by a lease so only one server writes for it at a time.
import { randomUUID } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { normalizeLanguage } from '@/mexerica/error-copy'
import { savedLanguage } from '@/mexerica/push-copy'

import { checkTask, SyncStop } from './sync-gate'
import { dueKeys, sendFacts } from './sync-facts'
import { issueFor } from './sync-issue'
import { pullLanded } from './sync-landed'
import { taskLinks } from './sync-store'
import { findTrabalho } from './sync-trabalho'

import type { Landed } from './sync-landed'
import type { TaskLink } from './sync-store'
import type { LinearDeps } from '../linear/connections'
import type { WithId } from 'mongodb'

export type SyncDeps = { linear?: LinearDeps; landed?: Landed }

const LEASE_MS = 2 * 60_000
const ACTIVE_MS = 60_000
const QUIET_MS = 60 * 60_000
const FIRST_RETRY_MS = 30_000
const MAX_RETRY_MS = 60 * 60_000

export const GIVE_UP_MS = 7 * 24 * 60 * 60_000

type Id = WithId<TaskLink>['_id']

async function claim(_id: Id, now: Date) {
  const holder = randomUUID()
  const task = await taskLinks().findOneAndUpdate(
    {
      _id,
      gaveUp: { $ne: true },
      nextAttemptAt: { $lte: now },
      $or: [{ 'lease.until': { $exists: false } }, { 'lease.until': { $lte: now } }],
    },
    { $set: { lease: { holder, until: new Date(now.getTime() + LEASE_MS) } } },
    { returnDocument: 'after' },
  )

  return task && { task, holder }
}

/** Settles, without writing anything, what could be told now. */
async function close(_id: Id, now: Date) {
  const task = await taskLinks().findOne({ _id })
  const row = task && (await findTrabalho(task.teamId, task.sessionId))

  if (!task?.issueId || !row) return
  const { issueId, generation } = task
  const facts = dueKeys(task, row, issueId).map((key) => ({
    key,
    issueId,
    generation,
    status: 'closed' as const,
    at: now,
  }))

  if (facts.length > 0) await taskLinks().updateOne({ _id }, { $push: { facts: { $each: facts } } })
}

/** A settled ledger is looked at often only while its Task was lately active. */
const idleWait = (lastActiveAt: Date, now: Date) =>
  now.getTime() - lastActiveAt.getTime() < QUIET_MS ? ACTIVE_MS : QUIET_MS

/** The longer the work has been waited for, the less often it is asked about. */
function waitingSet(task: TaskLink, now: Date): Partial<TaskLink> {
  const since = task.waitingSince ?? now
  const wait = Math.min(Math.max(now.getTime() - since.getTime(), ACTIVE_MS), QUIET_MS)

  return { waitingSince: since, nextAttemptAt: new Date(now.getTime() + wait) }
}

type Outcome = { waiting: true } | { waiting: false; wait: number | null }

async function run(task: WithId<TaskLink>, deps: SyncDeps, now: Date): Promise<Outcome> {
  const ready = await checkTask(task)
  const { owner, row, link } = ready
  const language =
    normalizeLanguage((await savedLanguage(owner.userId)) ?? row.metadata?.locale) ?? 'en'
  const fetch = deps.linear?.fetch
  const { issueId, wait } = await issueFor({ task, ready, language, now, fetch })

  if (!issueId) return { waiting: false, wait }
  const fresh = await taskLinks().findOne({ _id: task._id })

  if (!fresh || dueKeys(fresh, row, issueId).length === 0) return { waiting: false, wait: null }
  const waiting = await sendFacts({
    target: { task: fresh, issueId, fetch },
    row,
    orgId: link.orgId,
    language,
    landed: deps.landed ?? pullLanded,
  })

  return waiting ? { waiting: true } : { waiting: false, wait: null }
}

const retryAfterOf = (error: AppError) =>
  ((error.details as { retryAfter?: number | null } | undefined)?.retryAfter ?? 0) * 1000

function failureOf(task: TaskLink, error: unknown, now: Date): Partial<TaskLink> {
  const known = error instanceof SyncStop || error instanceof AppError

  if (!known) logError('mexerica.project_issues.sync_failed', error)
  const attempts = task.attempts + 1
  const failingSince = task.failingSince ?? now
  const backoff = Math.min(FIRST_RETRY_MS * 2 ** (attempts - 1), MAX_RETRY_MS)
  const delay = Math.max(backoff, error instanceof AppError ? retryAfterOf(error) : 0)

  return {
    attempts,
    failingSince,
    lastError: known ? error.code : 'sync_failed',
    gaveUp: now.getTime() - failingSince.getTime() >= GIVE_UP_MS,
    nextAttemptAt: new Date(now.getTime() + delay),
  }
}

const cleared = { attempts: 0, failingSince: null, lastError: null }

export async function reconcileTask(_id: Id, deps: SyncDeps, now = new Date()) {
  const claimed = await claim(_id, now)

  if (!claimed) return
  const { task, holder } = claimed
  const conversation = await agentConversations().findOne(
    { teamId: task.teamId, sessionId: task.sessionId },
    { projection: { lastActiveAt: 1 } },
  )

  if (!conversation) {
    await taskLinks().deleteOne({ _id })

    return
  }
  const later = (wait: number | null) =>
    new Date(now.getTime() + (wait ?? idleWait(conversation.lastActiveAt, now)))
  let set: Partial<TaskLink>

  try {
    const outcome = await run(task, deps, now)

    set = {
      ...cleared,
      ...(outcome.waiting
        ? waitingSet(task, now)
        : { waitingSince: null, nextAttemptAt: later(outcome.wait) }),
    }
  } catch (error) {
    const stop =
      error instanceof SyncStop
        ? error.kind
        : error instanceof AppError && error.code === 'linear_not_found'
          ? 'closed'
          : 'pending'

    if (stop === 'pending') set = failureOf(task, error, now)
    else {
      if (stop === 'closed') await close(_id, now)
      set = { ...cleared, nextAttemptAt: later(null) }
    }
  }
  const held = { _id, 'lease.holder': holder }
  // An event that arrived while this ran keeps it due.
  const kept = await taskLinks().updateOne(
    { ...held, wokenAt: task.wokenAt ?? (null as never) },
    { $set: { ...set, lease: null } },
  )

  if (kept.matchedCount === 0)
    await taskLinks().updateOne(held, {
      $set: { ...set, lease: null, nextAttemptAt: new Date(0) },
    })
}
