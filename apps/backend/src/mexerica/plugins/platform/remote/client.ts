import { reviewRemotePackage, scopeExpansion } from './manifest'

import type { ReviewedRemote } from './manifest'
import type { Availability, RemoteMediator } from './transport'

/** What the team approved, by plugin id. Kept by whoever persists approvals; this module only reads it. */
export type ApprovedRemotes = { get(teamId: string, pluginId: string): ReviewedRemote | undefined }

export type ImportDeps = {
  enabled: () => boolean
  mediator: RemoteMediator
  approved: ApprovedRemotes
}

export type ImportResult =
  | { state: 'disabled' }
  | { state: 'rejected'; issues: string[] }
  | {
      state: 'unavailable'
      reason: Extract<Availability, { available: false }>['reason']
      review: ReviewedRemote
    }
  | { state: 'awaiting_approval'; review: ReviewedRemote; expansion: string[] }
  | { state: 'reapproval_required'; review: ReviewedRemote; expansion: string[] }
  | { state: 'unchanged'; review: ReviewedRemote }

/**
 * Import, check, wait for the team's approval. It runs nothing and calls nothing: an update that asks
 * for more than was approved is held for a new approval and the approved version keeps applying.
 */
export function importRemotePackage(
  deps: ImportDeps,
  teamId: string,
  input: unknown,
): ImportResult {
  if (!deps.enabled()) return { state: 'disabled' }
  const checked = reviewRemotePackage(input)

  if (!checked.ok) return { state: 'rejected', issues: checked.issues }
  const { review } = checked
  const availability = deps.mediator.availability()

  if (!availability.available) return { state: 'unavailable', reason: availability.reason, review }
  const approved = deps.approved.get(teamId, review.manifest.id)

  if (!approved) return { state: 'awaiting_approval', review, expansion: [] }
  if (approved.fingerprint === review.fingerprint) return { state: 'unchanged', review }
  const expansion = scopeExpansion(approved, review)

  return { state: 'reapproval_required', review, expansion }
}
