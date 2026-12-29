import type { GithubPRComment, GithubPRCommit, GithubPRDetail, GithubPRReview } from '../../types'

export type TimelineItem =
  | { kind: 'comment'; at: string; comment: GithubPRComment }
  | { kind: 'review'; at: string; review: GithubPRReview }
  | { kind: 'commits'; at: string; commits: GithubPRCommit[] }

/**
 * Comments, submitted reviews and commits interleaved in time order, as on
 * GitHub. Commits with nothing between them share one entry.
 */
export function timelineItems(pull: GithubPRDetail): TimelineItem[] {
  const items: TimelineItem[] = pull.conversation.map((comment) => ({
    kind: 'comment',
    at: comment.createdAt,
    comment,
  }))

  for (const commit of pull.commitHistory ?? []) {
    items.push({ kind: 'commits', at: commit.committedAt, commits: [commit] })
  }

  for (const review of pull.reviews) {
    const state = review.state.toUpperCase()

    if (!review.submittedAt || state === 'PENDING') continue
    // GitHub wraps inline review comments in a bodiless COMMENTED review;
    // those comments already appear on their own.
    if (state === 'COMMENTED' && !review.body?.trim()) continue
    items.push({ kind: 'review', at: review.submittedAt, review })
  }

  const timeline: TimelineItem[] = []

  for (const item of items.toSorted((a, b) => a.at.localeCompare(b.at))) {
    const last = timeline.at(-1)

    if (item.kind === 'commits' && last?.kind === 'commits') last.commits.push(...item.commits)
    else timeline.push(item)
  }

  return timeline
}
