import { MongoServerError, ObjectId } from 'mongodb'

import { triggerExecutionStatuses } from '@/lib/api/trigger-executions'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { triggerExecutionPolicy } from './trigger-policy'

import type { ConversationTriggerRunKind } from './conversation-trigger-run'
import type { AgentTrigger } from './trigger-db-types'
import type { TriggerPolicy } from './trigger-policy'
import type { triggerExecutionQuerySchema } from '@/lib/api/trigger-executions'
import type { Filter } from 'mongodb'
import type { z } from 'zod'

type ExecutionStatus = (typeof triggerExecutionStatuses)[number]
type FireKey = { triggerId: string; fireId: string }

export type TriggerTurnContext = {
  id: string
  fireId: string
  kind: ConversationTriggerRunKind
  configRevision: number
  readOnly: boolean
  allowDisabled?: true
}

type TriggerExecution = FireKey &
  Required<TriggerPolicy> & {
    _id?: ObjectId
    teamId?: string
    userId: string
    targetSessionId: string
    kind: ConversationTriggerRunKind
    configRevision: number
    status: ExecutionStatus | 'admitting'
    receivedAt: Date
    startedAt?: Date
    finishedAt?: Date
    reason?: 'active_turn'
    errorCode?: string
    deliveryCount?: number
    deliveryIds?: string[]
  }

export const triggerExecutions = () => db().collection<TriggerExecution>('agent_trigger_executions')

export async function setupTriggerExecutionIndexes() {
  const rows = triggerExecutions()

  await rows.createIndexes([
    { key: { triggerId: 1, fireId: 1 }, unique: true },
    { key: { triggerId: 1, receivedAt: -1, _id: -1 } },
    {
      key: { triggerId: 1, deliveryIds: 1 },
      partialFilterExpression: { deliveryIds: { $exists: true } },
    },
    { key: { teamId: 1, status: 1, receivedAt: -1 } },
    { key: { receivedAt: 1 }, partialFilterExpression: { status: 'admitting' } },
  ])
}

export async function recoverUnresolvedTriggerAdmissions(now = new Date()) {
  // An unresolved admission could have dispatched, queued, or decided to
  // skip just before its process died. Let any live headless turn finish and
  // never replay an uncertain fire as new work.
  const cutoff = new Date(now.getTime() - 60 * 60_000)

  await triggerExecutions().updateMany(
    { status: 'admitting', receivedAt: { $lt: cutoff } },
    { $set: { status: 'cancelled', finishedAt: now, errorCode: 'admission_unconfirmed' } },
  )
}

export async function beginTriggerExecution(
  trigger: AgentTrigger,
  targetSessionId: string,
  stamp: TriggerTurnContext,
  delivery?: { count?: number; ids?: string[] },
) {
  const key = { triggerId: stamp.id, fireId: stamp.fireId }

  try {
    await triggerExecutions().insertOne({
      ...key,
      ...(trigger.teamId ? { teamId: trigger.teamId } : {}),
      userId: trigger.userId,
      targetSessionId,
      kind: stamp.kind,
      configRevision: stamp.configRevision,
      ...triggerExecutionPolicy(trigger),
      status: 'admitting',
      receivedAt: new Date(),
      ...(delivery?.count === undefined ? {} : { deliveryCount: delivery.count }),
      ...(delivery?.ids?.length ? { deliveryIds: delivery.ids } : {}),
    })
  } catch (error) {
    if (error instanceof MongoServerError && error.code === 11000) {
      const previous = await triggerExecutions().findOne(key)

      if (previous && previous.status !== 'admitting') return previous.status
      // Admission may have handed off work on another replica. An unresolved
      // decision must never be replayed as a new turn.
      throw new AppError(
        503,
        'trigger_admission_pending',
        'This fire has an unresolved admission decision.',
      )
    }
    logError('agent.trigger.execution_history_write_failed', error, {
      trigger_id: key.triggerId,
      fire_id: key.fireId,
    })
    throw error
  }

  return 'new' as const
}

const previousStatuses: Record<ExecutionStatus, TriggerExecution['status'][]> = {
  queued: ['admitting', 'running'],
  running: ['admitting', 'queued'],
  completed: ['admitting', 'queued', 'running'],
  failed: ['admitting', 'queued', 'running'],
  skipped: ['admitting'],
  cancelled: ['admitting', 'queued', 'running'],
}

export function setTriggerExecutions(
  messages: readonly { triggerContexts?: TriggerTurnContext[] }[],
  status: ExecutionStatus,
  options?: Parameters<typeof setTriggerExecution>[2],
) {
  return Promise.all(
    messages.flatMap((message) =>
      (message.triggerContexts ?? []).map((stamp) => setTriggerExecution(stamp, status, options)),
    ),
  )
}

export async function setTriggerExecution(
  stamp: TriggerTurnContext,
  status: ExecutionStatus,
  options: { errorCode?: string; retry?: boolean; readOnly?: boolean } = {},
) {
  const { id: triggerId, fireId } = stamp
  const now = new Date()
  const terminal = status !== 'running' && status !== 'queued'
  const prior =
    status === 'queued' && !options.retry ? ['admitting' as const] : previousStatuses[status]
  const key = { triggerId, fireId }

  try {
    const result = await triggerExecutions().updateOne(
      { ...key, status: { $in: prior } },
      {
        ...(status === 'skipped' ? { $unset: { startedAt: '' } } : {}),
        $set: {
          status,
          ...(status === 'running' ? { startedAt: now } : {}),
          ...(terminal ? { finishedAt: now } : {}),
          ...(status === 'skipped' ? { reason: 'active_turn' } : {}),
          ...(options.errorCode ? { errorCode: options.errorCode } : {}),
          ...(options.readOnly ? { readOnly: true } : {}),
        },
      },
    )

    if (status === 'skipped' && !result.matchedCount) {
      const stored = await triggerExecutions().findOne(key, { projection: { status: 1 } })

      if (stored?.status !== 'skipped')
        throw new AppError(
          503,
          'trigger_skip_not_recorded',
          'The overlap skip could not be acknowledged.',
        )
    }
    if (status === 'skipped' && result.modifiedCount > 0)
      logEvent('info', 'agent.trigger.execution_skipped', {
        trigger_id: triggerId,
        fire_id: fireId,
        kind: stamp.kind,
        reason: 'active_turn',
      })
  } catch (error) {
    logError('agent.trigger.execution_history_write_failed', error, {
      trigger_id: triggerId,
      fire_id: fireId,
      status,
    })
    if (status === 'skipped')
      throw new AppError(
        503,
        'trigger_skip_not_recorded',
        'The overlap skip could not be acknowledged.',
        undefined,
        { cause: error },
      )
    throw error
  }
}

export async function listTriggerExecutions(
  triggerId: string,
  teamId: string | undefined,
  query: z.output<typeof triggerExecutionQuerySchema>,
) {
  const filter: Filter<TriggerExecution> = {
    triggerId,
    teamId: teamId ?? { $exists: false },
    status: query.status ?? { $in: [...triggerExecutionStatuses] },
  }

  if (query.cursor) {
    const receivedAt = new Date(query.cursor.slice(0, 24))

    filter.$or = [
      { receivedAt: { $lt: receivedAt } },
      { receivedAt, _id: { $lt: new ObjectId(query.cursor.slice(25)) } },
    ]
  }
  const rows = await triggerExecutions()
    .find(filter)
    .sort({ receivedAt: -1, _id: -1 })
    .limit(query.limit + 1)
    .toArray()
  const page = rows.slice(0, query.limit)
  const last = page.at(-1)

  return {
    executions: page.map(
      ({
        fireId,
        kind,
        status,
        reason,
        receivedAt,
        startedAt,
        finishedAt,
        overlapPolicy,
        readOnly,
        deliveryCount,
        errorCode,
      }) => ({
        fireId,
        kind,
        status,
        reason,
        receivedAt,
        startedAt,
        finishedAt,
        overlapPolicy,
        readOnly,
        deliveryCount,
        errorCode,
      }),
    ),
    nextCursor:
      last && rows.length > query.limit
        ? `${last.receivedAt.toISOString()}:${last._id.toHexString()}`
        : null,
  }
}

export async function findTriggerExecutionStatus(triggerId: string, fireId: string) {
  const record = await triggerExecutions().findOne(
    { triggerId, $or: [{ fireId }, { deliveryIds: fireId }] },
    { projection: { status: 1 } },
  )

  return record?.status
}

export async function triggerExecutionCounts(
  triggerId: string,
  teamId: string | undefined,
  since: Date,
) {
  const counts = { queued: 0, running: 0, completed: 0, failed: 0, skipped: 0, cancelled: 0 }
  const groups = await triggerExecutions()
    .aggregate<{ _id: ExecutionStatus; total: number }>([
      {
        $match: {
          triggerId,
          teamId: teamId ?? { $exists: false },
          receivedAt: { $gte: since },
          status: { $in: [...triggerExecutionStatuses] },
        },
      },
      { $group: { _id: '$status', total: { $sum: 1 } } },
    ])
    .toArray()

  for (const group of groups) counts[group._id] = group.total

  return counts
}
