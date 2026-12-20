// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Conservative goal verification (Phase 4): local heuristic + optional consented Jev fallback,
// explicit "Save" receipt rule, and at most 1 contradiction recheck. Read-only, never emits input.
import {
  VERIFY_LIMITS,
  consistentEvidence,
  isVerificationJournalEntry,
  isVerificationVerdict,
} from '../../../../../../packages/skyberga/src/v1.5.ts'
import type {
  StepExpectationKind,
  StepVerifyResult,
  VerificationJournalEntry,
  VerificationVerdict,
  VerifyErrorCode,
} from '../../../../../../packages/skyberga/src/v1.5.ts'

import {
  detectWindowAnomaly,
  hasSaveButtonVisible,
  hasSaveReceipt,
  hasVisibleError,
  isSaveGoal,
} from './verify-rules.ts'
import type { VerificationEvidence } from './verify-rules.ts'

export type GoalDeciderInput = {
  goal: string
  saveGoal: boolean
  hasSaveReceipt: boolean
  hasVisibleError: boolean
  lastStepResult: StepVerifyResult
  treeTexts: readonly string[]
}

export type GoalDecider = (
  input: GoalDeciderInput,
  signal: AbortSignal,
) => Promise<VerificationVerdict | null>

export type GoalEvaluation = {
  verdict: VerificationVerdict
  /** True ONLY when evidence confirms the goal is complete; UI shows "Done" only when true. */
  confirmed: boolean
  code?: VerifyErrorCode
  rechecked: boolean
  source: 'local' | 'jev'
  journal: VerificationJournalEntry
}

export function buildVerifyJournal(
  expectation: StepExpectationKind,
  result: StepVerifyResult,
  waitedMs: number,
  extra?: {
    verdict?: VerificationVerdict
    code?: VerifyErrorCode
    rechecked?: boolean
    retryEligible?: boolean
  },
): VerificationJournalEntry {
  const entry: VerificationJournalEntry = {
    expectation,
    result,
    waitedMs: Math.max(0, Math.round(waitedMs)),
    ...(extra?.verdict ? { verdict: extra.verdict } : {}),
    ...(extra?.code ? { code: extra.code } : {}),
    ...(extra?.rechecked !== undefined ? { rechecked: extra.rechecked } : {}),
    ...(extra?.retryEligible !== undefined ? { retryEligible: extra.retryEligible } : {}),
  }

  if (!isVerificationJournalEntry(entry)) {
    throw new Error('Invalid verification journal entry')
  }

  return entry
}

function clampTimeout(ms: number | undefined, fallback: number, max: number): number {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return fallback

  return Math.min(max, Math.max(1, Math.round(ms)))
}

/**
 * Conservative local goal heuristic.
 * Never declares `complete` without verified evidence; enforces the explicit "Save" receipt rule.
 */
export function evaluateGoalLocal(
  goal: string,
  evidence: VerificationEvidence | null,
  lastStepResult: StepVerifyResult,
): { verdict: VerificationVerdict; code?: VerifyErrorCode } {
  if (!evidence?.captureOk) {
    return { verdict: 'unknown', code: 'verify_unconfirmed' }
  }
  const anomaly = detectWindowAnomaly(
    { bounds: evidence.beforeWindowBounds, modalOpen: evidence.beforeModalOpen },
    { bounds: evidence.afterWindowBounds, modalOpen: evidence.afterModalOpen },
  )

  if (anomaly) {
    return { verdict: 'incomplete', code: 'plan_aborted' }
  }
  if (hasVisibleError(evidence.treeTexts, evidence.afterModalOpen === true)) {
    return { verdict: 'incomplete', code: 'verify_failed' }
  }
  if (
    evidence.observedSummary &&
    !consistentEvidence({ verified: true, observedSummary: evidence.observedSummary })
  ) {
    return { verdict: 'unknown', code: 'verify_unconfirmed' }
  }
  if (isSaveGoal(goal)) {
    if (lastStepResult === 'verified' && hasSaveReceipt(evidence.treeTexts)) {
      return { verdict: 'complete' }
    }
    if (lastStepResult === 'failed' || hasSaveButtonVisible(evidence.treeTexts)) {
      return { verdict: 'incomplete', code: 'verify_unconfirmed' }
    }

    return { verdict: 'unknown', code: 'verify_unconfirmed' }
  }
  if (lastStepResult === 'verified') {
    return { verdict: 'complete' }
  }
  if (lastStepResult === 'failed') {
    return { verdict: 'incomplete', code: 'verify_failed' }
  }

  return { verdict: 'unknown', code: 'verify_unconfirmed' }
}

function hasGoalContradiction(
  goal: string,
  evidence: VerificationEvidence,
  verdict: VerificationVerdict,
): boolean {
  if (verdict !== 'complete') return false
  if (hasVisibleError(evidence.treeTexts, evidence.afterModalOpen === true)) return true
  if (isSaveGoal(goal) && !hasSaveReceipt(evidence.treeTexts)) return true

  return false
}

async function askJevWithTimeout(
  jevDecide: GoalDecider,
  input: GoalDeciderInput,
  timeoutMs: number,
  parentSignal?: AbortSignal,
): Promise<VerificationVerdict | null> {
  const timeoutSignal = AbortSignal.timeout(timeoutMs)
  const signal = parentSignal ? AbortSignal.any([parentSignal, timeoutSignal]) : timeoutSignal

  try {
    const verdict = await jevDecide(input, signal)

    return !signal.aborted && isVerificationVerdict(verdict) ? verdict : null
  } catch {
    return null
  }
}

/**
 * Evaluates whether the overall goal is complete before reporting "Done".
 * Uses optional consented Jev with a short timeout (~1.5 s) and automatic local fallback,
 * enforces the conservative "Save" receipt rule, and allows at most 1 contradiction recheck.
 */
export async function evaluateGoal(
  goal: string,
  evidence: VerificationEvidence | null,
  lastStepResult: StepVerifyResult,
  options: {
    jevConsent?: boolean
    jevDecide?: GoalDecider
    jevTimeoutMs?: number
    reobserve?: (signal: AbortSignal) => Promise<VerificationEvidence | null>
    signal?: AbortSignal
    now?: () => number
    onJournal?: (entry: VerificationJournalEntry) => void
  } = {},
): Promise<GoalEvaluation> {
  const now = options.now ?? (() => performance.now())
  const start = now()
  const signal = options.signal ?? new AbortController().signal
  const jevTimeoutMs = clampTimeout(options.jevTimeoutMs, VERIFY_LIMITS.jevTimeoutMs, 3000)

  const decideOnce = async (
    current: VerificationEvidence | null,
  ): Promise<{ verdict: VerificationVerdict; code?: VerifyErrorCode; source: 'local' | 'jev' }> => {
    if (!current?.captureOk) {
      return { verdict: 'unknown', code: 'verify_unconfirmed', source: 'local' }
    }
    if (options.jevConsent === true && options.jevDecide && !signal.aborted) {
      const jevVerdict = await askJevWithTimeout(
        options.jevDecide,
        {
          goal: goal.slice(0, VERIFY_LIMITS.maxGoalChars),
          saveGoal: isSaveGoal(goal),
          hasSaveReceipt: hasSaveReceipt(current.treeTexts),
          hasVisibleError: hasVisibleError(current.treeTexts, current.afterModalOpen === true),
          lastStepResult,
          treeTexts: current.treeTexts ?? [],
        },
        jevTimeoutMs,
        signal,
      )

      if (jevVerdict) {
        return {
          verdict: jevVerdict,
          code: jevVerdict === 'complete' ? undefined : 'verify_unconfirmed',
          source: 'jev',
        }
      }
    }
    const local = evaluateGoalLocal(goal, current, lastStepResult)

    return { ...local, source: 'local' }
  }

  let active = evidence
  let decision = await decideOnce(active)
  let rechecked = false

  if (active && hasGoalContradiction(goal, active, decision.verdict)) {
    if (options.reobserve && !signal.aborted) {
      rechecked = true
      active = await options.reobserve(signal).catch(() => null)
      if (!active?.captureOk) {
        decision = { verdict: 'unknown', code: 'verify_unconfirmed', source: 'local' }
      } else {
        decision = await decideOnce(active)
        if (hasGoalContradiction(goal, active, decision.verdict)) {
          decision = { verdict: 'unknown', code: 'verify_unconfirmed', source: decision.source }
        }
      }
    } else {
      decision = { verdict: 'unknown', code: 'verify_unconfirmed', source: decision.source }
    }
  }

  const confirmed = decision.verdict === 'complete'
  let stepResult: StepVerifyResult = 'unknown'

  if (confirmed) stepResult = 'verified'
  else if (decision.verdict === 'incomplete') stepResult = 'failed'
  const journal = buildVerifyJournal('none', stepResult, now() - start, {
    verdict: decision.verdict,
    code: confirmed ? undefined : (decision.code ?? 'verify_unconfirmed'),
    rechecked,
  })

  options.onJournal?.(journal)

  return {
    verdict: decision.verdict,
    confirmed,
    ...(confirmed ? {} : { code: decision.code ?? 'verify_unconfirmed' }),
    rechecked,
    source: decision.source,
    journal,
  }
}
