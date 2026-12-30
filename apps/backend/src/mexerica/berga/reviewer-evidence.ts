import { quotaModelTokens } from '@/lib/agent/turn-usage-record'
import { logError } from '@/lib/observability'

import { bergaRequests } from './dispatch-store'

import type { BergaRequestDoc, BergaScope } from './dispatch-store'
import type { ReviewerPick } from './reviewer-pick'

export function runtimeReviewer(result: Record<string, unknown>, pick: ReviewerPick) {
  if (result.stopReason !== 'end_turn') return
  const quota = result.quota as { model_usage?: unknown } | undefined

  if (!Array.isArray(quota?.model_usage) || quota.model_usage.length !== 1) return
  const [model] = quotaModelTokens(quota)

  if (model?.modelId === pick.modelId && Object.values(model.tokens).some((count) => count > 0))
    return pick.modelId
}

/** Written from the exact result of the prompt held to this choice by the runtime. */
export async function confirmReviewerExecution(
  work: { scope: BergaScope; requestId: string; key: string },
  pick: ReviewerPick,
  result: Record<string, unknown>,
) {
  const model = runtimeReviewer(result, pick)

  if (!model) return
  await bergaRequests()
    .updateOne(
      {
        _id: work.requestId,
        ...work.scope,
        status: { $ne: 'stopped' },
        steps: { $elemMatch: { key: work.key, requiredReviewer: pick } },
      },
      { $set: { 'steps.$.confirmedReviewer': model } },
    )
    .catch((error: unknown) => logError('berga.reviewer_evidence_failed', error))
}

/** A report can arrive while the runtime is still finishing the turn. Recovery also delivers it. */
export async function waitingForReviewerEvidence(doc: BergaRequestDoc) {
  const step = doc.steps.find(
    (candidate) =>
      candidate.requiredReviewer &&
      !candidate.confirmedReviewer &&
      candidate.reportedAt &&
      Date.now() - candidate.reportedAt.getTime() < 15_000,
  )

  if (!step || doc.status === 'stopped') return false
  const { activeRunForSession } = await import('@/lib/agent/run-admission')

  return Boolean(await activeRunForSession(doc.userId, step.sessionId))
}
