import { config } from '@/config'
import { inspectQueuedJob } from '@/lib/agent/thread-queue'

import { QueuedJobProducerConflictError } from './bullmq-job-guard'
import { botDispatchDeliveries, buildDeliveryKey } from './idempotency'

import type { QueuedJobInspection } from './bullmq-job-guard'
import type { BotDispatchDeliveryKey, BotDispatchProvider } from './idempotency'
import type { ClaimSessionDeliveryOutcome, SessionDeliverySource } from './session-delivery'

export type InspectQueuedJobFn = (jobId: string) => Promise<QueuedJobInspection>

export type AdmittedBotDeliveryLookup =
  | { kind: 'already_admitted'; sessionId: string; admittedBy: SessionDeliverySource }
  | { kind: 'in_flight'; sessionId: string; admittedBy?: SessionDeliverySource }

export type ProbedQueuedJob =
  { kind: 'missing' } | ({ jobId: string } & Exclude<QueuedJobInspection, { kind: 'missing' }>)

export function defaultInspectQueuedJob(jobId: string): Promise<QueuedJobInspection> {
  return config.redis.enabled
    ? inspectQueuedJob(jobId)
    : Promise.resolve({ kind: 'missing' as const })
}

export async function inspectExistingSessionDelivery(
  id: string,
  fallbackSessionId: string,
): Promise<Exclude<ClaimSessionDeliveryOutcome, { kind: 'claimed' }>> {
  const existing = await botDispatchDeliveries().findOne(
    { _id: id },
    { projection: { status: 1, admittedBy: 1, sessionId: 1, jobId: 1 } },
  )

  if (existing && (existing.status === 'dispatched' || existing.status === 'confirmed')) {
    return {
      kind: 'already_admitted',
      admittedBy: existing.admittedBy ?? 'bot_dispatch',
      sessionId: existing.sessionId ?? fallbackSessionId,
    }
  }

  return {
    kind: 'in_flight',
    ...(existing?.admittedBy ? { admittedBy: existing.admittedBy } : {}),
    ...(existing?.jobId ? { jobId: existing.jobId } : {}),
  }
}

export async function probeQueuedJob(
  existingJobId: string | undefined,
  inputJobId: string | undefined,
  inspectExistingJob: InspectQueuedJobFn,
): Promise<ProbedQueuedJob> {
  if (existingJobId) {
    const found = await inspectExistingJob(existingJobId)

    if (found.kind !== 'missing') return { ...found, jobId: existingJobId }
  }
  if (inputJobId && inputJobId !== existingJobId) {
    const found = await inspectExistingJob(inputJobId)

    if (found.kind !== 'missing') return { ...found, jobId: inputJobId }
  }

  return { kind: 'missing' }
}

export async function promotePendingFromQueuedJob(
  _id: string,
  expectedLeaseToken: string | undefined,
  source: SessionDeliverySource,
  jobId: string,
  now: Date,
) {
  return await botDispatchDeliveries().findOneAndUpdate(
    {
      _id,
      status: 'pending',
      ...(expectedLeaseToken ? { leaseToken: expectedLeaseToken } : {}),
    },
    {
      $set: { status: 'dispatched', admittedBy: source, jobId, updatedAt: now },
      $unset: { leaseExpiresAt: '', leaseToken: '' },
    },
    { returnDocument: 'after' },
  )
}

async function resolvePendingRow(
  row: {
    _id: string
    sessionId?: string
    admittedBy?: SessionDeliverySource
    jobId?: string
    leaseToken?: string
    leaseExpiresAt?: Date
  },
  now: Date,
  inspectExistingJob: InspectQueuedJobFn,
): Promise<AdmittedBotDeliveryLookup | null> {
  if (!row.sessionId) return null
  if (row.jobId) {
    const inspected = await inspectExistingJob(row.jobId)

    if (inspected.kind === 'admitted') {
      await promotePendingFromQueuedJob(row._id, row.leaseToken, inspected.source, row.jobId, now)

      return { kind: 'already_admitted', sessionId: row.sessionId, admittedBy: inspected.source }
    }
    if (inspected.kind === 'failed' || inspected.kind === 'inconclusive') {
      return {
        kind: 'in_flight',
        sessionId: row.sessionId,
        ...(inspected.source ? { admittedBy: inspected.source } : {}),
      }
    }
  }
  if (row.leaseExpiresAt && row.leaseExpiresAt > now) {
    return {
      kind: 'in_flight',
      sessionId: row.sessionId,
      ...(row.admittedBy ? { admittedBy: row.admittedBy } : {}),
    }
  }

  return null
}

/**
 * Look up any prior session-delivery admission for `(provider, deliveryId, resourceKey, botId)`
 * BEFORE selecting or creating a work session, so archiving the original session after
 * `markSessionDeliveryAdmitted` (or an uncertain post-`queue.add` failure) never causes
 * redelivery to create a replacement session or enqueue a second job.
 */
export async function findAdmittedDeliveryForBot(
  key: BotDispatchDeliveryKey,
  now = new Date(),
  inspectExistingJob: InspectQueuedJobFn = defaultInspectQueuedJob,
): Promise<AdmittedBotDeliveryLookup | null> {
  const deliveryDocId = buildDeliveryKey(key)
  const rows = await botDispatchDeliveries()
    .find(
      {
        provider: key.provider,
        deliveryId: key.deliveryId,
        resourceKey: key.resourceKey,
        botId: key.botId,
        sessionId: { $type: 'string' },
        _id: { $ne: deliveryDocId },
      },
      {
        projection: {
          status: 1,
          admittedBy: 1,
          sessionId: 1,
          jobId: 1,
          leaseToken: 1,
          leaseExpiresAt: 1,
        },
      },
    )
    .limit(10)
    .toArray()

  const admitted = rows.find(
    (row) => (row.status === 'dispatched' || row.status === 'confirmed') && row.sessionId,
  )

  if (admitted?.sessionId) {
    return {
      kind: 'already_admitted',
      sessionId: admitted.sessionId,
      admittedBy: admitted.admittedBy ?? 'bot_dispatch',
    }
  }

  for (const row of rows) {
    if (row.status !== 'pending') continue
    const resolved = await resolvePendingRow(row, now, inspectExistingJob)

    if (resolved) return resolved
  }

  return null
}

function ignoreCleanupError(): void {
  return
}

/**
 * Shared failure handler after a durable BullMQ `enqueue` call:
 * - On producer conflict (`QueuedJobProducerConflictError`), promotes the `pending`
 *   reservation to the real BullMQ producer and returns `'producer_conflict'`.
 * - On any other uncertain error (e.g. network drop after Redis persisted the job),
 *   only releases the `pending` reservation if `inspectExistingJob` conclusively
 *   confirms `{ kind: 'missing' }`; otherwise preserves `pending` with its original
 *   `sessionId`/`botId`/`jobId` so retries reconcile instead of spawning a second job.
 */
export async function reconcileFailedDurableEnqueue(args: {
  error: unknown
  provider: BotDispatchProvider
  deliveryId: string
  sessionId: string
  sessionDeliveryId: string
  leaseToken: string
  jobId: string
  inspectExistingJob?: InspectQueuedJobFn
  release: (
    provider: BotDispatchProvider,
    deliveryId: string,
    sessionId: string,
    leaseToken: string,
  ) => Promise<void>
}): Promise<'producer_conflict' | 'rethrow'> {
  if (args.error instanceof QueuedJobProducerConflictError) {
    await promotePendingFromQueuedJob(
      args.sessionDeliveryId,
      args.leaseToken,
      args.error.actualProducer,
      args.jobId,
      new Date(),
    ).catch(ignoreCleanupError)

    return 'producer_conflict'
  }
  const inspected = args.inspectExistingJob
    ? await args.inspectExistingJob(args.jobId).catch((): null => null)
    : null

  if (inspected?.kind === 'missing') {
    await args
      .release(args.provider, args.deliveryId, args.sessionId, args.leaseToken)
      .catch(ignoreCleanupError)
  }

  return 'rethrow'
}
