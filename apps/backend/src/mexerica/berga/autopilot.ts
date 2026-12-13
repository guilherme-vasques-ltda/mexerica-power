// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { classifyCandidate } from './autopilot-classifier'
import {
  classifyProposalsFreshness,
  selectDiagnosticCandidates,
  verifyCandidateLive,
} from './autopilot-gate'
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
import type {
  AutopilotClaim,
  AutopilotClassification,
  AutopilotProposalDoc,
  AutopilotProposalView,
} from './autopilot-store'
import type { Scope } from './proposal-store'

export const DIAGNOSE_BUDGET_MS = 45_000
const MIN_CANDIDATE_WINDOW_MS = 4_000

export type AutopilotDiagnoseResult = {
  checked: number
  created: number
  failed: number
  proposals: AutopilotProposalView[]
}

export type AutopilotStoreDeps = {
  claim: (
    scope: Scope,
    input: { sessionId: string; lastHumanMessageId: string; taskTitle: string },
    now: Date,
  ) => Promise<AutopilotClaim>
  finish: (
    scope: Scope,
    id: string,
    leaseId: string,
    result: AutopilotClassification,
    now: Date,
  ) => Promise<boolean>
  abort: (scope: Scope, id: string, leaseId: string) => Promise<void>
  listOpen: (scope: Scope, now: Date) => Promise<AutopilotProposalDoc[]>
  markStale: (scope: Scope, ids: string[], now: Date) => Promise<void>
}

export type AutopilotDeps = {
  now: () => Date
  gate: Partial<GateDeps>
  store: Partial<AutopilotStoreDeps>
  classify: (
    scope: Scope,
    candidate: DiagnosticCandidate,
    locale: string,
    options?: { deadlineAt?: number },
  ) => Promise<AutopilotClassification>
}

const defaultStore: AutopilotStoreDeps = {
  claim: claimAutopilotAnalysis,
  finish: finishAutopilotAnalysis,
  abort: abortAutopilotAnalysis,
  listOpen: listOpenAutopilotDocs,
  markStale: markAutopilotStale,
}

const defaultDeps: AutopilotDeps = {
  now: () => new Date(),
  gate: {},
  store: {},
  classify: classifyCandidate,
}

/** Open diagnostic proposals whose source tasks are still private, idle and unchanged. */
export async function listAutopilotProposals(
  scope: Scope,
  overrides: Partial<AutopilotDeps> = {},
): Promise<AutopilotProposalView[]> {
  const deps: AutopilotDeps = { ...defaultDeps, ...overrides }
  const store: AutopilotStoreDeps = { ...defaultStore, ...deps.store }
  const now = deps.now()
  const docs = await store.listOpen(scope, now)

  if (!docs.length) return []
  const { staleIds, hiddenIds } = await classifyProposalsFreshness(scope, docs, {
    ...deps.gate,
    now: deps.now,
  })

  if (staleIds.length) await store.markStale(scope, staleIds, now)
  const omitted = new Set([...staleIds, ...hiddenIds])

  return docs
    .filter((doc) => !omitted.has(doc._id))
    .map(toAutopilotView)
    .filter((item): item is AutopilotProposalView => item !== null)
}

function isRuntimeConfigError(error: unknown): error is AppError {
  return (
    error instanceof AppError && error.status === 409 && error.code.startsWith('berga_runtime_')
  )
}

type CandidateOutcome =
  | { kind: 'skipped' }
  | { kind: 'done'; created: boolean }
  | { kind: 'failed'; runtimeError?: AppError }

async function diagnoseOne(input: {
  scope: Scope
  candidate: DiagnosticCandidate
  locale: string
  deadlineAt: number
  deps: AutopilotDeps
  store: AutopilotStoreDeps
  gateDeps: Partial<GateDeps>
}): Promise<CandidateOutcome> {
  const { scope, candidate, locale, deadlineAt, deps, store, gateDeps } = input
  const claim = await store.claim(scope, candidate, deps.now())

  if (!claim.claimed) return { kind: 'skipped' }
  try {
    const liveBefore = await verifyCandidateLive(
      scope,
      candidate.sessionId,
      candidate.lastHumanMessageId,
      gateDeps,
    )

    if (!liveBefore) {
      await store.abort(scope, claim.id, claim.leaseId)

      return { kind: 'skipped' }
    }
    const result = await deps.classify(scope, liveBefore, locale, { deadlineAt })
    const liveAfter = await verifyCandidateLive(
      scope,
      candidate.sessionId,
      candidate.lastHumanMessageId,
      gateDeps,
    )

    if (!liveAfter) {
      await store.abort(scope, claim.id, claim.leaseId)

      return { kind: 'skipped' }
    }
    const saved = await store.finish(scope, claim.id, claim.leaseId, result, deps.now())

    return { kind: 'done', created: saved && result.verdict !== 'finished' }
  } catch (error) {
    await store.abort(scope, claim.id, claim.leaseId)
    logError('mexerica.berga.autopilot_classify_failed', error, {
      team_id: scope.teamId,
      session_id: candidate.sessionId,
    })

    return {
      kind: 'failed',
      ...(isRuntimeConfigError(error) ? { runtimeError: error } : {}),
    }
  }
}

/**
 * Manual diagnostic pass: filters private idle tasks with zero tokens, re-verifies each
 * candidate immediately before and after isolated classification, and stores proposals only.
 */
export async function runAutopilotDiagnostic(
  scope: Scope,
  locale = 'en',
  overrides: Partial<AutopilotDeps> = {},
): Promise<AutopilotDiagnoseResult> {
  const deps: AutopilotDeps = { ...defaultDeps, ...overrides }
  const store: AutopilotStoreDeps = { ...defaultStore, ...deps.store }
  const deadlineAt = deps.now().getTime() + DIAGNOSE_BUDGET_MS
  const gateDeps: Partial<GateDeps> = { ...deps.gate, now: deps.now }
  const candidates = await selectDiagnosticCandidates(scope, gateDeps)

  if (!candidates.length) {
    return {
      checked: 0,
      created: 0,
      failed: 0,
      proposals: await listAutopilotProposals(scope, deps),
    }
  }
  let checked = 0
  let succeeded = 0
  let created = 0
  let failed = 0
  let firstRuntimeError: AppError | null = null

  for (const candidate of candidates) {
    if (deadlineAt - deps.now().getTime() < MIN_CANDIDATE_WINDOW_MS) break
    const outcome = await diagnoseOne({
      scope,
      candidate,
      locale,
      deadlineAt,
      deps,
      store,
      gateDeps,
    })

    if (outcome.kind === 'skipped') continue
    checked += 1
    if (outcome.kind === 'done') {
      succeeded += 1
      if (outcome.created) created += 1
      continue
    }
    failed += 1
    if (outcome.runtimeError) {
      firstRuntimeError ??= outcome.runtimeError
      if (succeeded === 0) throw outcome.runtimeError
    }
  }
  if (checked > 0 && failed === checked && firstRuntimeError) throw firstRuntimeError

  return {
    checked,
    created,
    failed,
    proposals: await listAutopilotProposals(scope, deps),
  }
}

export const dismissAutopilot = (scope: Scope, id: string) => dismissAutopilotProposal(scope, id)
