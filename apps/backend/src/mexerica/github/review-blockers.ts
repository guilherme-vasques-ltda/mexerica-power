export type PullHealth = 'checks_failed' | 'changes_requested' | 'conflict'

export type PullReview = {
  sha: string
  observedAt: string
  blockers: PullHealth[]
  checksSettled?: boolean
}

export type ReviewObservation = PullReview & { unchecked: PullHealth[] }

const ORDER: PullHealth[] = ['checks_failed', 'changes_requested', 'conflict']

/** A failed read never clears a known blocker for the same version. */
export function resolveReview(next: ReviewObservation, previous?: PullReview | null): PullReview {
  if (previous && previous.observedAt > next.observedAt) return previous
  const known = previous?.sha === next.sha ? previous.blockers : []

  return {
    sha: next.sha,
    observedAt: next.observedAt,
    ...(next.checksSettled !== undefined ? { checksSettled: next.checksSettled } : {}),
    blockers: ORDER.filter(
      (reason) =>
        next.blockers.includes(reason) ||
        (next.unchecked.includes(reason) && known.includes(reason)),
    ),
  }
}
