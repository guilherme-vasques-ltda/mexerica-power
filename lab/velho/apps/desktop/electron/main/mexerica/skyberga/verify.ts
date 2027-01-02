// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Pure step expectation verification (Phase 4). Reuses FRAME_GRID/frameChanged from
// capture-adapter. Strictly read-only: never emits clicks, keystrokes, or scrolls.
import { VERIFY_LIMITS, isStepExpectation } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type {
  Bounds,
  StepExpectation,
  StepVerifyResult,
  VerificationJournalEntry,
  VerifyErrorCode,
} from '../../../../../../packages/skyberga/src/v1.5.ts'

import { FRAME_GRID, frameChanged } from './capture-adapter.ts'
import { buildVerifyJournal, evaluateGoal, evaluateGoalLocal } from './verify-goal.ts'
import {
  detectWindowAnomaly,
  hasSaveReceipt,
  hasVisibleError,
  isSaveGoal,
  treeContainsText,
} from './verify-rules.ts'
import type { VerificationActionKind, VerificationEvidence, WindowAnomaly } from './verify-rules.ts'
import type { GoalDecider, GoalDeciderInput, GoalEvaluation } from './verify-goal.ts'

export {
  detectWindowAnomaly,
  evaluateGoal,
  evaluateGoalLocal,
  hasSaveReceipt,
  hasVisibleError,
  isSaveGoal,
}
export type {
  GoalDecider,
  GoalDeciderInput,
  GoalEvaluation,
  VerificationActionKind,
  VerificationEvidence,
  WindowAnomaly,
}

const GRID_BYTES = FRAME_GRID.width * FRAME_GRID.height * 4

export type StepCheckOutcome = {
  ok: boolean
  result: StepVerifyResult
  code?: VerifyErrorCode
  reason?:
    | WindowAnomaly
    | 'invalid_expectation'
    | 'capture_failed'
    | 'empty_evidence'
    | 'text_not_found'
    | 'no_region_change'
    | 'timeout'
    | 'aborted'
  retryEligible: boolean
}

export type WaitStepOptions = {
  timeoutMs?: number
  pollIntervalMs?: number
  retryOnce?: boolean
  signal?: AbortSignal
  now?: () => number
  sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  onJournal?: (entry: VerificationJournalEntry) => void
}

function clampTimeout(ms: number | undefined, fallback: number, max: number): number {
  if (typeof ms !== 'number' || !Number.isFinite(ms) || ms <= 0) return fallback

  return Math.min(max, Math.max(1, Math.round(ms)))
}

function regionGridChanged(
  before: Uint8Array,
  after: Uint8Array,
  threshold: number,
  rect?: Bounds,
  frameBounds?: Bounds | null,
): boolean {
  if (!rect || !frameBounds || frameBounds.width <= 0 || frameBounds.height <= 0) {
    return frameChanged(before, after, threshold)
  }
  if (
    before.length !== GRID_BYTES ||
    after.length !== GRID_BYTES ||
    !Number.isFinite(threshold) ||
    threshold <= 0 ||
    threshold > 1
  ) {
    return false
  }
  const scaleX = FRAME_GRID.width / frameBounds.width
  const scaleY = FRAME_GRID.height / frameBounds.height
  const x0 = Math.max(0, Math.floor((rect.x - frameBounds.x) * scaleX))
  const y0 = Math.max(0, Math.floor((rect.y - frameBounds.y) * scaleY))
  const x1 = Math.min(FRAME_GRID.width, Math.ceil((rect.x + rect.width - frameBounds.x) * scaleX))
  const y1 = Math.min(FRAME_GRID.height, Math.ceil((rect.y + rect.height - frameBounds.y) * scaleY))

  if (x1 <= x0 || y1 <= y0) return false
  let diff = 0
  let pixels = 0

  for (let y = y0; y < y1; y++) {
    for (let x = x0; x < x1; x++) {
      const at = (y * FRAME_GRID.width + x) * 4

      diff +=
        Math.abs((before[at] ?? 0) - (after[at] ?? 0)) +
        Math.abs((before[at + 1] ?? 0) - (after[at + 1] ?? 0)) +
        Math.abs((before[at + 2] ?? 0) - (after[at + 2] ?? 0))
      pixels++
    }
  }

  return pixels > 0 && diff / (pixels * 3 * 255) >= threshold
}

const fail = (
  result: StepVerifyResult,
  code: VerifyErrorCode,
  reason: NonNullable<StepCheckOutcome['reason']>,
  retryEligible = false,
): StepCheckOutcome => ({ ok: false, result, code, reason, retryEligible })

/**
 * Deterministically evaluates one step expectation against target-window evidence.
 * Strictly read-only, no model call. Unexpected modal dialogs or target window resizes stop plans.
 */
export function checkStepExpectation(
  evidence: VerificationEvidence,
  expectation: StepExpectation,
  options?: { retryOnce?: boolean },
): StepCheckOutcome {
  if (!isStepExpectation(expectation)) return fail('failed', 'verify_failed', 'invalid_expectation')
  const anomaly = detectWindowAnomaly(
    { bounds: evidence.beforeWindowBounds, modalOpen: evidence.beforeModalOpen },
    { bounds: evidence.afterWindowBounds, modalOpen: evidence.afterModalOpen },
  )

  if (anomaly) return fail('failed', 'plan_aborted', anomaly)
  // Nothing was expected, so nothing was checked: the plan goes on, but it is not a proof.
  if (expectation.kind === 'none') return { ok: true, result: 'unknown', retryEligible: false }
  if (!evidence.captureOk) return fail('unknown', 'verify_unconfirmed', 'capture_failed')
  const canRetryEmpty = options?.retryOnce === true && evidence.actionKind === 'click'

  if (expectation.kind === 'tree_text') {
    if (!evidence.treeTexts || evidence.treeTexts.length === 0) {
      return fail('unknown', 'verify_unconfirmed', 'empty_evidence', canRetryEmpty)
    }

    return treeContainsText(evidence.treeTexts, expectation.text, expectation.caseSensitive)
      ? { ok: true, result: 'verified', retryEligible: false }
      : fail('failed', 'verify_failed', 'text_not_found')
  }

  const threshold = expectation.threshold ?? VERIFY_LIMITS.regionThreshold

  if (!evidence.beforeGrid || !evidence.afterGrid) {
    return fail('unknown', 'verify_unconfirmed', 'empty_evidence', canRetryEmpty)
  }

  return regionGridChanged(
    evidence.beforeGrid,
    evidence.afterGrid,
    threshold,
    expectation.rect,
    evidence.frameBounds,
  )
    ? { ok: true, result: 'verified', retryEligible: false }
    : fail('failed', 'verify_failed', 'no_region_change')
}

function defaultSleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve()

      return
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort)
      resolve()
    }, ms)
    const onAbort = () => {
      clearTimeout(timer)
      resolve()
    }

    signal?.addEventListener('abort', onAbort, { once: true })
  })
}

/** Polls read-only observations until expectation passes, aborts on anomaly, or times out. */
export async function waitForStepExpectation(
  expectation: StepExpectation,
  observe: (signal: AbortSignal) => Promise<VerificationEvidence | null>,
  options: WaitStepOptions = {},
): Promise<{
  outcome: StepCheckOutcome
  evidence: VerificationEvidence | null
  journal: VerificationJournalEntry
}> {
  const now = options.now ?? (() => performance.now())
  const sleep = options.sleep ?? defaultSleep
  const timeoutMs = clampTimeout(
    options.timeoutMs,
    VERIFY_LIMITS.defaultTimeoutMs,
    VERIFY_LIMITS.maxTimeoutMs,
  )
  const pollMs = clampTimeout(options.pollIntervalMs, 100, 1000)
  const start = now()
  const deadline = start + timeoutMs
  const signal = options.signal ?? new AbortController().signal
  let lastEvidence: VerificationEvidence | null = null
  let lastOutcome: StepCheckOutcome = fail('unknown', 'verify_unconfirmed', 'timeout')

  if (!isStepExpectation(expectation)) {
    const invalid = fail('failed', 'verify_failed', 'invalid_expectation')
    const journal = buildVerifyJournal('none', 'failed', 0, { code: 'verify_failed' })

    options.onJournal?.(journal)

    return { outcome: invalid, evidence: null, journal }
  }

  for (let attempt = 0; attempt < 256; attempt++) {
    if (signal.aborted) {
      lastOutcome = fail('unknown', 'plan_aborted', 'aborted')
      break
    }
    const evidence = await observe(signal).catch(() => null)

    lastEvidence = evidence
    if (!evidence) {
      lastOutcome = fail('unknown', 'verify_unconfirmed', 'capture_failed')
      break
    }
    lastOutcome = checkStepExpectation(evidence, expectation, { retryOnce: options.retryOnce })
    if (lastOutcome.ok || lastOutcome.code === 'plan_aborted') break
    if (expectation.kind === 'none') break
    const remaining = deadline - now()

    if (remaining <= 0) break
    await sleep(Math.min(pollMs, remaining), signal)
  }

  const journal = buildVerifyJournal(expectation.kind, lastOutcome.result, now() - start, {
    code: lastOutcome.code,
    retryEligible: lastOutcome.retryEligible,
  })

  options.onJournal?.(journal)

  return { outcome: lastOutcome, evidence: lastEvidence, journal }
}
