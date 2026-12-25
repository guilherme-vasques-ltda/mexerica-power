// Runs one round: reads both sides, writes down what is about to be created, then does it. Losing
// the lease, a pause or a disconnect stops it before the next write.
import { randomUUID } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { MAX_COMMANDS, runCommands } from '../api'
import { connectionOf } from '../connections'
import { todoistSyncs } from '../store'
import { notConnected, reconnect, withToken } from '../tokens'

import { applyLocal } from './local'
import { commandFor, settleLocal, settleRemote } from './ops'
import { planRound } from './plan'
import { Halted, readSides } from './sides'

import type { LocalOp, RemoteOp, Round } from './plan-types'
import type { SyncLink, SyncProblem } from './types'
import type { Item } from '../../personal-tasks/model'
import type { Owner } from '../connections'
import type { TodoistConnection } from '../store'
import type { TodoistDeps } from '../tokens'

export const EVERY_MS = 2 * 60_000
const MAX_WAIT_MS = 60 * 60_000
const LEASE_MS = 3 * 60_000
/** How many local changes are made between two renewals of the lease. */
const LOCAL_STEP = 25
/** Failures in a row before the person is told; one alone is usually a passing outage. */
const TELL_AFTER = 3

/** The link was paused, removed or taken over: nothing more is written. */
class Stopped extends Error {}

async function save(link: SyncLink, leaseId: string, round: Pick<Round, 'pairs' | 'held'>) {
  const saved = await todoistSyncs().updateOne(
    { _id: link._id, state: 'active', 'lease.id': leaseId },
    {
      $set: {
        pairs: round.pairs,
        held: round.held.slice(0, 100),
        'lease.until': new Date(Date.now() + LEASE_MS),
      },
    },
  )

  if (saved.matchedCount === 0) throw new Stopped()
}

async function runRemote(
  connection: TodoistConnection,
  link: SyncLink,
  ops: RemoteOp[],
  deps: TodoistDeps,
  checkpoint: () => Promise<void>,
) {
  for (let at = 0; at < ops.length; at += MAX_COMMANDS) {
    const batch = ops.slice(at, at + MAX_COMMANDS)
    // Built once: a repeat after a renewed token carries the same ids.
    const commands = batch.map((op) => commandFor(op, link.project.id))
    const results = await withToken(connection, deps, (token) =>
      runCommands({ token, fetch: deps.fetch }, commands),
    )

    batch.forEach((op, index) => {
      const result = results[index]

      if (result) settleRemote(op, result)
    })
    await checkpoint()
  }
}

async function runLocal(
  owner: Owner,
  link: SyncLink,
  ops: LocalOp[],
  items: Item[],
  checkpoint: () => Promise<void>,
): Promise<boolean> {
  const current = new Map(items.map((item) => [item.id, item]))
  let full = false

  for (const [index, op] of ops.entries()) {
    if (index > 0 && index % LOCAL_STEP === 0) await checkpoint()
    if (full && op.kind === 'create') continue
    const result = await applyLocal(owner, op, current, link.listId)

    if (result === 'done') settleLocal(op)
    if (result === 'full') full = true
  }

  return full
}

/** One whole round; answers the problem to show, if any. */
async function runRound(link: SyncLink, leaseId: string, deps: TodoistDeps) {
  const owner = { teamId: link.teamId, userId: link.userId, membership: link.membership }
  const connection = await connectionOf(owner, 'sync')

  if (!connection) throw notConnected()
  if (connection.subject !== link.subject || connection.status !== 'active') throw reconnect()
  const sides = await readSides(
    owner,
    connection,
    {
      projectId: link.project.id,
      listId: link.listId,
      pairs: link.pairs,
      since: (link.syncedAt ?? link.createdAt).getTime(),
    },
    deps,
  )
  const plan = planRound({
    ...sides,
    listId: link.listId,
    pairs: link.pairs,
    now: deps.now?.() ?? Date.now(),
  })
  const checkpoint = () => save(link, leaseId, plan)

  // Every task about to be created is on record before either side is asked to create it.
  await checkpoint()
  await runRemote(connection, link, plan.remote, deps, checkpoint)
  const full = await runLocal(owner, link, plan.local, sides.items, checkpoint)

  await checkpoint()

  return { full, project: sides.project.name, changes: plan.remote.length + plan.local.length }
}

/** Takes the link for one round; null when it is not due, paused, or another round has it. */
async function claim(filter: Record<string, unknown>, now: number) {
  const lease = { id: randomUUID(), until: new Date(Date.now() + LEASE_MS) }
  const link = await todoistSyncs().findOneAndUpdate(
    {
      ...filter,
      state: 'active',
      $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: new Date(now) } }],
    },
    { $set: { lease } },
    { sort: { nextAt: 1 }, returnDocument: 'after' },
  )

  return link && { link, leaseId: lease.id }
}

const problemOf = (error: unknown, failures: number): SyncProblem | null => {
  if (error instanceof Halted) return error.problem
  if (
    error instanceof AppError &&
    ['todoist_reconnect', 'todoist_not_connected'].includes(error.code)
  )
    return 'reconnect'

  return failures >= TELL_AFTER ? 'failed' : null
}

/** Runs one claimed or matching link once. False when there was none to run. */
export async function runOne(
  filter: Record<string, unknown>,
  deps: TodoistDeps = {},
): Promise<boolean> {
  const now = deps.now?.() ?? Date.now()
  const claimed = await claim(filter, now)

  if (!claimed) return false
  const { link, leaseId } = claimed
  const mine = { _id: link._id, 'lease.id': leaseId }

  try {
    const done = await runRound(link, leaseId, deps)

    await todoistSyncs().updateOne(mine, {
      $set: {
        'project.name': done.project,
        problem: done.full ? 'full' : null,
        failures: 0,
        syncedAt: new Date(now),
        nextAt: new Date(now + EVERY_MS),
      },
      $unset: { lease: '' },
    })
    if (done.changes > 0) logEvent('info', 'mexerica.todoist.sync', { changes: done.changes })
  } catch (error) {
    if (error instanceof Stopped) {
      await todoistSyncs().updateOne(mine, { $unset: { lease: '' } })

      return true
    }
    const failures = link.failures + 1
    const wait = Math.min(EVERY_MS * 2 ** Math.min(failures, 6), MAX_WAIT_MS)

    logEvent('warn', 'mexerica.todoist.sync_failed', {
      reason:
        error instanceof AppError ? error.code : error instanceof Halted ? error.problem : 'error',
      failures,
    })
    await todoistSyncs().updateOne(mine, {
      $set: {
        problem: problemOf(error, failures),
        // What others wrote meanwhile comes in only after the person sees it in a new preview.
        ...(error instanceof Halted && error.problem === 'project_shared'
          ? { state: 'paused' as const }
          : {}),
        failures,
        nextAt: new Date(now + wait),
      },
      $unset: { lease: '' },
    })
  }

  return true
}

const BATCH = 25

/** The links due for a round, one after the other, up to a limit per call. */
export async function runDue(deps: TodoistDeps = {}): Promise<number> {
  const now = deps.now?.() ?? Date.now()

  for (let count = 0; count < BATCH; count++) {
    if (!(await runOne({ nextAt: { $lte: new Date(now) } }, deps))) return count
  }

  return BATCH
}
