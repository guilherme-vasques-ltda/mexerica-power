// Review, merge and timeline derivations behind the PR page's GitHub-style
// merge box and sidebar. React-free so `node --test` can lock the rules.
import { t } from '../../i18n/index.ts'

import { blockedDetail, summarizeChecks } from './pullRequestChecks.ts'
import { timelineItems } from './pullRequestTimeline.ts'

import type { StatusSummary } from './pullRequestChecks.ts'
import type { TimelineItem } from './pullRequestTimeline.ts'
import type { GithubPRDetail } from '../../types'

export { timelineItems } from './pullRequestTimeline.ts'
export type { TimelineItem } from './pullRequestTimeline.ts'

export type ReviewerState = 'approved' | 'changes_requested' | 'commented' | 'dismissed' | 'pending'
export type Reviewer = { login: string; avatarUrl: string; state: ReviewerState }
export type ReviewSummary = StatusSummary & {
  decision: 'approved' | 'changes_requested' | 'none'
  reviewers: Reviewer[]
}

function reviewerStateAfter(
  current: ReviewerState | null,
  reviewState: string,
): ReviewerState | null {
  switch (reviewState.toUpperCase()) {
    case 'APPROVED':
      return 'approved'
    case 'CHANGES_REQUESTED':
      return 'changes_requested'
    case 'DISMISSED':
      return 'dismissed'
    // A plain comment never overturns an earlier decision.
    case 'COMMENTED':
      return current ?? 'commented'
    default:
      return null
  }
}

/** Latest decisive state per reviewer. A new request leaves unresolved objections in place. */
export function reviewers(pull: GithubPRDetail): Reviewer[] {
  const byLogin = new Map<string, Reviewer>()
  const submitted = pull.reviews
    .filter((review) => review.submittedAt)
    .sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''))

  for (const review of submitted) {
    if (review.author === pull.author) continue
    const state = reviewerStateAfter(byLogin.get(review.author)?.state ?? null, review.state)

    if (state) {
      byLogin.set(review.author, { login: review.author, avatarUrl: review.authorAvatarUrl, state })
    }
  }
  for (const reviewer of pull.requestedReviewers) {
    if (byLogin.get(reviewer.login)?.state === 'changes_requested') continue
    byLogin.set(reviewer.login, { ...reviewer, state: 'pending' })
  }

  return [...byLogin.values()]
}

function undecidedReviewText(all: Reviewer[]): { headline: string; detail: string } {
  const count = (state: ReviewerState) => all.filter((reviewer) => reviewer.state === state).length
  const pending = count('pending')
  const commented = count('commented')
  const dismissed = count('dismissed')

  if (pending > 0) {
    return {
      headline: t('Awaiting review'),
      detail:
        pending === 1
          ? t('{count} reviewer still needs to review.', { count: pending })
          : t('{count} reviewers still need to review.', { count: pending }),
    }
  }
  const parts = [
    commented > 0
      ? commented === 1
        ? t('{count} reviewer commented without approving', { count: commented })
        : t('{count} reviewers commented without approving', { count: commented })
      : null,
    dismissed > 0
      ? dismissed === 1
        ? t('{count} review was dismissed', { count: dismissed })
        : t('{count} reviews were dismissed', { count: dismissed })
      : null,
  ].filter((part) => part !== null)

  if (parts.length > 0) {
    return {
      headline: t('No approving reviews yet'),
      detail: t('{list}.', { list: parts.join('; ') }),
    }
  }

  return { headline: t('No reviews yet'), detail: t('No one has reviewed this pull request.') }
}

export function summarizeReviews(pull: GithubPRDetail): ReviewSummary {
  const all = reviewers(pull)
  const approvals = all.filter((reviewer) => reviewer.state === 'approved').length
  const changesRequested = all.filter((reviewer) => reviewer.state === 'changes_requested').length

  if (changesRequested > 0 || pull.blockers?.includes('changes_requested')) {
    return {
      decision: 'changes_requested',
      reviewers: all,
      tone: 'error',
      icon: 'x',
      headline: t('Changes requested'),
      detail:
        changesRequested === 0 || pull.reviewsComplete === false
          ? t('A reviewer requested changes.')
          : changesRequested === 1
            ? t('{count} reviewer requested changes.', { count: changesRequested })
            : t('{count} reviewers requested changes.', { count: changesRequested }),
    }
  }
  if (pull.reviewsComplete === false)
    return {
      decision: 'none',
      reviewers: all,
      tone: 'warning',
      icon: 'alert',
      headline: t('Some reviews could not be loaded'),
      detail: '',
    }
  if (approvals > 0) {
    return {
      decision: 'approved',
      reviewers: all,
      tone: 'success',
      icon: 'check',
      headline: t('Changes approved'),
      detail:
        approvals === 1
          ? t('{count} approving review.', { count: approvals })
          : t('{count} approving reviews.', { count: approvals }),
    }
  }

  return {
    decision: 'none',
    reviewers: all,
    tone: 'neutral',
    icon: 'pending',
    ...undecidedReviewText(all),
  }
}

function mergeSummaryBeforeRules(pull: GithubPRDetail): StatusSummary | null {
  if (pull.merged) {
    return {
      tone: 'merged',
      icon: 'merged',
      headline: t('Pull request successfully merged and closed'),
      detail: t('{head} was merged into {base}.', { head: pull.headRef, base: pull.baseRef }),
    }
  }
  if (pull.state === 'closed') {
    return {
      tone: 'neutral',
      icon: 'closed',
      headline: t('Closed with unmerged commits'),
      detail: t('The changes on {head} were not merged into {base}.', {
        head: pull.headRef,
        base: pull.baseRef,
      }),
    }
  }
  if (
    pull.blockers?.includes('conflict') ||
    (pull.blockers === undefined && (pull.mergeable === false || pull.mergeableState === 'dirty'))
  ) {
    return {
      tone: 'error',
      icon: 'alert',
      headline: t('This branch has conflicts that must be resolved'),
      detail: t('Resolve the conflicts with {base} on GitHub or from the command line.', {
        base: pull.baseRef,
      }),
    }
  }
  if (pull.draft) {
    return {
      tone: 'neutral',
      icon: 'draft',
      headline: t('This pull request is still a work in progress'),
      detail: t('Draft pull requests cannot be merged until they are marked ready for review.'),
    }
  }

  return null
}

export function summarizeMerge(
  pull: GithubPRDetail,
  checks: StatusSummary | null,
  review: ReviewSummary,
): StatusSummary {
  const beforeRules = mergeSummaryBeforeRules(pull)

  if (beforeRules) return beforeRules

  switch (pull.mergeableState) {
    case 'blocked':
      return {
        tone: 'error',
        icon: 'alert',
        headline: t('Merging is blocked'),
        detail: blockedDetail(checks, review),
      }
    case 'behind':
      return {
        tone: 'warning',
        icon: 'pending',
        headline: t('This branch is out-of-date with the base branch'),
        detail: t('Merge the latest changes from {base} into this branch.', {
          base: pull.baseRef,
        }),
      }
    case 'unstable':
      return {
        tone: 'warning',
        icon: 'pending',
        headline: t('This branch has no conflicts with the base branch'),
        detail: t('Some checks were not successful, but merging is not blocked.'),
      }
    case 'clean':
    case 'has_hooks':
      return {
        tone: 'success',
        icon: 'check',
        headline: t('This branch has no conflicts with the base branch'),
        detail: t('Merging can be performed automatically.'),
      }
    default:
      return {
        tone: 'neutral',
        icon: 'pending',
        headline: t('Checking for ability to merge automatically…'),
        detail: t('GitHub is still working it out. Refresh in a moment.'),
      }
  }
}

export type PullRequestStatus = {
  checks: StatusSummary | null
  checksIncomplete: boolean
  review: ReviewSummary
  merge: StatusSummary
  timeline: TimelineItem[]
}

/** Everything the PR page derives from one payload, computed once per payload. */
export function pullRequestStatus(pull: GithubPRDetail): PullRequestStatus {
  const results = [...pull.checks, ...(pull.commitStatuses ?? [])]
  let coverage = pull.checkCoverage

  // Older servers can report coverage before dropping runs with the same name.
  if (
    (coverage?.state === 'complete' &&
      (coverage.loaded !== results.length || coverage.total !== results.length)) ||
    (!coverage && results.length > 0)
  )
    coverage = { state: 'partial', loaded: results.length, total: coverage?.total ?? null }
  const checks = summarizeChecks(
    results,
    coverage,
    pull.statusFailed || pull.blockers?.includes('checks_failed'),
  )
  const review = summarizeReviews(pull)

  return {
    checks,
    checksIncomplete: Boolean(coverage && coverage.state !== 'complete'),
    review,
    merge: summarizeMerge(pull, checks, review),
    timeline: timelineItems(pull),
  }
}
