import { findPendingPreviewWait } from '@/lib/claude-code-preview/decision-waiter'
import { AppError } from '@/lib/errors'

import { explainAction } from './explain'
import { actionOf } from './prompt'
import {
  APPROVAL_EXPLANATIONS_MAX,
  claimApprovalExplanation,
  releaseApprovalExplanation,
} from './store'

import type { ToollessDeps } from '../toolless-answer'

/** Below the two minutes a card waits, and the 100 s a proxy waits for an answer. */
export const APPROVAL_EXPLAIN_BUDGET_MS = 60_000

const expired = () =>
  new AppError(409, 'request_expired', 'This request has expired or was already decided')

/**
 * The action of a waiting approval card in plain words, for the person it waits for. It reads the
 * wait and never writes to it: whatever happens here, the card still waits for the same answer.
 * The text is returned and forgotten, as the stored card never holds the command or its inputs.
 */
export async function explainApproval(
  request: { userId: string; teamId: string; sessionId: string; waitId: string; locale?: string },
  overrides: Partial<ToollessDeps> = {},
): Promise<{ text: string; more: boolean }> {
  const { userId, teamId, sessionId, waitId, locale = 'en' } = request
  const address = { userId, sessionId, waitId }
  const wait = await findPendingPreviewWait(address)

  if (!wait?.approvalCard) throw expired()
  const left = (wait.deadlineAt ?? Infinity) - Date.now()

  if (left <= 0) throw expired()
  const attempt = await claimApprovalExplanation(address)

  if (attempt === null)
    throw new AppError(
      409,
      'approval_explain_unavailable',
      'This request is being explained or was explained enough',
    )
  try {
    const text = await explainAction(
      { teamId, userId },
      {
        action: actionOf(wait),
        locale,
        attempt,
        budgetMs: Math.min(APPROVAL_EXPLAIN_BUDGET_MS, left),
      },
      overrides,
    )

    // Decided meanwhile: there is no card left to explain.
    if (!(await findPendingPreviewWait(address))) throw expired()

    return { text, more: attempt < APPROVAL_EXPLANATIONS_MAX }
  } finally {
    await releaseApprovalExplanation(address)
  }
}
