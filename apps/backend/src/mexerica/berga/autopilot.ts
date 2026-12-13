// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { listAutopilotAudit } from './autopilot-audit'
import { classifyCandidate } from './autopilot-classifier'
import { deliverAutopilotReply } from './autopilot-deliver'
import {
  classifyProposalsFreshness,
  selectDiagnosticCandidates,
  verifyCandidateLive,
} from './autopilot-gate'
import { raceDeadline, runBestEffort } from './autopilot-gateway'
import {
  abortAutopilotAnalysis,
  claimAutopilotAnalysis,
  dismissAutopilotProposal,
  finishAutopilotAnalysis,
  listOpenAutopilotDocs,
  markAutopilotStale,
  toAutopilotView,
} from './autopilot-store'

import type { AutopilotAuditView } from './autopilot-audit'
import type { AutopilotSendResult, DeliverDeps } from './autopilot-deliver'
import type { DiagnosticCandidate, GateDeps } from './autopilot-gate'
import type {
  AutopilotClaim,
  AutopilotClassification,
  AutopilotProposalDoc,
  AutopilotProposalView,
} from './autopilot-store'
import type { Scope } from './proposal-store'

export const DIAGNOSE_BUDGET_MS = 45_000
const LIST_RESERVE_MS = 4_000
const MIN_CANDIDATE_WINDOW_MS = 4_000
const ABORT_TIMEOUT_MS = 2_000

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
  budgetMs?: number
  gate: Partial<GateDeps>
  store: Partial<AutopilotStoreDeps>
  classify: (
    scope: Scope,
    candidate: DiagnosticCandidate,
    locale: string,
    options?: { deadlineAt?: number },
  ) => Promise<AutopilotClassification>
  onCreated?: (proposalId: string) => void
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
    .map((doc) => toAutopilotView(doc, now))
    .filter((item): item is AutopilotProposalView => item !== null)
}

function isRuntimeConfigError(error: unknown): error is AppError {
  return (
    error instanceof AppError && error.status === 409 && error.code.startsWith('berga_runtime_')
  )
}

type CandidateOutcome =
  | { kind: 'skipped' }
  | { kind: 'done'; created: boolean; proposalId?: string }
  | { kind: 'failed'; runtimeError?: AppError }

async function diagnoseOne(input: {
  scope: Scope
  candidate: DiagnosticCandidate
  locale: string
  workDeadlineAt: number
  deadlineAt: number
  deps: AutopilotDeps
  store: AutopilotStoreDeps
  gateDeps: Partial<GateDeps>
}): Promise<CandidateOutcome> {
  const { scope, candidate, locale, workDeadlineAt, deadlineAt, deps, store, gateDeps } = input
  const workRemaining = () => workDeadlineAt - deps.now().getTime()
  const abortClaim = (id: string, leaseId: string) =>
    runBestEffort(
      () => store.abort(scope, id, leaseId),
      ABORT_TIMEOUT_MS,
      deadlineAt - deps.now().getTime(),
    )
  let claim: AutopilotClaim

  try {
    claim = await raceDeadline(() => store.claim(scope, candidate, deps.now()), workRemaining(), {
      onLateResolve: (late) => {
        if (late.claimed) void abortClaim(late.id, late.leaseId)
      },
    })
  } catch (error) {
    logError('mexerica.berga.autopilot_classify_failed', error, {
      team_id: scope.teamId,
      session_id: candidate.sessionId,
    })

    return { kind: 'failed' }
  }
  if (!claim.claimed) return { kind: 'skipped' }
  try {
    const liveBefore = await raceDeadline(
      () => verifyCandidateLive(scope, candidate.sessionId, candidate.lastHumanMessageId, gateDeps),
      workRemaining(),
    )

    if (!liveBefore) {
      await abortClaim(claim.id, claim.leaseId)

      return { kind: 'skipped' }
    }
    const result = await raceDeadline(
      () => deps.classify(scope, liveBefore, locale, { deadlineAt: workDeadlineAt }),
      workRemaining(),
    )
    const liveAfter = await raceDeadline(
      () => verifyCandidateLive(scope, candidate.sessionId, candidate.lastHumanMessageId, gateDeps),
      workRemaining(),
    )

    if (!liveAfter) {
      await abortClaim(claim.id, claim.leaseId)

      return { kind: 'skipped' }
    }
    const saved = await raceDeadline(
      () => store.finish(scope, claim.id, claim.leaseId, result, deps.now()),
      workRemaining(),
    )

    const created = saved && result.verdict !== 'finished'

    return { kind: 'done', created, ...(created ? { proposalId: claim.id } : {}) }
  } catch (error) {
    await abortClaim(claim.id, claim.leaseId)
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

function diagnoseBudget(deps: AutopilotDeps) {
  const budgetMs = deps.budgetMs ?? DIAGNOSE_BUDGET_MS
  const deadlineAt = deps.now().getTime() + budgetMs
  const reserveMs = Math.min(LIST_RESERVE_MS, Math.floor(budgetMs / 4))

  return {
    deadlineAt,
    workDeadlineAt: deadlineAt - reserveMs,
    minWindowMs: Math.min(MIN_CANDIDATE_WINDOW_MS, Math.floor(budgetMs / 4)),
    remaining: () => deadlineAt - deps.now().getTime(),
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
  const { deadlineAt, workDeadlineAt, minWindowMs, remaining } = diagnoseBudget(deps)
  const gateDeps: Partial<GateDeps> = { ...deps.gate, now: deps.now }
  const candidates = await raceDeadline(
    () => selectDiagnosticCandidates(scope, gateDeps),
    remaining(),
  )
  let checked = 0
  let succeeded = 0
  let created = 0
  let failed = 0
  let firstRuntimeError: AppError | null = null

  for (const candidate of candidates) {
    if (workDeadlineAt - deps.now().getTime() < minWindowMs) break
    const outcome = await diagnoseOne({
      scope,
      candidate,
      locale,
      workDeadlineAt,
      deadlineAt,
      deps,
      store,
      gateDeps,
    })

    if (outcome.kind === 'skipped') continue
    checked += 1
    if (outcome.kind === 'done') {
      succeeded += 1
      if (outcome.proposalId) {
        created += 1
        deps.onCreated?.(outcome.proposalId)
      }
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
    proposals: await raceDeadline(() => listAutopilotProposals(scope, deps), remaining()),
  }
}

export const dismissAutopilot = (scope: Scope, id: string) => dismissAutopilotProposal(scope, id)

export const sendAutopilotReply = (
  scope: Scope,
  id: string,
  input: { reply?: string; locale?: string } = {},
  overrides?: Partial<DeliverDeps>,
): Promise<AutopilotSendResult> =>
  deliverAutopilotReply(scope, id, { ...input, mode: 'assisted' }, overrides)

export const listAutopilotHistory = (scope: Scope): Promise<AutopilotAuditView[]> =>
  listAutopilotAudit(scope)
