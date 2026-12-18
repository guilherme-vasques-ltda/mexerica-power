// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Optional Jev adapter for goal verification. Reuses `decision-client.ts` with closed functional
// labels only (never sends raw screen or typed text, zero new endpoints, short 1.5s timeout).
import { randomUUID } from 'node:crypto'

import { VERIFY_LIMITS } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type {
  SkybergaGrant,
  VerificationVerdict,
} from '../../../../../../packages/skyberga/src/v1.5.ts'

import type { DecisionAnswer, DecisionQuery } from './decision-client.ts'
import type { GoalDecider } from './verify-goal.ts'

const CANDIDATE_VERDICT: Readonly<Record<string, VerificationVerdict>> = Object.freeze({
  c1: 'complete',
  c2: 'incomplete',
  c3: 'unknown',
})

/**
 * Adapts the existing consented `createDecisionClient` for `evaluateGoal`.
 * Sends only fixed functional tokens from `decision-redaction.ts`, never raw screen text.
 */
export function createJevGoalDecider(ports: {
  grant: () => SkybergaGrant | null
  decide: (query: DecisionQuery, signal: AbortSignal) => Promise<DecisionAnswer>
  timeoutMs?: number
}): GoalDecider {
  const timeoutMs = Math.min(3000, Math.max(100, ports.timeoutMs ?? VERIFY_LIMITS.jevTimeoutMs))

  return async (input, parentSignal) => {
    const grant = ports.grant()

    if (!grant || parentSignal.aborted) return null
    const deadline = AbortSignal.any([parentSignal, AbortSignal.timeout(timeoutMs)])
    const query: DecisionQuery = {
      grant,
      requestId: `verify-${randomUUID()}`,
      action: 'show',
      floor: 'allow',
      role: 'AXWindow',
      label: input.saveGoal ? 'save' : 'done',
      candidates: [
        {
          id: 'c1',
          role: 'AXWindow',
          label: 'done',
          description: input.hasSaveReceipt ? 'confirm' : 'refresh',
          title: input.lastStepResult === 'verified' ? 'ok' : 'no',
        },
        {
          id: 'c2',
          role: 'AXWindow',
          label: 'retry',
          description: input.hasVisibleError ? 'cancel' : 'back',
          title: 'no',
        },
        {
          id: 'c3',
          role: 'AXWindow',
          label: 'help',
          description: 'refresh',
          title: 'back',
        },
      ],
    }

    try {
      const answer = await ports.decide(query, deadline)

      if (!answer.ok || !answer.candidateId || deadline.aborted) return null

      return CANDIDATE_VERDICT[answer.candidateId] ?? null
    } catch {
      return null
    }
  }
}
