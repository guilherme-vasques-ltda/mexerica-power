// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { triggerConfigRevisionFilter } from '@/lib/agent/trigger-db'

import type { AgentTrigger } from '@/lib/agent/trigger-db'
import type { Filter, UpdateFilter, Collection } from 'mongodb'
import type { PrecheckEvaluation } from './trigger-precheck'

export type ConfirmationState = {
  slot: number
  sourceMillis: number
  revision: number
  candidate?: string
}

export type Confirmation = {
  prior: Filter<AgentTrigger>
  next: ConfirmationState
}

export type TriggerWrites = Pick<Collection<AgentTrigger>, 'updateOne'>

export function confirmationFor(
  trigger: AgentTrigger,
  slot: Date,
  sourceMillis: number,
  now: Date,
): Confirmation | null {
  const previous = trigger.precheckState?.confirmation
  const revision = trigger.configRevision ?? 0
  const slotTime = slot.getTime()

  if (!Number.isFinite(slotTime) || slotTime > now.getTime() || !Number.isFinite(sourceMillis))
    return null
  if (previous) {
    const lease = trigger.precheckState?.inFlight
    const recovering =
      previous.revision === revision &&
      lease !== undefined &&
      lease.expiresAt <= now &&
      sourceMillis === previous.sourceMillis

    if (recovering) {
      return {
        prior: {
          'precheckState.confirmation.slot': previous.slot,
          'precheckState.confirmation.revision': revision,
        },
        next: previous,
      }
    }
    if (slotTime <= previous.slot || sourceMillis <= previous.sourceMillis) return null
  }
  if (trigger.precheckState?.inFlight && trigger.precheckState.inFlight.expiresAt > now) return null

  return {
    prior: previous
      ? {
          'precheckState.confirmation.slot': previous.slot,
          'precheckState.confirmation.revision': previous.revision,
        }
      : { 'precheckState.confirmation': { $exists: false } },
    next: {
      revision,
      slot: slotTime,
      sourceMillis,
      ...(previous?.revision === revision && previous.candidate !== undefined
        ? { candidate: previous.candidate }
        : {}),
    },
  }
}

export function confirmReading(
  trigger: AgentTrigger,
  reading: Exclude<PrecheckEvaluation, { status: 'skipped' | 'pending' }>,
  confirmation: Confirmation,
) {
  const recovering =
    confirmation.next.slot === trigger.precheckState?.confirmation?.slot &&
    confirmation.next.revision === trigger.precheckState.confirmation.revision

  if (recovering) {
    const recoverHash = trigger.precheckState?.inFlight?.hash

    return reading.status === 'changed' && reading.hash === recoverHash ? 'dispatch' : 'skip'
  }
  if (
    reading.status === 'changed' &&
    trigger.precheckState?.lastHash !== undefined &&
    confirmation.next.candidate === reading.hash
  )
    return 'dispatch'

  return 'record'
}

export async function interruptConfirmation(
  triggers: TriggerWrites,
  trigger: AgentTrigger,
  confirmation: Confirmation,
  revisionFilter: Filter<AgentTrigger>,
) {
  await triggers.updateOne(
    {
      _id: trigger._id,
      enabled: true,
      $and: [
        triggerConfigRevisionFilter(confirmation.next.revision),
        revisionFilter,
        confirmation.prior,
      ],
    },
    { $unset: { 'precheckState.confirmation.candidate': '', 'precheckState.inFlight': '' } },
  )
}

export async function recordConfirmation(
  triggers: TriggerWrites,
  trigger: AgentTrigger,
  outcome: Exclude<PrecheckEvaluation, { status: 'skipped' | 'pending' }>,
  confirmation: Confirmation,
  revisionFilter: Filter<AgentTrigger>,
  now: Date,
): Promise<PrecheckEvaluation> {
  const { revision, slot, sourceMillis } = confirmation.next
  const hasBaseline = trigger.precheckState?.lastHash !== undefined
  const status =
    outcome.status === 'error'
      ? 'error'
      : outcome.status === 'changed' && hasBaseline
        ? 'pending'
        : 'unchanged'
  const candidate = outcome.status === 'changed' && hasBaseline ? outcome.hash : undefined
  const priorLease = trigger.precheckState?.inFlight
  const previousHash = trigger.precheckState?.lastHash
  const update: UpdateFilter<AgentTrigger> = {
    $set: {
      lastFiredAt: now,
      'precheckState.lastCheckedAt': now,
      'precheckState.lastStatus': status,
      'precheckState.confirmation': {
        revision,
        slot,
        sourceMillis,
        ...(candidate === undefined ? {} : { candidate }),
      },
      ...(outcome.status === 'changed' && !hasBaseline
        ? { 'precheckState.lastHash': outcome.hash }
        : {}),
      ...(outcome.status === 'error' ? { 'precheckState.lastError': outcome.error } : {}),
    },
    $unset: {
      'precheckState.inFlight': '',
      ...(outcome.status === 'error' ? {} : { 'precheckState.lastError': '' }),
    },
  }
  const saved = await triggers.updateOne(
    {
      _id: trigger._id,
      enabled: true,
      $and: [
        triggerConfigRevisionFilter(revision),
        revisionFilter,
        { $or: [{ expiresAt: { $exists: false } }, { expiresAt: { $gt: now } }] },
        confirmation.prior,
        { 'precheckState.lastHash': previousHash ?? { $exists: false } },
        priorLease
          ? {
              'precheckState.inFlight.token': priorLease.token,
              'precheckState.inFlight.expiresAt': { $lte: now },
            }
          : { 'precheckState.inFlight': { $exists: false } },
      ],
    },
    update,
  )

  if (outcome.status === 'error' || status === 'error') return outcome

  return { status: saved.matchedCount ? status : 'skipped', hash: outcome.hash }
}
