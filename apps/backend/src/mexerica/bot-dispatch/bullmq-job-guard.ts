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

export class QueuedJobProducerConflictError extends Error {
  constructor(
    public readonly expectedProducer: QueuedJobProducer,
    public readonly actualProducer: QueuedJobProducer,
    public readonly jobId: string,
  ) {
    super(`BullMQ job ${jobId} is owned by ${actualProducer}, not ${expectedProducer}`)
    this.name = 'QueuedJobProducerConflictError'
  }
}

export type BullJobLike = {
  id?: string
  name: string
  data?: unknown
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

/**
 * Inspect whether a durable BullMQ job exists for `jobId`, validate its producer
 * metadata, and classify its state. Re-inspects once on `unknown` and never
 * treats `failed` or `unknown` as admitted.
 */
export async function inspectQueuedJobOnQueue(
  q: Pick<BullQueueLike, 'getJob'>,
  jobId: string,
): Promise<QueuedJobInspection> {
  if (!jobId) return { kind: 'missing' }
  const existing = await q.getJob(jobId)

  if (!existing) return { kind: 'missing' }
  const source = resolveJobProducer(existing)

  if (!source) return { kind: 'inconclusive', state: 'unknown_producer' }
  const state = await existing.getState()

  if (state !== 'unknown') return classifyJobState(source, state)

  const retried = await q.getJob(jobId)

  if (!retried) return { kind: 'missing' }
  const retriedSource = resolveJobProducer(retried)

  if (!retriedSource) return { kind: 'inconclusive', state: 'unknown_producer' }

  return classifyJobState(retriedSource, await retried.getState())
}

/**
 * Verify that the job actually retained in BullMQ after `queue.add(..., { jobId })`
 * belongs to `expectedProducer` and is in a conclusive admitted state (never
 * silently deduplicated against another producer or a `failed`/`unknown` job).
 */
export async function verifyEnqueuedJobOnQueue(
  q: Pick<BullQueueLike, 'getJob'>,
  jobId: string,
  expectedProducer: QueuedJobProducer,
  addedJob?: BullJobLike,
): Promise<void> {
  if (addedJob) {
    const addedProducer = resolveJobProducer(addedJob)

    if (addedProducer && addedProducer !== expectedProducer) {
      throw new QueuedJobProducerConflictError(expectedProducer, addedProducer, jobId)
    }
  }
  const inspected = await inspectQueuedJobOnQueue(q, jobId)

  if (inspected.kind === 'admitted') {
    if (inspected.source !== expectedProducer) {
      throw new QueuedJobProducerConflictError(expectedProducer, inspected.source, jobId)
    }

    return
  }
  if (inspected.kind === 'failed' && inspected.source !== expectedProducer) {
    throw new QueuedJobProducerConflictError(expectedProducer, inspected.source, jobId)
  }
  throw new Error(`BullMQ job ${jobId} could not be verified as admitted (${inspected.kind})`)
}
