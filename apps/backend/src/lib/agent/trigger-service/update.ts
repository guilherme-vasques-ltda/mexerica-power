// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
/* eslint-disable max-lines -- the origin's file plus the Mexerica changes */
import { randomUUID } from 'node:crypto'

import { parseComposioTriggerConfig } from '@/lib/composio-triggers'
import { CRON_TIME_ZONE, isValidCronExpression, isValidTimeZone } from '@/lib/cron'
import { AppError } from '@/lib/errors'

import { fenceAgendaDestination } from '@/mexerica/routine-agenda/destination'
import { reviewAgendaUpdate } from '@/mexerica/routine-agenda/review'
import { parseScheduledGate } from '@/mexerica/scheduled-gate'
import { assertReadsDestinationPrivate } from '@/mexerica/scheduled-gate/reads/destination'
import {
  consentAtOf,
  floorReadsGateState,
  revokeReadsGateState,
} from '@/mexerica/scheduled-gate/reads/state'
import { assertReadsHolder, revokeReadsConsent } from '@/mexerica/scheduled-gate/reads/validate'
import { assertQuoteTarget } from '@/mexerica/item-jobs/quote-target'
import { assertItemJobsTarget } from '@/mexerica/item-jobs/target'
import { parsePlaceStart } from '@/mexerica/place-automations/place'
import { assertAgentKeepsStopPoints, assertStopPointsTarget } from '@/mexerica/stop-points/points'
import { assertAgentMayArm, humanArmUpdate } from '@/mexerica/trigger-guard'
import { parseTriggerPrecheck } from '@/mexerica/trigger-precheck'
import { assertRepairRevision, repairInTime, repairMark } from '@/mexerica/trigger-repair-write'

import { assertTriggerAccess } from '../trigger-access'
import { agentTriggers, triggerConfigRevisionFilter, triggerScheduleSince } from '../trigger-db'
import { changedBy, writeTrigger } from '../trigger-history'
import { parsePayloadFilters } from '../trigger-payload-filter'

import { assertComposioBindingCurrent, startComposioInstance } from './composio'
import {
  releaseComposioInstance,
  releaseComposioInstanceLocked,
  withComposioInstanceLock,
} from './composio-instance'
import { assertTriggerCreationQuota } from './quota'
import {
  assertTriggerTimeoutTarget,
  findManagedTrigger,
  parseTriggerId,
  serializeTrigger,
  validateExpiresAt,
  validateMinInterval,
} from './shared'
import { reconcileUpdatedCronTrigger } from './update-rollback'
import { resolveUpdateWebhookConfig } from './webhook-config'

import type { TriggerActor } from '../trigger-access'
import type { AgentTrigger } from '../trigger-db'
import type { SerializedTrigger, UpdateTriggerPatch } from './shared'
import type { RepairWrite } from '@/mexerica/trigger-repair-write'
import type { UpdateFilter } from 'mongodb'

/**
 * Patch name / messageTemplate / enabled / cronExpression / expiresAt. The MongoDB write
 * owns the revision fence; scheduler side effects run only after it succeeds
 * and the row is rolled back if reconciliation fails.
 */
export async function updateTrigger(
  triggerId: string,
  actor: TriggerActor,
  patch: UpdateTriggerPatch,
  repair?: RepairWrite,
): Promise<SerializedTrigger> {
  const _id = parseTriggerId(triggerId)
  const trigger = await findManagedTrigger(_id)
  const actorId = typeof actor === 'string' ? actor : actor.userId

  if (
    patch.timeZone !== undefined &&
    (trigger.triggerType !== 'cron' || !isValidTimeZone(patch.timeZone))
  )
    throw new AppError(400, 'invalid_request', 'timeZone must be an IANA zone for a cron Trigger')

  await assertTriggerAccess(trigger, actor, 'manage')
  assertAgentMayArm(actor, patch)
  assertRepairRevision(trigger, repair)
  const agendaState = await reviewAgendaUpdate(trigger, actor, patch)

  await assertTriggerTimeoutTarget(patch.timeoutSeconds, trigger.targetSessionId)
  await assertStopPointsTarget(patch.stopPoints, trigger.targetSessionId)
  await assertItemJobsTarget(patch.itemJobs, trigger.targetSessionId)
  assertAgentKeepsStopPoints(actor, trigger.stopPoints, patch.stopPoints)
  if (patch.requireQuote === true)
    await assertQuoteTarget(trigger, actor, patch.itemJobs ?? trigger.itemJobs)
  const requireQuote =
    patch.itemJobs === false ? false : (patch.requireQuote ?? trigger.requireQuote ?? false)
  const quoteChanged = requireQuote !== (trigger.requireQuote ?? false)

  const nextName =
    typeof patch.name === 'string' && patch.name.trim()
      ? patch.name.trim().slice(0, 100)
      : trigger.name
  const nextMessageTemplate =
    typeof patch.messageTemplate === 'string' && patch.messageTemplate.trim()
      ? patch.messageTemplate.trim()
      : trigger.messageTemplate
  const nextEnabled =
    agendaState === 'review'
      ? false
      : typeof patch.enabled === 'boolean'
        ? patch.enabled
        : trigger.enabled

  // A row stored before Triggers needed a Task has nowhere to run; it stays off.
  if (nextEnabled && !trigger.targetSessionId) {
    throw new AppError(
      400,
      'trigger_target_session_required',
      'This Trigger has no Task to run in; create a new one in a Task instead',
    )
  }

  // Turning a Trigger back on takes a quota slot back, the same as creating one.
  if (nextEnabled && !trigger.enabled) {
    await assertTriggerCreationQuota({
      userId: trigger.userId,
      teamId: trigger.teamId,
    })
  }

  if (patch.minIntervalSeconds !== undefined) {
    validateMinInterval(trigger.triggerType, patch.minIntervalSeconds)
  }
  let nextPrecheck = trigger.precheck

  if (patch.precheck !== undefined) {
    if (trigger.triggerType !== 'cron')
      throw new AppError(400, 'invalid_request', 'precheck is only valid for cron triggers')
    nextPrecheck =
      patch.precheck === null ? undefined : parseTriggerPrecheck('cron', patch.precheck)
  }
  const precheckChanged =
    JSON.stringify(nextPrecheck ?? null) !== JSON.stringify(trigger.precheck ?? null)
  const nextFilters =
    patch.payloadFilters === undefined
      ? trigger.payloadFilters
      : parsePayloadFilters(trigger.triggerType, patch.payloadFilters, trigger.composio?.event)
  const {
    nextWebhookAuthMode,
    webhookAuthModeChanged,
    sealedSigningSecret,
    webhookSigningSecretCleared,
    webhookSigningSecretChanged,
    reason,
  } = resolveUpdateWebhookConfig(trigger, patch)
  let gateChanged = patch.scheduledGate !== undefined
  let nextGate = trigger.scheduledGate

  if (gateChanged) {
    if (trigger.triggerType !== 'cron')
      throw new AppError(
        400,
        'invalid_scheduled_gate',
        'scheduledGate is only valid for cron triggers',
      )
    assertReadsHolder(trigger.scheduledGate, actor, trigger.userId)
    // Mexerica (MEP-1574): taking the consent back keeps the check and stops it, until its owner decides.
    const revoked = revokeReadsConsent(patch.scheduledGate, trigger.scheduledGate)

    if (revoked) nextGate = revoked
    else {
      nextGate =
        patch.scheduledGate === null
          ? undefined
          : parseScheduledGate(patch.scheduledGate, actor, trigger.userId, { allowReads: true })
      if (nextGate?.kind === 'reads' && trigger.teamId)
        await assertReadsDestinationPrivate(trigger.userId, trigger.teamId, trigger.targetSessionId)
    }
  }
  let nextCronExpression = trigger.cronExpression

  if (trigger.triggerType === 'cron' && typeof patch.cronExpression === 'string') {
    if (!isValidCronExpression(patch.cronExpression)) {
      throw new AppError(400, 'invalid_request', 'Invalid cronExpression')
    }
    nextCronExpression = patch.cronExpression.trim()
  }

  const nextComposioConfig =
    trigger.composio && patch.composioConfig !== undefined
      ? parseComposioTriggerConfig(trigger.composio.event, patch.composioConfig)
      : trigger.composio?.config

  if (patch.composioConfig !== undefined && !trigger.composio) {
    throw new AppError(400, 'invalid_request', 'composioConfig is only valid for composio triggers')
  }
  if (patch.place !== undefined && trigger.triggerType !== 'place')
    throw new AppError(400, 'invalid_place', 'place is only valid for a place Trigger')
  const nextPlace = patch.place === undefined ? trigger.place : parsePlaceStart(patch.place)
  const placeChanged = nextPlace?.event !== trigger.place?.event
  const composioConfigChanged =
    JSON.stringify(nextComposioConfig ?? {}) !== JSON.stringify(trigger.composio?.config ?? {})
  const nameChanged = nextName !== trigger.name
  const messageTemplateChanged = nextMessageTemplate !== trigger.messageTemplate
  const cronChanged = nextCronExpression !== trigger.cronExpression
  const nextTimeZone = patch.timeZone ?? trigger.timeZone ?? CRON_TIME_ZONE
  const timeZoneChanged = nextTimeZone !== (trigger.timeZone ?? CRON_TIME_ZONE)

  // A different instruction or schedule cannot inherit the old permission.
  if (
    !gateChanged &&
    (messageTemplateChanged || timeZoneChanged || cronChanged) &&
    nextGate?.kind === 'reads' &&
    nextGate.steps.some((step) => step.op === 'people_date')
  ) {
    assertReadsHolder(nextGate, actor, trigger.userId)
    nextGate = { ...nextGate, ownerConsent: { ...nextGate.ownerConsent, revokedAt: new Date() } }
    gateChanged = true
  }
  const minIntervalChanged =
    patch.minIntervalSeconds !== undefined &&
    patch.minIntervalSeconds !== trigger.minIntervalSeconds
  const filtersChanged =
    JSON.stringify(nextFilters ?? []) !== JSON.stringify(trigger.payloadFilters ?? [])
  const enabledChanged = nextEnabled !== trigger.enabled
  const scheduleChanged = cronChanged || timeZoneChanged || enabledChanged
  const expiresAtChanged =
    patch.expiresAt !== undefined && patch.expiresAt?.getTime() !== trigger.expiresAt?.getTime()
  const timeoutChanged =
    patch.timeoutSeconds !== undefined &&
    (patch.timeoutSeconds ?? undefined) !== trigger.timeoutSeconds
  const stopPointsChanged =
    patch.stopPoints !== undefined &&
    JSON.stringify(patch.stopPoints) !== JSON.stringify(trigger.stopPoints ?? [])
  const itemJobsChanged =
    patch.itemJobs !== undefined && patch.itemJobs !== (trigger.itemJobs ?? false)
  const reserveChanged =
    patch.reserve !== undefined &&
    JSON.stringify(trigger.reserve ?? null) !== JSON.stringify(patch.reserve)

  if (
    reserveChanged &&
    (trigger.triggerType !== 'cron' ||
      actorId !== trigger.userId ||
      (typeof actor !== 'string' && actor.agentCaller))
  )
    throw new AppError(403, 'forbidden', 'Only the owner may defer a schedule')
  if (reserveChanged && patch.reserve && trigger.personalReads)
    throw new AppError(409, 'invalid_request', 'This private schedule uses a different balance')
  if (
    reserveChanged &&
    patch.reserve &&
    ((patch.itemJobs ?? trigger.itemJobs) || nextPrecheck || nextGate?.kind === 'exec')
  )
    throw new AppError(409, 'invalid_request', 'This schedule cannot wait for a balance reset')
  const notifyModeChanged =
    patch.notifyMode !== undefined && patch.notifyMode !== (trigger.notifyMode ?? 'always')
  const substantiveChanged =
    messageTemplateChanged ||
    cronChanged ||
    timeZoneChanged ||
    minIntervalChanged ||
    expiresAtChanged ||
    timeoutChanged ||
    stopPointsChanged ||
    itemJobsChanged ||
    quoteChanged ||
    notifyModeChanged ||
    reserveChanged ||
    filtersChanged ||
    webhookAuthModeChanged ||
    webhookSigningSecretChanged ||
    gateChanged ||
    composioConfigChanged ||
    placeChanged ||
    precheckChanged

  if (expiresAtChanged && patch.expiresAt) validateExpiresAt(patch.expiresAt)

  if (!nameChanged && !enabledChanged && !substantiveChanged && !agendaState) {
    return serializeTrigger(trigger, {
      exposePrecheckUrl: true,
      exposeReadsGate: trigger.userId === actorId,
    })
  }

  const currentConfigRevision = trigger.configRevision ?? 0
  const currentPrecheckRevision = trigger.precheckRevision ?? 0
  const previousInstanceId = trigger.composio?.triggerInstanceId
  const startsInstance =
    trigger.composio !== undefined &&
    nextEnabled &&
    (enabledChanged || composioConfigChanged || !previousInstanceId)
  let nextComposio = trigger.composio && { ...trigger.composio, config: nextComposioConfig ?? {} }

  // A paused Trigger holds no instance: turning it back on always starts one.
  if (nextComposio && !nextEnabled && (enabledChanged || composioConfigChanged)) {
    const { triggerInstanceId: _released, ...rest } = nextComposio

    nextComposio = rest
  }
  if (startsInstance && nextComposio) await assertComposioBindingCurrent(nextComposio, trigger)

  // Started before the write, which stores its id. Both share the instance's lock, so a
  // Trigger releasing the same instance meanwhile sees this one hold it.
  const persist = async () => {
    if (startsInstance && nextComposio)
      nextComposio = await startComposioInstance(nextComposio, trigger)
    const composioChanged = JSON.stringify(nextComposio) !== JSON.stringify(trigger.composio)
    const $set: Partial<AgentTrigger> & { updatedAt: Date } = {
      updatedAt: new Date(),
      ...(agendaState ? { routineAgenda: agendaState } : {}),
      ...(nameChanged ? { name: nextName } : {}),
      ...(messageTemplateChanged ? { messageTemplate: nextMessageTemplate } : {}),
      ...(messageTemplateChanged || cronChanged || timeZoneChanged
        ? { personalReadRevision: randomUUID() }
        : {}),
      ...(enabledChanged ? { enabled: nextEnabled } : {}),
      ...(cronChanged && nextCronExpression ? { cronExpression: nextCronExpression } : {}),
      ...(timeZoneChanged ? { timeZone: nextTimeZone } : {}),
      ...(precheckChanged && nextPrecheck ? { precheck: nextPrecheck } : {}),
      ...(minIntervalChanged ? { minIntervalSeconds: patch.minIntervalSeconds } : {}),
      ...(expiresAtChanged && patch.expiresAt ? { expiresAt: patch.expiresAt } : {}),
      ...(timeoutChanged && patch.timeoutSeconds ? { timeoutSeconds: patch.timeoutSeconds } : {}),
      ...(stopPointsChanged && patch.stopPoints?.length ? { stopPoints: patch.stopPoints } : {}),
      ...(itemJobsChanged && patch.itemJobs ? { itemJobs: true } : {}),
      ...(quoteChanged && requireQuote ? { requireQuote: true } : {}),
      ...(reserveChanged ? { reserve: patch.reserve } : {}),
      ...(notifyModeChanged ? { notifyMode: patch.notifyMode } : {}),
      ...(filtersChanged && nextFilters?.length ? { payloadFilters: nextFilters } : {}),
      ...(webhookAuthModeChanged && nextWebhookAuthMode
        ? { webhookAuthMode: nextWebhookAuthMode }
        : {}),
      ...(sealedSigningSecret ? { webhookSigningSecret: sealedSigningSecret } : {}),
      ...(gateChanged && nextGate ? { scheduledGate: nextGate } : {}),
      ...(composioChanged && nextComposio ? { composio: nextComposio } : {}),
      ...(placeChanged && nextPlace ? { place: nextPlace } : {}),
    }

    // On the first edit of a legacy row, keep the previous conservative bound.
    if (trigger.triggerType === 'cron' && (scheduleChanged || !trigger.scheduleEffectiveAt))
      $set.scheduleEffectiveAt = scheduleChanged ? $set.updatedAt : triggerScheduleSince(trigger)

    const updated: AgentTrigger = {
      ...trigger,
      ...$set,
      configRevision: currentConfigRevision + 1,
      ...(precheckChanged ? { precheckRevision: currentPrecheckRevision + 1 } : {}),
    }

    if (expiresAtChanged && patch.expiresAt === null) delete updated.expiresAt
    if (timeoutChanged && patch.timeoutSeconds === null) delete updated.timeoutSeconds
    if (stopPointsChanged && !patch.stopPoints?.length) delete updated.stopPoints
    if (itemJobsChanged && !patch.itemJobs) delete updated.itemJobs
    if (quoteChanged && !requireQuote) delete updated.requireQuote
    if (webhookSigningSecretCleared) delete updated.webhookSigningSecret
    if (gateChanged && !nextGate) delete updated.scheduledGate
    if (precheckChanged && !nextPrecheck) delete updated.precheck
    if (precheckChanged) delete updated.precheckState

    // Re-assert the revision in the same write, so an update that raced another
    // edit or a deletion cannot apply on top of it.
    const update: UpdateFilter<AgentTrigger> = { $set }
    const $unset: Record<string, true> = {}

    if (trigger.reserveWait) {
      $unset.reserveWait = true
      delete updated.reserveWait
      updated.reserveOutcome = {
        status: 'cancelled',
        slot: trigger.reserveWait.slot,
      }
      $set.reserveOutcome = updated.reserveOutcome
    }
    // A missed-run marker belongs to the schedule it was raised for.
    if (scheduleChanged) $unset.missedRunAt = true
    // The reason it was paused for, which its owner has now acted on.
    if (enabledChanged && nextEnabled) $unset.executionAuthorizationError = true
    const armed = humanArmUpdate(actor, enabledChanged && nextEnabled)

    Object.assign($set, armed.$set, repairMark(repair, $set.updatedAt))
    Object.assign($unset, armed.$unset)
    if (expiresAtChanged && patch.expiresAt === null) $unset.expiresAt = true
    if (timeoutChanged && patch.timeoutSeconds === null) $unset.timeoutSeconds = true
    if (stopPointsChanged && !patch.stopPoints?.length) $unset.stopPoints = true
    if (itemJobsChanged && !patch.itemJobs) $unset.itemJobs = true
    if (quoteChanged && !requireQuote) $unset.requireQuote = true
    if (precheckChanged && !nextPrecheck) $unset.precheck = true
    if (precheckChanged) $unset.precheckState = true
    if (filtersChanged && !nextFilters?.length) $unset.payloadFilters = true
    if (webhookSigningSecretCleared) $unset.webhookSigningSecret = true
    if (gateChanged && !nextGate) $unset.scheduledGate = true
    if (Object.keys($unset).length > 0) {
      update.$unset = $unset
    }
    update.$inc = precheckChanged
      ? { configRevision: 1, precheckRevision: 1 }
      : { configRevision: 1 }
    const written = await writeTrigger(
      { before: trigger, after: updated, by: changedBy(actor), ...(reason ? { reason } : {}) },
      async (session) => {
        if (trigger.routineAgenda && enabledChanged && nextEnabled)
          await fenceAgendaDestination(trigger, session)

        return (
          (
            await agentTriggers().updateOne(
              {
                _id,
                ...triggerConfigRevisionFilter(currentConfigRevision),
                ...repairInTime(repair),
              },
              update,
              { session },
            )
          ).matchedCount > 0
        )
      },
    )

    if (!written && startsInstance && nextComposio?.triggerInstanceId !== previousInstanceId)
      await releaseComposioInstanceLocked(nextComposio)

    return { written, updated, update }
  }
  const { written, updated, update } =
    startsInstance && nextComposio
      ? await withComposioInstanceLock(nextComposio, persist)
      : await persist()

  if (!written) {
    const current = await agentTriggers().findOne({ _id })

    throw new AppError(
      current ? 409 : 404,
      current ? 'trigger_changed' : 'not_found',
      current
        ? 'Trigger configuration changed concurrently; reload it and retry'
        : 'Trigger not found',
    )
  }

  // Mexerica (MEP-1574): what a reads gate remembered belongs to the gate it was saved with. A new
  // consent starts from an empty row of its own; a gate that was taken back or away closes the row.
  if (gateChanged && (trigger.scheduledGate?.kind === 'reads' || nextGate?.kind === 'reads')) {
    const owner = trigger.teamId ? { userId: trigger.userId, teamId: trigger.teamId } : undefined
    const saved = nextGate?.kind === 'reads' && !nextGate.ownerConsent.revokedAt ? nextGate : null

    await (
      saved
        ? floorReadsGateState('trigger', triggerId, consentAtOf(saved), owner)
        : revokeReadsGateState('trigger', triggerId, owner)
    ).catch(() => undefined)
  }

  // Its old instance, when the new config made another, or the one it just stopped using.
  if (previousInstanceId && previousInstanceId !== updated.composio?.triggerInstanceId)
    await releaseComposioInstance(trigger.composio, _id)

  const reconcileCron = trigger.triggerType === 'cron' && scheduleChanged

  await reconcileUpdatedCronTrigger({
    _id,
    triggerId,
    trigger,
    updated,
    currentConfigRevision,
    reconcileCron,
    update,
  })

  return serializeTrigger(updated, {
    exposePrecheckUrl: true,
    exposeReadsGate: updated.userId === actorId,
  })
}
