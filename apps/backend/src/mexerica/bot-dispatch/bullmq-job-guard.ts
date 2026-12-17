import { buildExpectedStaleJobMatch, removeStaleCompletedJobFenced } from './bullmq-job-remove'

import type { ExpectedStaleJobMatch } from './bullmq-job-remove'

export type { ExpectedStaleJobMatch } from './bullmq-job-remove'
export { REMOVE_STALE_COMPLETED_JOB_LUA } from './bullmq-job-remove'

export type QueuedJobProducer = 'resource_webhook' | 'bot_dispatch'

export const ACTIVE_ADMITTED_JOB_STATES = new Set([
  'waiting',
  'delayed',
  'active',
  'prioritized',
  'waiting-children',
])

export const CONCLUSIVE_ADMITTED_JOB_STATES = new Set([...ACTIVE_ADMITTED_JOB_STATES, 'completed'])

export type QueuedJobExecutionResult =
  | {
      executed: true
      producer: QueuedJobProducer
      jobId: string
      enqueueNonce?: string
    }
  | {
      executed: false
      producer: QueuedJobProducer
      jobId: string
      reason: string
    }

export type QueuedJobInspection =
  | { kind: 'missing' }
  | { kind: 'admitted'; source: QueuedJobProducer; state: string }
  | { kind: 'not_executed'; source: QueuedJobProducer; state: 'completed' }
  | { kind: 'failed'; source: QueuedJobProducer; state: 'failed' }
  | { kind: 'inconclusive'; source?: QueuedJobProducer; state: string }

export class DeterministicPreEnqueueError extends Error {
  constructor(message: string) {
    super(message)
    this.name = 'DeterministicPreEnqueueError'
  }
}

export class QueuedJobProducerConflictError extends Error {
  constructor(
    public readonly expectedProducer: QueuedJobProducer,
    public readonly actualProducer: QueuedJobProducer,
    public readonly jobId: string,
    public readonly state: string,
  ) {
    super(`BullMQ job ${jobId} is owned by ${actualProducer} (${state}), not ${expectedProducer}`)
    this.name = 'QueuedJobProducerConflictError'
  }
}

export type BullJobLike = {
  id?: string
  name: string
  data?: unknown
  timestamp?: number
  returnvalue?: unknown
  getState: () => Promise<string>
  remove?: () => Promise<void>
}

export type BullRedisEvalClient = {
  eval: (script: string, numkeys: number, ...args: (string | number)[]) => Promise<unknown>
}

export type BullQueueLike = {
  getJob: (jobId: string) => Promise<BullJobLike | undefined>
  add: (name: string, data: unknown, opts: Record<string, unknown>) => Promise<BullJobLike>
  client?: Promise<unknown>
  toKey?: (type: string) => string
  removeIfMatches?: (jobId: string, expected: ExpectedStaleJobMatch) => Promise<boolean>
}

const QUEUED_JOB_SOURCES: Record<string, QueuedJobProducer> = {
  'resource-session-turn': 'resource_webhook',
  'bot-dispatch-turn': 'bot_dispatch',
}

export function resolveJobProducer(job: BullJobLike): QueuedJobProducer | null {
  const fromName = QUEUED_JOB_SOURCES[job.name]

  if (!fromName || !job.data || typeof job.data !== 'object') return null
  const data = job.data as Record<string, unknown>

  if (data.producer !== undefined) return data.producer === fromName ? fromName : null
  if (fromName === 'bot_dispatch') {
    return typeof data.botSessionId === 'string' && typeof data.deliveryId === 'string'
      ? fromName
      : null
  }

  return typeof data.sessionId === 'string' && typeof data.resourceId === 'string' ? fromName : null
}

/**
 * Positive proof required before a terminal `completed` BullMQ job can be
 * treated as admitted: the worker must have returned `{ executed: true }`
 * matching the job's producer, jobId, and enqueueNonce.
 */
export function isPositiveExecutionResult(job: BullJobLike, source: QueuedJobProducer): boolean {
  const rv =
    job.returnvalue && typeof job.returnvalue === 'object'
      ? (job.returnvalue as Record<string, unknown>)
      : null

  if (rv?.executed !== true || rv.producer !== source) return false
  if (job.id && rv.jobId !== job.id) return false
  const data =
    job.data && typeof job.data === 'object' ? (job.data as Record<string, unknown>) : null

  return typeof data?.enqueueNonce !== 'string' || rv.enqueueNonce === data.enqueueNonce
}

function classifyJobState(
  job: BullJobLike,
  source: QueuedJobProducer,
  state: string,
): QueuedJobInspection {
  if (ACTIVE_ADMITTED_JOB_STATES.has(state)) return { kind: 'admitted', source, state }
  if (state === 'completed') {
    return isPositiveExecutionResult(job, source)
      ? { kind: 'admitted', source, state: 'completed' }
      : { kind: 'not_executed', source, state: 'completed' }
  }
  if (state === 'failed') return { kind: 'failed', source, state: 'failed' }

  return { kind: 'inconclusive', source, state }
}

export function jobInstanceFingerprint(job: BullJobLike, source: QueuedJobProducer): string {
  const data =
    job.data && typeof job.data === 'object' ? (job.data as Record<string, unknown>) : null
  const nonce = typeof data?.enqueueNonce === 'string' ? data.enqueueNonce : ''
  const ts = typeof job.timestamp === 'number' ? String(job.timestamp) : ''

  return JSON.stringify([job.name, source, nonce, ts, job.data ?? null, job.returnvalue ?? null])
}

type SnapshotAttempt =
  QueuedJobInspection | { kind: 'unstable'; source?: QueuedJobProducer; state: string }

async function readConsistentJobSnapshot(
  q: Pick<BullQueueLike, 'getJob'>,
  jobId: string,
): Promise<SnapshotAttempt> {
  const before = await q.getJob(jobId)

  if (!before) return { kind: 'missing' }
  const source = resolveJobProducer(before)

  if (!source) return { kind: 'inconclusive', state: 'unknown_producer' }
  const fpBefore = jobInstanceFingerprint(before, source)
  const state = await before.getState()
  const after = await q.getJob(jobId)

  if (!after) return { kind: 'unstable', state: 'job_replaced' }
  const afterSource = resolveJobProducer(after)

  if (!afterSource || jobInstanceFingerprint(after, afterSource) !== fpBefore) {
    return { kind: 'unstable', state: 'job_replaced' }
  }
  if (state === 'unknown') return { kind: 'unstable', source, state: 'unknown' }

  return classifyJobState(after, source, state)
}

/**
 * Inspect whether a durable BullMQ job exists for `jobId`, verify that the same
 * job instance was read before and after `getState()`, validate its producer
 * metadata, and classify its state. Terminal `completed` jobs are only treated
 * as `admitted` when `returnvalue` positively proves `executed === true`.
 */
export async function inspectQueuedJobOnQueue(
  q: Pick<BullQueueLike, 'getJob'>,
  jobId: string,
): Promise<QueuedJobInspection> {
  if (!jobId) return { kind: 'missing' }
  const first = await readConsistentJobSnapshot(q, jobId)

  if (first.kind !== 'unstable') return first
  const second = await readConsistentJobSnapshot(q, jobId)

  if (second.kind === 'unstable') {
    return {
      kind: 'inconclusive',
      ...(second.source ? { source: second.source } : {}),
      state: second.state,
    }
  }

  return second
}

export async function verifyEnqueuedJobOnQueue(
  q: Pick<BullQueueLike, 'getJob'>,
  jobId: string,
  expectedProducer: QueuedJobProducer,
): Promise<void> {
  const inspected = await inspectQueuedJobOnQueue(q, jobId)

  if (inspected.kind === 'admitted') {
    if (inspected.source !== expectedProducer) {
      throw new QueuedJobProducerConflictError(
        expectedProducer,
        inspected.source,
        jobId,
        inspected.state,
      )
    }

    return
  }
  throw new Error(`BullMQ job ${jobId} could not be verified as admitted (${inspected.kind})`)
}

async function clearNonExecutedCompletedShell(q: BullQueueLike, jobId: string): Promise<boolean> {
  const existing = await q.getJob(jobId)

  if (!existing) return false
  const source = resolveJobProducer(existing)

  if (!source) return false
  const state = await existing.getState()

  if (state !== 'completed' || isPositiveExecutionResult(existing, source)) return false
  const expected = buildExpectedStaleJobMatch(
    existing,
    source,
    jobInstanceFingerprint(existing, source),
  )

  return await removeStaleCompletedJobFenced(q, jobId, expected)
}

/**
 * Add a durable BullMQ job with `jobId` and verify the retained instance.
 * If a prior discarded `completed` job (`executed !== true`) is blocking `jobId`,
 * removes that stale shell atomically via fenced Redis Lua (never un-fenced
 * `job.remove()`) so a concurrent replacement job can never be deleted.
 */
export async function enqueueVerifiedJobOnQueue(
  q: BullQueueLike,
  name: string,
  data: Record<string, unknown>,
  opts: Record<string, unknown> & { jobId: string },
  expectedProducer: QueuedJobProducer,
): Promise<void> {
  await clearNonExecutedCompletedShell(q, opts.jobId)
  await q.add(name, data, opts)
  const inspected = await inspectQueuedJobOnQueue(q, opts.jobId)

  if (inspected.kind === 'not_executed' && (await clearNonExecutedCompletedShell(q, opts.jobId))) {
    await q.add(name, data, opts)
    await verifyEnqueuedJobOnQueue(q, opts.jobId, expectedProducer)

    return
  }
  if (inspected.kind === 'admitted') {
    if (inspected.source !== expectedProducer) {
      throw new QueuedJobProducerConflictError(
        expectedProducer,
        inspected.source,
        opts.jobId,
        inspected.state,
      )
    }

    return
  }
  throw new Error(`BullMQ job ${opts.jobId} could not be verified as admitted (${inspected.kind})`)
}
