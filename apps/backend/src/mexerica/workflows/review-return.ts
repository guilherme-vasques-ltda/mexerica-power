import type { StageDef } from './policy'

/** The guided return runs only the simple review again. No change, notification or repair is replayed. */
export function reviewReturnTarget(stages: readonly StageDef[], index: number) {
  const [review, approval, publish] = stages

  if (
    stages.length === 3 &&
    index === 1 &&
    review?.kind === 'agent_step' &&
    review.key === 'review' &&
    approval?.kind === 'human_approval' &&
    approval.key === 'approve' &&
    approval.onReturn === review.key &&
    approval.onReject === undefined &&
    publish?.kind === 'notify' &&
    publish.key === 'publish'
  )
    return review

  return undefined
}
