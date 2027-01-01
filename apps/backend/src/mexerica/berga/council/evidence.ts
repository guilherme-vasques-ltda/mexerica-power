import {
  actionUnavailable,
  councilChanged,
  councilDisabled,
  councilRoute,
  isolationUnavailable,
  participantsStillEligible,
  secondOpinionUnavailable,
} from './policy'
import { councilView, expiredCouncilRound } from './round'
import { accessCouncilDocument } from './access'
import { replaceCouncilRound, roundStart } from './service'
import { readCouncilSettings, saveRound } from './store'

import type { CouncilCriterion, CouncilEvidence, CouncilObservation, CouncilScope } from './types'

export function observeCouncilEvidence(
  pending: CouncilEvidence,
  observation: CouncilObservation,
  at: Date,
): CouncilEvidence {
  const { criterion } = pending
  const observed = { ...pending, observation, observedAt: at.toISOString() }

  if ('reason' in observation) return { ...observed, status: 'not_verified' }
  if (criterion.kind === 'threshold' && 'value' in observation) {
    return {
      ...observed,
      status: 'reported',
      meetsMinimum:
        criterion.operator === 'gte'
          ? observation.value >= criterion.threshold
          : observation.value <= criterion.threshold,
    }
  }
  if (criterion.kind === 'threshold' || !('units' in observation)) throw actionUnavailable()
  const marginCents = observation.units * (observation.unitRevenueCents - observation.unitCostCents)

  return {
    ...observed,
    status: 'calculated',
    marginCents,
    meetsMinimum: marginCents >= criterion.minimumMarginCents,
  }
}

export async function openCouncilReview(
  scope: CouncilScope,
  id: string,
  version: number,
  criterion: CouncilCriterion,
) {
  const doc = await accessCouncilDocument(scope, id)
  const { current } = doc

  if (current.version !== version) throw councilChanged()
  if (
    !['completed', 'partial', 'expired'].includes(current.status) ||
    !current.opinions.a ||
    !current.opinions.b ||
    version >= Number.MAX_SAFE_INTEGER
  )
    throw actionUnavailable()
  const now = new Date()

  if (!(await readCouncilSettings(scope)).enabled) throw councilDisabled()
  const route = await councilRoute(scope, current.routeId)

  if (!route) throw isolationUnavailable()
  if (route.stamp !== current.routeStamp) throw councilChanged()
  if (
    !(await participantsStillEligible(
      scope,
      doc.originSessionId,
      current.participants,
      current.draft.locale,
    ))
  )
    throw secondOpinionUnavailable()

  const { draft, opinions, critique, participants, routeId, routeStamp } = current

  return replaceCouncilRound(doc, {
    ...roundStart(version + 1, now),
    mode: 'review',
    status: 'awaiting_evidence',
    draft,
    participants,
    routeId,
    routeStamp,
    opinions,
    critique,
    replies: {},
    evidence: { criterion, agreedAt: now.toISOString(), status: 'pending' },
  })
}

export async function addCouncilObservation(
  scope: CouncilScope,
  id: string,
  version: number,
  observation: CouncilObservation,
) {
  const doc = await accessCouncilDocument(scope, id)
  const { current } = doc

  if (current.version !== version) throw councilChanged()
  if (current.status !== 'awaiting_evidence' || current.evidence?.status !== 'pending')
    throw actionUnavailable()
  const now = new Date()
  const saved = await saveRound(
    doc,
    current.deadlineAt <= now
      ? expiredCouncilRound(current)
      : {
          ...current,
          status: 'queued',
          statusSince: now,
          evidence: observeCouncilEvidence(current.evidence, observation, now),
        },
  )

  if (!saved) throw councilChanged()

  return councilView(saved)
}
