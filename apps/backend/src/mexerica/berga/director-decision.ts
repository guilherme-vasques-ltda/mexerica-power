// The optional decision can veto a continuation. Never pass tools, lessons or the proposed reply.
import { directorDecisionKeys } from '@/config/mexerica-berga-autopilot'

import {
  decisionScore,
  isDecisionState,
} from '../../../../../packages/skyberga/src/director-decision.ts'

import { autoQuestionRefusal } from './autopilot-auto-question'
import { readTeamPlan } from './autopilot-gateway'
import { managedDecision, managedDirector } from './director-cloud'
import { personalDecision } from './director-connections'
import { DIRECTOR_DECISIONS } from './director-policy'

import type { DiagnosticCandidate } from './autopilot-gate'
import type { DirectorDecision, DirectorSettings } from './director-policy'
import type { Scope } from './proposal-store'

export function availableDecisions(userId: string) {
  const keys = directorDecisionKeys(userId)

  return DIRECTOR_DECISIONS.filter((name) => !!keys[name])
}

function decisionState(candidate: DiagnosticCandidate) {
  const owner = candidate.excerpt.findLast((line) => line.role === 'user')?.text
  const question = candidate.excerpt.at(-1)
  const state = { owner, question: question?.text, interrupted: candidate.interrupted }

  if (
    question?.role !== 'assistant' ||
    !isDecisionState(state) ||
    autoQuestionRefusal(state.owner) ||
    autoQuestionRefusal(state.question)
  )
    return null

  return state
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
  const state = decisionState(candidate)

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
  const state = decisionState(candidate)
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
