// MEP-1783: the record of the items an automation handled, and the counts of each run.
import { delegationThreadId } from '@/lib/agent/delegation-thread-id'
import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'
import { logError } from '@/lib/observability'
import { sameTeam } from '@/mexerica/team-data/sign-in-erasure'

import { KEEP_MS, OPENING_LEASE_MS, itemId, planItem } from './item'
import { jobBegan, leftTrace } from './started'

import type { Item, ItemOutcome, ItemPlan, JobReport, TriggerItem } from './item'
import type { ItemRun } from './run'
import type { ThreadActor } from '@/lib/agent/thread-bridge'
import type { Collection } from 'mongodb'

export const TRIGGER_ITEMS_COLLECTION = 'mexerica_trigger_items'

export const triggerItems = (): Collection<TriggerItem> =>
  db().collection<TriggerItem>(TRIGGER_ITEMS_COLLECTION)

export async function setupTriggerItemIndexes(): Promise<void> {
  const c = triggerItems()

  await c.createIndex({ triggerId: 1, seenAt: -1 }, { name: 'trigger_items_list' })
  await c.createIndex({ triggerId: 1, 'run.id': 1 }, { name: 'trigger_items_run' })
  await c.createIndex({ jobId: 1 }, { name: 'trigger_items_job', sparse: true })
  await c.createIndex({ sessionId: 1 }, { name: 'trigger_items_session' })
  await c.createIndex({ teamId: 1 }, { name: 'trigger_items_team' })
  await c.createIndex({ userId: 1 }, { name: 'trigger_items_owner' })
  await c.createIndex({ deleteAt: 1 }, { name: 'trigger_items_expire', expireAfterSeconds: 0 })
}

export type RunCounts = Record<ItemOutcome, number>

export async function runCounts(triggerId: string, runId: string): Promise<RunCounts> {
  const counts: RunCounts = { new: 0, redone: 0, already: 0, failed: 0, left: 0 }
  const rows = await triggerItems()
    .aggregate<{ _id: ItemOutcome; count: number }>([
      { $match: { triggerId, 'run.id': runId } },
      { $group: { _id: '$run.outcome', count: { $sum: 1 } } },
    ])
    .toArray()

  for (const { _id, count } of rows) counts[_id] = count

  return counts
}

/** How the jobs of these items ended, as they reported it. */
export async function jobReports(rows: readonly (TriggerItem | null)[]) {
  const ids = rows.flatMap((row) => row?.jobId ?? [])
  const jobs = ids.length
    ? await agentConversations()
        .find({ sessionId: { $in: ids } }, { projection: { sessionId: 1, taskReport: 1 } })
        .toArray()
    : []

  return new Map<string, JobReport>(
    jobs.flatMap((job) => (job.taskReport ? [[job.sessionId, job.taskReport.status]] : [])),
  )
}

const seen = (run: ItemRun, outcome: ItemOutcome, now: Date) => ({
  run: { id: run.runId, at: run.at, outcome },
  seenAt: now,
  deleteAt: new Date(now.getTime() + KEEP_MS),
})

/** Marks items as seen by this run without handling them; what the run already did stands. */
export async function markSeen(
  run: ItemRun,
  actor: ThreadActor,
  items: readonly Item[],
  outcome: 'already' | 'failed' | 'left',
  now = new Date(),
): Promise<void> {
  if (!items.length) return
  await triggerItems().bulkWrite(
    items.flatMap(({ key, version }) => {
      const _id = itemId(run.triggerId, key)

      return [
        {
          updateOne: {
            filter: { _id, 'run.id': { $ne: run.runId } },
            update: {
              $set: { ...seen(run, outcome, now), ...(outcome === 'failed' && { told: true }) },
            },
          },
        },
        // An item handled before its source gave a version starts to be followed by it.
        ...(outcome === 'already' && version !== undefined
          ? [
              {
                updateOne: {
                  filter: { _id, version: { $exists: false } },
                  update: { $set: { version } },
                },
              },
            ]
          : []),
        ...(outcome === 'left'
          ? [
              {
                updateOne: {
                  filter: { _id },
                  update: {
                    $setOnInsert: {
                      triggerId: run.triggerId,
                      sessionId: actor.sessionId,
                      userId: actor.userId,
                      teamId: actor.teamId,
                      key,
                      state: 'waiting' as const,
                      serial: 0,
                      tries: 0,
                      ...seen(run, outcome, now),
                    },
                  },
                  upsert: true,
                },
              },
            ]
          : []),
      ]
    }),
    { ordered: true },
  )
}

export type Claimed = { row: TriggerItem; before: TriggerItem | null; requestId: string }

/** Takes the item for this call. Null when another call took it first. */
export async function claimItem(
  run: ItemRun,
  actor: ThreadActor,
  item: Item,
  before: TriggerItem | null,
  plan: Extract<ItemPlan, { do: 'open' }>,
  now = new Date(),
): Promise<Claimed | null> {
  const _id = itemId(run.triggerId, item.key)
  const serial = (before?.serial ?? 0) + 1
  const requestId = `item:${_id.slice(0, 32)}:${String(serial)}`
  const version = item.version ?? before?.version
  const row: TriggerItem = {
    _id,
    triggerId: run.triggerId,
    sessionId: actor.sessionId,
    userId: actor.userId,
    teamId: actor.teamId,
    key: item.key,
    ...(version === undefined ? {} : { version }),
    state: 'opening',
    jobId: delegationThreadId(actor, requestId),
    serial,
    tries: plan.tries + 1,
    leaseUntil: new Date(now.getTime() + OPENING_LEASE_MS),
    ...(before?.handledAt ? { handledAt: before.handledAt } : {}),
    ...seen(run, plan.as, now),
  }

  if (!before) {
    const { upsertedCount } = await triggerItems()
      .updateOne({ _id }, { $setOnInsert: row }, { upsert: true })
      .catch((error: unknown) => {
        if ((error as { code?: number }).code === 11000) return { upsertedCount: 0 }
        throw error
      })

    return upsertedCount ? { row, before, requestId } : null
  }
  const { modifiedCount } = await triggerItems().replaceOne(
    { _id, serial: before.serial, state: before.state },
    row,
  )

  return modifiedCount ? { row, before, requestId } : null
}

/** Its job is running, for this version: the item is handled. */
export async function settleOpened(
  { _id, serial }: TriggerItem,
  version?: string,
  now = new Date(),
): Promise<void> {
  await triggerItems().updateOne(
    { _id, serial, state: 'opening' },
    {
      $set: { state: 'opened', handledAt: now, ...(version === undefined ? {} : { version }) },
      $unset: { leaseUntil: '' },
    },
  )
}

/** Nobody can tell whether its job began: the item waits for the person, who can check the job. */
export async function leaveToPerson({ _id, serial }: TriggerItem): Promise<void> {
  await triggerItems().updateOne(
    { _id, serial, state: 'opening' },
    { $set: { state: 'failed', 'run.outcome': 'failed' }, $unset: { leaseUntil: '' } },
  )
}

/** Nothing ran: the item is as it was, only marked as failed in this run. It uses no try. */
export async function undoClaim({ row, before }: Claimed): Promise<void> {
  const { jobId: _jobId, leaseUntil: _leaseUntil, ...rest } = row
  const previous: TriggerItem = before ?? { ...rest, state: 'waiting', tries: 0 }

  await triggerItems().replaceOne(
    { _id: row._id, serial: row.serial, state: 'opening' },
    {
      ...previous,
      serial: row.serial,
      run: { ...row.run, outcome: 'failed' },
      seenAt: row.seenAt,
      deleteAt: row.deleteAt,
    },
  )
}

/**
 * A job's first message never ran to the end. A later run tries again by itself only when the job
 * left no trace; one that stopped partway, or that cannot be told, waits for the person.
 */
export async function noteItemJobFailed(
  jobId: string,
  messageIds: readonly string[],
): Promise<void> {
  if (!messageIds.includes(`delegation-${jobId}`)) return
  try {
    const traced = await leftTrace(jobId).catch((error: unknown) => {
      logError('mexerica.item_jobs.trace_failed', error, { session_id: jobId })

      return true
    })

    await triggerItems().updateOne(
      { jobId, state: { $in: ['opening', 'opened'] } },
      {
        $set: { state: 'failed', ...(traced ? {} : { unstarted: true as const }) },
        $unset: { leaseUntil: '' },
      },
    )
  } catch (error) {
    logError('mexerica.item_jobs.note_failed', error, { session_id: jobId })
  }
}

export async function eraseTriggerItemsOf(triggerId: string): Promise<void> {
  await triggerItems().deleteMany({ triggerId })
}

export async function eraseTriggerItemsOfTeam(teamId: string): Promise<void> {
  await triggerItems().deleteMany({ teamId: sameTeam(teamId) })
}

export async function eraseTriggerItemsOfAccount(userId: string): Promise<void> {
  await triggerItems().deleteMany({ userId })
}

/** The row as its job shows it now: one that began meanwhile is neither resumed nor repeated. */
async function withJobNow(row: TriggerItem, now: Date): Promise<TriggerItem> {
  const { jobId, userId, state } = row
  const cutOff = state === 'opening' && !(row.leaseUntil && row.leaseUntil > now)

  if (!jobId || !(cutOff || (state === 'failed' && row.unstarted))) return row
  const began = await jobBegan({ jobId, userId, made: !cutOff })

  if (began === 'no') return row
  const { unstarted: _unstarted, ...known } = row

  if (!cutOff) return known
  if (began === 'unknown') {
    await leaveToPerson(row)

    return { ...known, state: 'failed' }
  }
  await settleOpened(row)

  return { ...known, state: 'opened', handledAt: now }
}

/** Every item with its row and what to do about it. */
export async function planItems(triggerId: string, items: readonly Item[], now = new Date()) {
  const found = await triggerItems()
    .find({ _id: { $in: items.map(({ key }) => itemId(triggerId, key)) } })
    .toArray()
  const rows = await Promise.all(found.map((row) => withJobNow(row, now)))
  const byKey = new Map(rows.map((row) => [row.key, row]))
  const reports = await jobReports(rows)

  return items.map((item) => {
    const row = byKey.get(item.key) ?? null

    return { item, row, plan: planItem(row, item.version, reports.get(row?.jobId ?? ''), now) }
  })
}
