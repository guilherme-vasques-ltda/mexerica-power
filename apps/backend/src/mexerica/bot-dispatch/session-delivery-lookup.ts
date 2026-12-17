import { config } from '@/config'
import { inspectQueuedJob } from '@/lib/agent/thread-queue'

import { botDispatchDeliveries, buildDeliveryKey } from './idempotency'

import type { BotDispatchDeliveryKey } from './idempotency'
import type { SessionDeliverySource } from './session-delivery'
import type { QueuedJobInspection } from '@/lib/agent/thread-queue'

export type InspectQueuedJobFn = (jobId: string) => Promise<QueuedJobInspection | null>

export type AdmittedBotDeliveryLookup =
  | { kind: 'already_admitted'; sessionId: string; admittedBy: SessionDeliverySource }
  | { kind: 'in_flight'; sessionId: string; admittedBy?: SessionDeliverySource }

export function defaultInspectQueuedJob(jobId: string): Promise<QueuedJobInspection | null> {
  return config.redis.enabled ? inspectQueuedJob(jobId) : Promise.resolve(null)
}

export async function probeQueuedJob(
  existingJobId: string | undefined,
  inputJobId: string | undefined,
  inspectExistingJob: InspectQueuedJobFn,
): Promise<(QueuedJobInspection & { jobId: string }) | null> {
  if (existingJobId) {
    const found = await inspectExistingJob(existingJobId)

    if (found) return { ...found, jobId: existingJobId }
  }
  if (inputJobId && inputJobId !== existingJobId) {
    const found = await inspectExistingJob(inputJobId)

    if (found) return { ...found, jobId: inputJobId }
  }

  return null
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

/**
 * Look up any prior session-delivery admission for `(provider, deliveryId, resourceKey, botId)`
 * BEFORE selecting or creating a work session, so archiving the original session after
 * `markSessionDeliveryAdmitted` (but before `markDispatched`) never causes redelivery to
 * create a replacement session or enqueue a second job.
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
    if (row.status !== 'pending' || !row.sessionId) continue
    if (row.jobId) {
      const queued = await inspectExistingJob(row.jobId)

      if (queued) {
        await promotePendingFromQueuedJob(row._id, row.leaseToken, queued.source, row.jobId, now)

        return { kind: 'already_admitted', sessionId: row.sessionId, admittedBy: queued.source }
      }
    }
    if (row.leaseExpiresAt && row.leaseExpiresAt > now) {
      return {
        kind: 'in_flight',
        sessionId: row.sessionId,
        ...(row.admittedBy ? { admittedBy: row.admittedBy } : {}),
      }
    }
  }

  return null
}
