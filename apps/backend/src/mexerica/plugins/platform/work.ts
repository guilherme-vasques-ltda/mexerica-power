import { randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { resourceKey } from './resources'

import type { JobKind } from './jobs-model'
import type { InstanceKey } from './store'

export const WORK_COLLECTION = 'mexerica_plugin_work'
export const DEDUPE_RETENTION_MS = 24 * 3_600_000

export const JOB_STATES = ['idle', 'running', 'uncertain'] as const
export type JobState = (typeof JOB_STATES)[number]

type Base = { _id: string; teamId: string; pluginId: string; instanceId: string }

/** One row per scheduled job of an instance. `leaseEpoch` fences every claim; `generation` is the instance's. */
export type JobRow = Base & {
  kind: 'job'
  jobId: string
  generation: number
  everySeconds: number
  timeoutSeconds: number
  state: JobState
  attempts: number
  nextRunAt: Date
  leaseOwner?: string
  leaseUntil?: Date
  leaseEpoch: number
  runKey?: string
  runKind?: JobKind
  pendingId?: string
}

/** A key seen once: a repeated event or operation finds it and is dropped. Expires on its own. */
export type DedupeRow = Base & { kind: 'dedupe'; expiresAt: Date }

/** What an effect approval is tied to. Any difference at dispatch and the approval does not match. */
export type ApprovalBinding = {
  teamId: string
  holderId: string
  pluginId: string
  instanceId: string
  botId: string
  accountId: string
  tool: string
  argsHash: string
  declaration: string
}

/** One person's yes to one call. Deleted when used, and expires on its own. */
export type ApprovalRow = Base & { kind: 'approval'; binding: ApprovalBinding; expiresAt: Date }

export type WorkRow = JobRow | DedupeRow | ApprovalRow

export const work = () => db().collection<WorkRow>(WORK_COLLECTION)
let ready: Promise<unknown> | undefined

export function workIndexes() {
  ready ??= Promise.all([
    work().createIndex({ kind: 1, state: 1, nextRunAt: 1 }),
    work().createIndex({ teamId: 1, pluginId: 1, instanceId: 1 }),
    work().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0, sparse: true }),
  ]).catch((err: unknown) => {
    ready = undefined
    throw err
  })

  return ready
}

export const jobRowId = (key: InstanceKey, jobId: string) =>
  `job\u0000${resourceKey(key)}\u0000${jobId}`

export async function pendingJobs(teamId: string) {
  await workIndexes()
  const scope = { kind: 'job', teamId, state: 'uncertain' } as const

  // A pending item created before occurrence IDs were recorded can still be reviewed.
  await work().updateMany(
    { ...scope, pendingId: { $exists: false } },
    { $set: { pendingId: randomUUID() } },
  )
  const rows = (await work().find(scope).toArray()) as JobRow[]

  return rows.flatMap(({ pluginId, instanceId, jobId, pendingId }) =>
    pendingId ? [{ pluginId, instanceId, jobId, pendingId }] : [],
  )
}

/** A confirmed occurrence releases the job for its next regular run. */
export async function resolvePendingJob(
  key: InstanceKey,
  jobId: string,
  pendingId: string,
  now: number,
) {
  await workIndexes()
  const { modifiedCount } = await work().updateOne(
    { _id: jobRowId(key, jobId), state: 'uncertain', pendingId },
    [
      {
        $set: {
          state: 'idle',
          attempts: 0,
          nextRunAt: { $add: [new Date(now), { $multiply: ['$everySeconds', 1000] }] },
        },
      },
      { $unset: ['leaseOwner', 'leaseUntil', 'runKey', 'runKind', 'pendingId'] },
    ],
  )

  return modifiedCount === 1
}

/** True the first time a key is claimed in this instance's namespace, false for every repeat. */
export async function claimOnce(
  key: Pick<InstanceKey, 'teamId' | 'pluginId' | 'instanceId'>,
  name: string,
  now: Date,
): Promise<boolean> {
  await workIndexes()
  try {
    await work().insertOne({
      _id: `dedupe\u0000${key.teamId}\u0000${key.pluginId}\u0000${key.instanceId}\u0000${name}`,
      kind: 'dedupe',
      teamId: key.teamId,
      pluginId: key.pluginId,
      instanceId: key.instanceId,
      expiresAt: new Date(now.getTime() + DEDUPE_RETENTION_MS),
    })

    return true
  } catch (error) {
    if (isDuplicateKey(error)) return false
    throw error
  }
}
