export type QueuedJobProducer = 'resource_webhook' | 'bot_dispatch'

export const CONCLUSIVE_ADMITTED_JOB_STATES = new Set([
  'waiting',
  'delayed',
  'active',
  'prioritized',
  'waiting-children',
  'completed',
])

export type QueuedJobInspection =
  | { kind: 'missing' }
  | { kind: 'admitted'; source: QueuedJobProducer; state: string }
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
  getState: () => Promise<string>
}

export type BullQueueLike = {
  getJob: (jobId: string) => Promise<BullJobLike | undefined>
  add: (name: string, data: unknown, opts: Record<string, unknown>) => Promise<BullJobLike>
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

function classifyJobState(source: QueuedJobProducer, state: string): QueuedJobInspection {
  if (CONCLUSIVE_ADMITTED_JOB_STATES.has(state)) return { kind: 'admitted', source, state }
  if (state === 'failed') return { kind: 'failed', source, state: 'failed' }

  return { kind: 'inconclusive', source, state }
}

function jobInstanceFingerprint(job: BullJobLike, source: QueuedJobProducer): string {
  const data =
    job.data && typeof job.data === 'object' ? (job.data as Record<string, unknown>) : null
  const nonce = typeof data?.enqueueNonce === 'string' ? data.enqueueNonce : ''
  const ts = typeof job.timestamp === 'number' ? String(job.timestamp) : ''

  return JSON.stringify([job.name, source, nonce, ts, job.data ?? null])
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

  return classifyJobState(source, state)
}

/**
 * Inspect whether a durable BullMQ job exists for `jobId`, verify that the same
 * job instance was read before and after `getState()`, validate its producer
 * metadata, and classify its state. Retries once on `unknown` or mid-read
 * replacement and never combines an old job's producer with a new job's state.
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

/**
 * Verify that the job actually retained in BullMQ after `queue.add(..., { jobId })`
 * belongs to `expectedProducer` and is in a conclusive admitted state (never
 * silently deduplicated against another producer or a `failed`/`unknown` job).
 * Only throws `QueuedJobProducerConflictError` when the foreign job is in a
 * conclusive admitted state — never when it is `failed` or `inconclusive`.
 */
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
