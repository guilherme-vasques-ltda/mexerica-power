// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { classifyCandidate } from './autopilot-classifier'
import { findStaleProposalIds, selectDiagnosticCandidates } from './autopilot-gate'
import {
  abortAutopilotAnalysis,
  claimAutopilotAnalysis,
  dismissAutopilotProposal,
  finishAutopilotAnalysis,
  listOpenAutopilotDocs,
  markAutopilotStale,
  toAutopilotView,
} from './autopilot-store'

import type { DiagnosticCandidate, GateDeps } from './autopilot-gate'
import type { AutopilotClassification, AutopilotProposalView } from './autopilot-store'
import type { Scope } from './proposal-store'

const DIAGNOSE_BUDGET_MS = 25_000

export type AutopilotDiagnoseResult = {
  checked: number
  created: number
  failed: number
  proposals: AutopilotProposalView[]
}

export type AutopilotDeps = {
  now: () => Date
  gate: Partial<GateDeps>
  classify: (
    scope: Scope,
    candidate: DiagnosticCandidate,
    locale: string,
  ) => Promise<AutopilotClassification>
}

const defaultDeps: AutopilotDeps = {
  now: () => new Date(),
  gate: {},
  classify: classifyCandidate,
}

/** Open diagnostic proposals whose source tasks are still private, idle and unchanged. */
export async function listAutopilotProposals(
  scope: Scope,
  overrides: Partial<AutopilotDeps> = {},
): Promise<AutopilotProposalView[]> {
  const deps: AutopilotDeps = { ...defaultDeps, ...overrides }
  const now = deps.now()
  const docs = await listOpenAutopilotDocs(scope, now)

  if (!docs.length) return []
  const staleIds = await findStaleProposalIds(scope, docs, { ...deps.gate, now: deps.now })

  if (staleIds.length) await markAutopilotStale(scope, staleIds, now)
  const stale = new Set(staleIds)

  return docs
    .filter((doc) => !stale.has(doc._id))
    .map(toAutopilotView)
    .filter((item): item is AutopilotProposalView => item !== null)
}

/**
 * Manual diagnostic pass: filters private idle tasks with zero tokens, then classifies each
 * eligible candidate in an isolated tool-less session and stores structured proposals only.
 */
export async function runAutopilotDiagnostic(
  scope: Scope,
  locale = 'en',
  overrides: Partial<AutopilotDeps> = {},
): Promise<AutopilotDiagnoseResult> {
  const deps: AutopilotDeps = { ...defaultDeps, ...overrides }
  const started = deps.now().getTime()
  const candidates = await selectDiagnosticCandidates(scope, { ...deps.gate, now: deps.now })

  if (!candidates.length) {
    return {
      checked: 0,
      created: 0,
      failed: 0,
      proposals: await listAutopilotProposals(scope, deps),
    }
  }
  let checked = 0
  let created = 0
  let failed = 0

  for (const candidate of candidates) {
    if (checked > 0 && deps.now().getTime() - started >= DIAGNOSE_BUDGET_MS) break
    const claim = await claimAutopilotAnalysis(scope, candidate, deps.now())

    if (!claim.claimed) continue
    checked += 1
    try {
      const result = await deps.classify(scope, candidate, locale)
      const saved = await finishAutopilotAnalysis(scope, claim.id, result, deps.now())

      if (saved && result.verdict !== 'finished') created += 1
    } catch (error) {
      await abortAutopilotAnalysis(scope, claim.id)
      // Surface missing-computer directly when nothing else succeeded yet.
      if (error instanceof AppError && error.code === 'berga_runtime_required' && checked === 1)
        throw error
      failed += 1
      logError('mexerica.berga.autopilot_classify_failed', error, {
        team_id: scope.teamId,
        session_id: candidate.sessionId,
      })
    }
  }

  return {
    checked,
    created,
    failed,
    proposals: await listAutopilotProposals(scope, deps),
  }
}

export const dismissAutopilot = (scope: Scope, id: string) => dismissAutopilotProposal(scope, id)
