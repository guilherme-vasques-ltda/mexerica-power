// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { Diagram } from '../architecture/schema.ts'
import type { Design, LinkedStep, ReviewAction, ReviewRequest, ScreenReview } from './schema.ts'

export function reviewRequest(
  design: Design,
  pageId: string,
  frameId: string,
  action: ReviewAction,
): ReviewRequest {
  return { pageId, frameId, action, updatedAt: design.updatedAt, reviewId: design.reviewId ?? null }
}

export function sameStep(map: Diagram | undefined, step: LinkedStep): boolean {
  const view = map?.views.find((v) => v.id === step.viewId)
  const node = map?.nodes.find((n) => n.id === step.nodeId)

  if (map?.id !== step.mapId || !view || !node || node.size || view.nodeStyles?.[node.id]?.hidden)
    return false
  const names = new Map(map.nodes.map((n) => [n.id, n.label]))
  const paths = view.edges
    .filter((e) => e.source === node.id && !view.nodeStyles?.[e.target]?.hidden)
    .map((e) => [e.label ?? '', e.target, names.get(e.target) ?? ''])

  return (
    node.label === step.label &&
    (node.owner ?? '') === step.owner &&
    JSON.stringify(paths) === JSON.stringify(step.paths)
  )
}

export function isApproved(review: ScreenReview | undefined, version: string, diagram?: Diagram) {
  return (
    review?.validFor === version &&
    !!review.approved &&
    review.approved.bindingId === (review.bindingId ?? null) &&
    (!review.step || sameStep(diagram, review.step))
  )
}

export function approvalById(design: Design, id: string) {
  for (const review of design.reviews ?? []) {
    if (review.approved?.id === id) return review.approved
    const saved = review.history?.find((item) => item.id === id)

    if (saved) return saved
  }
}
