// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */

import { randomUUID } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { isValidCronExpression } from '@/lib/cron'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { assertQuoteTarget } from '@/mexerica/item-jobs/quote-target'
import { assertItemJobsTarget } from '@/mexerica/item-jobs/target'
import { parseScheduledGate } from '@/mexerica/scheduled-gate'
import { assertReadsDestinationPrivate } from '@/mexerica/scheduled-gate/reads/destination'
import { assertStopPointsTarget } from '@/mexerica/stop-points/points'
import { placeOfNewTrigger } from '@/mexerica/place-automations/place'
import { draftForAgent, isAgentCaller } from '@/mexerica/trigger-guard'
import { parseTriggerPrecheck } from '@/mexerica/trigger-precheck'

import { agentConversations } from '../db/shared'
import { agentMayChangeTask, assertCanCreateTrigger } from '../trigger-access'
import { agentTriggers, generateWebhookSecret } from '../trigger-db'
import { changedBy, writeTrigger } from '../trigger-history'
import { parsePayloadFilters } from '../trigger-payload-filter'
import { scheduleCronTrigger } from '../trigger-scheduler'

import { resolveComposioBinding, startComposioInstance } from './composio'
import { releaseComposioInstanceLocked, withComposioInstanceLock } from './composio-instance'
import { validateCreateTriggerShape } from './create-validation'
import { assertTriggerCreationQuota, resolveTriggerCredentialSelection } from './quota'
import {
  assertBindableSession,
  assertTriggerTimeoutTarget,
  serializeTrigger,
  isDuplicateKeyError,
  validateExpiresAt,
  validateMinInterval,
} from './shared'
import { resolveCreateWebhookConfig } from './webhook-config'

import type { AgentTrigger, ComposioTriggerBinding } from '../trigger-db'
import type { CreateTriggerInput, SerializedTrigger, TriggerCallerContext } from './shared'

const COMPOSIO_DEFAULT_MIN_INTERVAL_SECONDS = 60

/**
 * Create a trigger and (for cron) register it with the scheduler. Returns the
 * serialized trigger including the webhook secret — the only time it is
 * exposed on the create path. Rolls the insert back if the scheduler rejects
 * the cron registration so MongoDB never holds an enabled-but-unscheduled row.
 */
export async function createTrigger(
  input: CreateTriggerInput,
  ctx: TriggerCallerContext,
): Promise<SerializedTrigger> {
  // Keep the role check at the service boundary so HTTP, Agent tools, and
  // automation cannot disagree about who may create a team Trigger.
  await assertCanCreateTrigger(ctx)
  const agentDraft = isAgentCaller(ctx)

  input = draftForAgent(input, ctx)

  const name = input.name.trim().slice(0, 100)

  if (!name) throw new AppError(400, 'invalid_request', 'name is required')

  validateCreateTriggerShape(input)
  const place = placeOfNewTrigger(input, ctx)

  if (!(await agentMayChangeTask(ctx, input.targetSessionId)))
    throw new AppError(404, 'not_found', 'Conversation not found')
  await assertBindableSession(input.targetSessionId, ctx.teamId, ctx.userId)
  await assertTriggerTimeoutTarget(input.timeoutSeconds, input.targetSessionId)
  await assertStopPointsTarget(input.stopPoints, input.targetSessionId)
  await assertItemJobsTarget(input.itemJobs, input.targetSessionId)
  if (input.requireQuote)
    await assertQuoteTarget({ ...ctx, targetSessionId: input.targetSessionId }, ctx, input.itemJobs)

  const messageTemplate = input.messageTemplate.trim()

  if (!messageTemplate) throw new AppError(400, 'invalid_request', 'messageTemplate is required')

  let cronExpression: string | undefined

  if (input.triggerType === 'cron') {
    if (typeof input.cronExpression !== 'string' || !isValidCronExpression(input.cronExpression)) {
      throw new AppError(
        400,
        'invalid_request',
        'cronExpression must be a valid 5-field cron expression',
      )
    }
    cronExpression = input.cronExpression.trim()
  }

  if (input.expiresAt !== undefined) validateExpiresAt(input.expiresAt)
  if (input.minIntervalSeconds !== undefined)
    validateMinInterval(input.triggerType, input.minIntervalSeconds)
  // A burst of mail coalesces into one turn a minute unless the owner asks otherwise.
  const minIntervalSeconds =
    input.minIntervalSeconds ??
    (input.triggerType === 'composio' ? COMPOSIO_DEFAULT_MIN_INTERVAL_SECONDS : undefined)

  const precheck =
    input.precheck === undefined
      ? undefined
      : parseTriggerPrecheck(input.triggerType, input.precheck)
  const payloadFilters =
    input.payloadFilters === undefined
      ? []
      : parsePayloadFilters(
          input.triggerType,
          input.payloadFilters,
          (input.composio as { event?: unknown } | undefined)?.event,
        )
  const { webhookAuthMode, webhookSigningSecret } = resolveCreateWebhookConfig(input)
  let scheduledGate: AgentTrigger['scheduledGate']

  if (input.scheduledGate !== undefined) {
    if (input.triggerType !== 'cron')
      throw new AppError(
        400,
        'invalid_scheduled_gate',
        'scheduledGate is only valid for cron triggers',
      )
    scheduledGate = parseScheduledGate(input.scheduledGate, ctx, ctx.userId, { allowReads: true })
    if (scheduledGate.kind === 'reads')
      await assertReadsDestinationPrivate(ctx.userId, ctx.teamId, input.targetSessionId)
  }
  const { dedupeKey } = input

  // Idempotency: a dedupeKey that already exists returns the existing trigger
  // instead of erroring, so automation retries are no-ops.
  if (dedupeKey) {
    const existing = await findDedupedTrigger(dedupeKey, input, ctx)

    if (existing) return serializeTrigger(existing, true)
  }

  if (input.enabled !== false) await assertTriggerCreationQuota(ctx)

  async function insertTrigger(
    resolved: ComposioTriggerBinding | undefined,
  ): Promise<{ doc: AgentTrigger & { _id: ObjectId } } | { existing: AgentTrigger }> {
    const credentials = await resolveTriggerCredentialSelection(ctx)
    const { packageConnections, packageChatId } =
      ctx.via === 'bot_import' ? input : ({} as Partial<CreateTriggerInput>)

    // The instance exists before the row that routes its events, so an enabled
    // Trigger never sits in MongoDB with nothing watching for it.
    const composio =
      resolved && input.enabled !== false ? await startComposioInstance(resolved, ctx) : resolved
    const now = new Date()
    const webhookSecret = input.triggerType === 'webhook' ? generateWebhookSecret() : undefined

    const doc: AgentTrigger & { _id: ObjectId } = {
      _id: new ObjectId(),
      // Keep userId for backwards compatibility while making ownership and
      // execution identity explicit for all newly-created rows.
      userId: ctx.userId,
      ...credentials,
      ...(packageConnections ? { packageConnections } : {}),
      ...(packageChatId ? { packageChatId } : {}),
      executionAuthorizationStatus: 'unchecked',
      ...(ctx.teamId ? { teamId: ctx.teamId } : {}),
      name,
      triggerType: input.triggerType,
      ...(cronExpression ? { cronExpression, scheduleEffectiveAt: now } : {}),
      ...(input.timeZone ? { timeZone: input.timeZone } : {}),
      ...(precheck ? { precheck, precheckRevision: 1 } : {}),
      ...(webhookSecret ? { webhookSecret } : {}),
      ...(webhookSigningSecret ? { webhookSigningSecret } : {}),
      ...(webhookAuthMode ? { webhookAuthMode } : {}),
      ...(composio ? { composio } : {}),
      ...(place ? { place } : {}),
      targetSessionId: input.targetSessionId,
      messageTemplate,
      enabled: input.enabled ?? true,
      ...(agentDraft ? { lifecycle: 'draft' as const } : {}),
      ...(ctx.source !== 'user' ? { source: ctx.source } : {}),
      ...(ctx.sourceContext ? { sourceContext: ctx.sourceContext } : {}),
      ...(input.expiresAt ? { expiresAt: input.expiresAt } : {}),
      ...(input.timeoutSeconds !== undefined ? { timeoutSeconds: input.timeoutSeconds } : {}),
      ...(input.stopPoints?.length ? { stopPoints: input.stopPoints } : {}),
      ...(input.itemJobs ? { itemJobs: true } : {}),
      ...(input.requireQuote ? { requireQuote: true } : {}),
      ...(input.notifyMode === 'news' ? { notifyMode: input.notifyMode } : {}),
      ...(input.reserve ? { reserve: input.reserve } : {}),
      ...(dedupeKey ? { dedupeKey } : {}),
      ...(minIntervalSeconds !== undefined ? { minIntervalSeconds } : {}),
      ...(payloadFilters.length > 0 ? { payloadFilters } : {}),
      ...(scheduledGate ? { scheduledGate } : {}),
      configRevision: 1,
      createdAt: now,
      updatedAt: now,
    }

    try {
      await writeTrigger(
        {
          after: doc,
          by: changedBy(ctx),
          ...(webhookSigningSecret ? { reason: 'webhook_signing_secret_set' } : {}),
        },
        async (session) => {
          const filter = {
            sessionId: input.targetSessionId,
            userId: ctx.userId,
            teamId: ctx.teamId,
            archivedAt: { $exists: false },
            archiveTriggersPendingAt: { $exists: false },
          }
          // This write shares Mongo's transaction with the Trigger insert. Archive
          // writes the same conversation, so either the Trigger lands before archive
          // or creation retries and sees the archived/pending state.
          const target = await agentConversations().findOne(filter, {
            session,
            projection: { triggerArchiveEpoch: 1 },
          })

          if (!target)
            throw new AppError(
              409,
              'invalid_target_session',
              'The Task is archived or its Trigger cleanup is pending.',
            )
          const fence = await agentConversations().updateOne(
            filter,
            {
              $set: { triggerBindingFence: randomUUID() },
            },
            { session },
          )

          if (fence.matchedCount !== 1)
            throw new AppError(
              409,
              'invalid_target_session',
              'The Task is archived or its Trigger cleanup is pending.',
            )
          doc.archiveEpoch = target.triggerArchiveEpoch ?? 0
          await agentTriggers().insertOne(doc, { session })

          return true
        },
      )
    } catch (err) {
      await releaseComposioInstanceLocked(composio)
      // Lost the dedupe race to a concurrent creator — return theirs.
      if (dedupeKey && isDuplicateKeyError(err)) {
        const existing = await findDedupedTrigger(dedupeKey, input, ctx)

        if (existing) return { existing }
      }
      throw err
    }

    return { doc }
  }

  const binding =
    input.triggerType === 'composio'
      ? await resolveComposioBinding(input.composio, ctx, input.targetSessionId)
      : undefined
  // Starting the instance and inserting the row that holds it share its lock, so a
  // Trigger releasing the same instance meanwhile sees this one hold it.
  const stored =
    binding && input.enabled !== false
      ? await withComposioInstanceLock(binding, () => insertTrigger(binding))
      : await insertTrigger(binding)

  if ('existing' in stored) return serializeTrigger(stored.existing, true)
  const { doc } = stored
  const insertedId = doc._id
  const triggerId = insertedId.toString()

  if (input.triggerType === 'cron' && cronExpression && doc.enabled) {
    try {
      await scheduleCronTrigger(triggerId, cronExpression, input.timeZone)
    } catch (err) {
      // Roll back the insert so a scheduler failure doesn't leave an enabled
      // trigger in MongoDB that the cron worker never picks up.
      await writeTrigger(
        {
          before: doc,
          by: { actorId: 'system', via: 'rollback' },
          reason: 'Its schedule could not be registered',
        },
        async (session) =>
          (await agentTriggers().deleteOne({ _id: insertedId }, { session })).deletedCount > 0,
      ).catch((deleteErr: unknown) => {
        logError('agent.trigger.rollback_delete_failed', deleteErr, { trigger_id: triggerId })
      })
      throw err
    }
  }

  return serializeTrigger(doc, true)
}

/**
 * The trigger an earlier create with the same dedupeKey produced, or null. A
 * key reused for a different owner, type or conversation is a caller bug, not
 * a retry, so it conflicts instead of returning someone else's trigger.
 */
async function findDedupedTrigger(
  dedupeKey: string,
  input: CreateTriggerInput,
  ctx: TriggerCallerContext,
): Promise<AgentTrigger | null> {
  const existing = await agentTriggers().findOne({ dedupeKey })

  if (!existing) return null
  const sameOwner = ctx.teamId
    ? existing.teamId === ctx.teamId
    : existing.userId === ctx.userId && existing.teamId === undefined

  if (
    !sameOwner ||
    existing.triggerType !== input.triggerType ||
    existing.targetSessionId !== input.targetSessionId
  ) {
    throw new AppError(
      409,
      'trigger_dedupe_conflict',
      'That trigger idempotency key is already attached to a different trigger',
    )
  }

  return existing
}
