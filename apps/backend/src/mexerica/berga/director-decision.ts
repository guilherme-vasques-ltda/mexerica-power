// The optional decision can veto a continuation. Never pass tools, lessons or the proposed reply.
import { directorDecisionKeys } from '@/config/mexerica-berga-autopilot'

import { decisionScore } from '../../../../../packages/skyberga/src/director-decision.ts'

import { readTeamPlan } from './autopilot-gateway'
import { managedDecision, managedDirector } from './director-cloud'
import { personalDecision } from './director-connections'
import { directorDecisionState } from './director-decision-state'
import { DIRECTOR_DECISIONS } from './director-policy'

import type { DiagnosticCandidate } from './autopilot-gate'
import type { DirectorDecision, DirectorSettings } from './director-policy'
import type { Scope } from './proposal-store'

export function availableDecisions(userId: string) {
  const keys = directorDecisionKeys(userId)

  return DIRECTOR_DECISIONS.filter((name) => !!keys[name])
}

const agrees = (score: number | null) => score !== null && score >= 0.95 && score <= 1

export async function decisionAgrees(
  provider: DirectorDecision,
  candidate: DiagnosticCandidate,
  key: string | undefined,
  deadlineAt?: number,
  send: (url: string, init: RequestInit) => Promise<Response> = fetch,
) {
  const ms = Math.min(5000, (deadlineAt ?? Infinity) - Date.now())
  const state = directorDecisionState(candidate)

  if (!key || ms <= 0 || !state) return false

  return agrees(await decisionScore(provider, state, key, AbortSignal.timeout(ms), send))
}

export async function directorDecisionAgrees(
  scope: Scope,
  settings: DirectorSettings,
  candidate: DiagnosticCandidate,
  deadlineAt?: number,
) {
  const managed = managedDirector()
  const { decisionConnection, decisionModel } = settings

  if (!managed && !decisionConnection) {
    return (
      !decisionModel ||
      decisionAgrees(
        decisionModel,
        candidate,
        directorDecisionKeys(scope.userId)[decisionModel],
        deadlineAt,
      )
    )
  }
  const state = directorDecisionState(candidate)
  const ms = Math.min(5000, (deadlineAt ?? Infinity) - Date.now())

  if (!state || ms <= 0) return false
  try {
    if (managed)
      return agrees(await managedDecision(scope, state, AbortSignal.timeout(ms), readTeamPlan))

    return (
      !!decisionConnection &&
      agrees(await personalDecision(scope, decisionConnection, state, Date.now() + ms))
    )
  } catch {
    return false
  }
}
