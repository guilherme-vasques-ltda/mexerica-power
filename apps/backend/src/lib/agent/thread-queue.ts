// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { Queue } from 'bullmq'

import { redisEnabled } from '@/lib/redis'
import { holdMergeDelivery, releaseMergeDeliveries } from '@/mexerica/task-completion/delivery'
import {
  DeterministicPreEnqueueError,
  enqueueVerifiedJobOnQueue,
  inspectQueuedJobOnQueue,
} from '@/mexerica/bot-dispatch/bullmq-job-guard'

import { enqueueReport } from './task-report-queue'
import { AGENT_TRIGGER_QUEUE, buildBullMQConnection } from './trigger-scheduler-setup'

import type { ResourceTurn } from './resource-webhook'
import type { QueuedJobInspection } from '@/mexerica/bot-dispatch/bullmq-job-guard'

export type { QueuedJobInspection } from '@/mexerica/bot-dispatch/bullmq-job-guard'

// A producer-only connection: importing tools must not load the worker/route graph.
let queue: Queue | undefined

export async function enqueueTaskReport(reportId: string): Promise<void> {
  if (!redisEnabled())
    throw new Error('Task report delivery requires Redis; the report is saved for recovery.')
  queue ??= new Queue(AGENT_TRIGGER_QUEUE, { connection: buildBullMQConnection() })
  await enqueueReport(queue, reportId)
}

export async function closeThreadQueue(): Promise<void> {
  const closing = queue

  queue = undefined
  await closing?.close()
}

/** One delivery of a session's waiting answers when its agent's usage is back. */
export async function enqueueAnswerDelivery(
  sessionId: string,
  requestId: string,
  at: string,
  // A claim's lease check is its own job, so it never replaces the reset's, and it
  // is due exactly when the lease lapses.
  kind: 'answer' | 'lease' | 'recheck' = 'answer',
) {
  if (!redisEnabled()) return
  // A recheck is queued from the job it follows; its id carries the 5-minute slot it is due in,
  // so triggers during one long run share one chain. A lease's id carries its due time, so a
  // claim taken over while the last claim's job is still active or delayed is not dropped as a duplicate.
  const due = { recheck: Math.floor(Date.parse(at) / 300_000), lease: Date.parse(at) }[
    kind as string
  ]
  const slot = due === undefined ? '' : `-${due}`
  const jobId = `${kind}-${sessionId}-${requestId}${slot}`

  queue ??= new Queue(AGENT_TRIGGER_QUEUE, { connection: buildBullMQConnection() })
  await queue.add(
    'answer-delivery',
    { sessionId },
    {
      jobId,
      // For a reset, a couple of minutes past it, so the reading has moved on.
      delay: Math.max(0, Date.parse(at) - Date.now()) + (kind === 'answer' ? 2 * 60_000 : 0),
      removeOnComplete: true,
      removeOnFail: true,
    },
  )
}

export async function enqueueResourceTurn(data: ResourceTurn): Promise<void> {
  if (!redisEnabled())
    throw new DeterministicPreEnqueueError('Resource event queue requires Redis.')
  await holdMergeDelivery(data)
  queue ??= new Queue(AGENT_TRIGGER_QUEUE, { connection: buildBullMQConnection() })
  await enqueueVerifiedJobOnQueue(
    queue,
    'resource-session-turn',
    { ...data, producer: 'resource_webhook' as const, enqueueNonce: randomUUID() },
    {
      jobId: data.messageId,
      attempts: 6,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { age: 30 * 86400 },
      removeOnFail: false,
    },
    'resource_webhook',
  )
  if (data.mergedAt) {
    const queued = await inspectQueuedJobOnQueue(queue, data.messageId)

    if (queued.kind === 'admitted' && queued.state === 'completed')
      await releaseMergeDeliveries([data])
  }
}

export type BotDispatchExternalActor =
  | {
      provider: 'github'
      providerUserId: string
      login: string
      installationId: number
      repository: string
    }
  | {
      provider: 'linear'
      providerUserId: string
      organizationId: string
    }

export type BotDispatchResourceScope = {
  key: string
  provider: 'github' | 'linear'
  integrationId: string
}

export type BotDispatchTurnJob = {
  sessionId: string
  userId: string
  teamId: string
  messageId: string
  locale: string
  promptText: string
  provider: 'github' | 'linear'
  senderName: string
  botSessionId: string
  deliveryId: string
  resourceKey: string
  verifiedActorUserId: string
  externalActor: BotDispatchExternalActor
  resourceScope: BotDispatchResourceScope
  producer?: 'bot_dispatch'
  enqueueNonce?: string
}

export async function enqueueBotDispatchTurn(data: BotDispatchTurnJob): Promise<void> {
  if (!redisEnabled()) throw new DeterministicPreEnqueueError('Bot dispatch queue requires Redis.')
  queue ??= new Queue(AGENT_TRIGGER_QUEUE, { connection: buildBullMQConnection() })
  await enqueueVerifiedJobOnQueue(
    queue,
    'bot-dispatch-turn',
    { ...data, producer: 'bot_dispatch' as const, enqueueNonce: randomUUID() },
    {
      jobId: data.messageId,
      attempts: 6,
      backoff: { type: 'exponential', delay: 5000 },
      removeOnComplete: { age: 30 * 86400 },
      removeOnFail: false,
    },
    'bot_dispatch',
  )
}

/** Inspect whether a durable BullMQ job already exists for `jobId` and identify its real producer. */
export async function inspectQueuedJob(jobId: string): Promise<QueuedJobInspection> {
  if (!redisEnabled() || !jobId) return { kind: 'missing' }
  queue ??= new Queue(AGENT_TRIGGER_QUEUE, { connection: buildBullMQConnection() })

  return await inspectQueuedJobOnQueue(queue, jobId)
}
