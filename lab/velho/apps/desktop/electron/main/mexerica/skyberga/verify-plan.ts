// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Checked step-plan runner (Phase 4). Stops immediately on the first failed, aborted or
// unconfirmed step without dispatching subsequent steps; supports opt-in single click retry.
import type {
  StepExpectation,
  VerificationJournalEntry,
  VerifyErrorCode,
} from '../../../../../../packages/skyberga/src/v1.5.ts'

import { waitForStepExpectation } from './verify.ts'
import type { VerificationActionKind, VerificationEvidence } from './verify-rules.ts'

export type VerifiedPlanStep = {
  id: string
  actionKind: VerificationActionKind
  expect?: StepExpectation
  execute: (signal: AbortSignal) => Promise<{ ok: boolean; code?: VerifyErrorCode }>
}

export type VerifiedPlanResult = {
  ok: boolean
  completedSteps: number
  failedStepId?: string
  code?: VerifyErrorCode
  retriedSteps: number
  journal: VerificationJournalEntry[]
}

/** Executes steps sequentially, stopping immediately on the first failed/aborted/unconfirmed step. */
export async function runVerifiedPlan(
  steps: readonly VerifiedPlanStep[],
  ports: {
    verifyEnabled: boolean
    retryOnce?: boolean
    canContinue: () => boolean
    observe: (step: VerifiedPlanStep, signal: AbortSignal) => Promise<VerificationEvidence | null>
    signal?: AbortSignal
    timeoutMs?: number
    pollIntervalMs?: number
    now?: () => number
    sleep?: (ms: number, signal?: AbortSignal) => Promise<void>
  },
): Promise<VerifiedPlanResult> {
  const signal = ports.signal ?? new AbortController().signal
  const journal: VerificationJournalEntry[] = []
  let completedSteps = 0
  let retriedSteps = 0

  for (const step of steps) {
    if (signal.aborted || !ports.canContinue()) {
      return {
        ok: false,
        completedSteps,
        failedStepId: step.id,
        code: 'plan_aborted',
        retriedSteps,
        journal,
      }
    }
    const expectation: StepExpectation = step.expect ?? { kind: 'none' }
    let attempt = 0

    for (;;) {
      const execResult = await step.execute(signal)

      if (!execResult.ok) {
        return {
          ok: false,
          completedSteps,
          failedStepId: step.id,
          code: execResult.code ?? 'plan_step_failed',
          retriedSteps,
          journal,
        }
      }
      if (!ports.verifyEnabled) {
        completedSteps++
        break
      }
      const { outcome, journal: entry } = await waitForStepExpectation(
        expectation,
        (sig) => ports.observe(step, sig),
        {
          timeoutMs: ports.timeoutMs,
          pollIntervalMs: ports.pollIntervalMs,
          retryOnce: ports.retryOnce === true && attempt === 0,
          signal,
          now: ports.now,
          sleep: ports.sleep,
        },
      )

      journal.push(entry)
      if (outcome.ok) {
        completedSteps++
        break
      }
      if (
        attempt === 0 &&
        ports.retryOnce === true &&
        outcome.retryEligible &&
        step.actionKind === 'click' &&
        !signal.aborted &&
        ports.canContinue()
      ) {
        attempt++
        retriedSteps++
        continue
      }

      return {
        ok: false,
        completedSteps,
        failedStepId: step.id,
        code: outcome.code === 'plan_aborted' ? 'plan_aborted' : 'plan_step_failed',
        retriedSteps,
        journal,
      }
    }
  }

  return { ok: true, completedSteps, retriedSteps, journal }
}
