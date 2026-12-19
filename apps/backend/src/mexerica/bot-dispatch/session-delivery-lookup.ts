import { config } from '@/config'
import { inspectQueuedJob } from '@/lib/agent/thread-queue'

import { DeterministicPreEnqueueError, QueuedJobProducerConflictError } from './bullmq-job-guard'
import { botDispatchDeliveries, buildDeliveryKey } from './delivery-store'

import type { QueuedJobInspection } from './bullmq-job-guard'
import type { BotDispatchDeliveryKey, BotDispatchProvider } from './delivery-store'
import type { ClaimSessionDeliveryOutcome, SessionDeliverySource } from './session-delivery'

export type InspectQueuedJobFn = (jobId: string) => Promise<QueuedJobInspection>

export type AdmittedBotDeliveryLookup =
  | { kind: 'already_admitted'; sessionId: string; admittedBy: SessionDeliverySource }
  | { kind: 'in_flight'; sessionId: string; admittedBy?: SessionDeliverySource }
  | { kind: 'retry_pinned_session'; sessionId: string; jobId: string }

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

    if (found.kind !== 'missing' && found.kind !== 'not_executed') {
      return { ...found, jobId: existingJobId }
    }
  }
  if (inputJobId && inputJobId !== existingJobId) {
    const found = await inspectExistingJob(inputJobId)

    if (found.kind !== 'missing' && found.kind !== 'not_executed') {
      return { ...found, jobId: inputJobId }
    }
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

async function promoteOrRereadPendingRow(
  row: { _id: string; leaseToken?: string },
  sessionId: string,
  source: SessionDeliverySource,
  jobId: string,
  now: Date,
): Promise<AdmittedBotDeliveryLookup> {
  const promoted = await promotePendingFromQueuedJob(row._id, row.leaseToken, source, jobId, now)

  if (promoted) {
    return {
      kind: 'already_admitted',
      sessionId: promoted.sessionId ?? sessionId,
      admittedBy: source,
    }
  }
  const current = await inspectExistingSessionDelivery(row._id, sessionId)

  return current.kind === 'already_admitted'
    ? current
    : {
        kind: 'in_flight',
        sessionId,
        ...(current.admittedBy ? { admittedBy: current.admittedBy } : {}),
      }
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

    if (inspected.kind === 'admitted' && inspected.state === 'completed') {
      return await promoteOrRereadPendingRow(row, row.sessionId, inspected.source, row.jobId, now)
    }
    if (
      inspected.kind === 'admitted' ||
      inspected.kind === 'failed' ||
      inspected.kind === 'inconclusive'
    ) {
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
  if (row.jobId) return { kind: 'retry_pinned_session', sessionId: row.sessionId, jobId: row.jobId }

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

export type ReconcileProducerConflictFn = (args: {
  sessionDeliveryId: string
  sessionId: string
  leaseToken: string
  actualProducer: SessionDeliverySource
  jobId: string
}) => Promise<boolean>

export async function defaultReconcileProducerConflict(args: {
  sessionDeliveryId: string
  sessionId: string
  leaseToken: string
  actualProducer: SessionDeliverySource
  jobId: string
}): Promise<boolean> {
  const promoted = await promotePendingFromQueuedJob(
    args.sessionDeliveryId,
    args.leaseToken,
    args.actualProducer,
    args.jobId,
    new Date(),
  )

  if (promoted) return true
  const current = await inspectExistingSessionDelivery(args.sessionDeliveryId, args.sessionId)

  return current.kind === 'already_admitted' && current.admittedBy === args.actualProducer
}

/**
 * Reconcile a durable enqueue failure: CAS-promote conclusive foreign producer conflicts
 * (re-reading on CAS loss), release `pending` only on `DeterministicPreEnqueueError`,
 * and preserve `pending` on all ambiguous network/timeout/Redis failures.
 */
export async function reconcileFailedDurableEnqueue(args: {
  error: unknown
  provider: BotDispatchProvider
  deliveryId: string
  sessionId: string
  sessionDeliveryId: string
  leaseToken: string
  jobId: string
  preservePending?: boolean
  reconcileProducerConflict?: ReconcileProducerConflictFn
  release: (
    provider: BotDispatchProvider,
    deliveryId: string,
    sessionId: string,
    leaseToken: string,
  ) => Promise<void>
}): Promise<'producer_conflict' | 'rethrow'> {
  // Only promote on a positively executed terminal `completed` job (executed === true).
  // In-flight conflicts (`active`/`waiting`/`delayed`) must NOT be prematurely promoted
  // to `dispatched`, because that worker may still finish with `executed: false`.
  if (args.error instanceof QueuedJobProducerConflictError && args.error.state === 'completed') {
    const reconcile = args.reconcileProducerConflict ?? defaultReconcileProducerConflict
    const confirmed = await reconcile({
      sessionDeliveryId: args.sessionDeliveryId,
      sessionId: args.sessionId,
      leaseToken: args.leaseToken,
      actualProducer: args.error.actualProducer,
      jobId: args.jobId,
    })

    return confirmed ? 'producer_conflict' : 'rethrow'
  }
  if (!args.preservePending && args.error instanceof DeterministicPreEnqueueError) {
    await args
      .release(args.provider, args.deliveryId, args.sessionId, args.leaseToken)
      .catch(ignoreCleanupError)
  }

  return 'rethrow'
}
