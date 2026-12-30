import type { StoredStep } from './dispatch-store'

export function reviewerView(step: StoredStep) {
  return step.requiredReviewer
    ? {
        reviewer: {
          requestedModel: step.requiredReviewer.modelId,
          confirmedModel: step.confirmedReviewer ?? null,
        },
      }
    : {}
}
