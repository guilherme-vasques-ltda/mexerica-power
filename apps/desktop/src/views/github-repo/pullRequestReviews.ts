// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import {
  isGithubCommitSha,
  isGithubRepositoryPart,
} from '../../../shared/types/github-pr-detail.ts'
import { t } from '../../i18n/index.ts'

import type { StatusSummary } from './pullRequestChecks.ts'
import type { GithubPRDetail, GithubPRReview, GithubPullRef } from '../../types'

export type ReviewerState =
  | 'approved'
  | 'changes_requested'
  | 'commented'
  | 'dismissed'
  | 'pending'
  | 'outdated'
  | 'unverified'
export type Reviewer = { login: string; avatarUrl: string; state: ReviewerState }
export type ReviewSummary = StatusSummary & {
  decision: 'approved' | 'changes_requested' | 'none'
  reviewers: Reviewer[]
}

export function reviewVersion(review: GithubPRReview, headSha: string) {
  if (!isGithubCommitSha(review.commitSha) || !isGithubCommitSha(headSha)) return 'unverified'

  return review.commitSha === headSha ? 'current' : 'outdated'
}

export function reviewComparisonUrl(review: GithubPRReview, pull: GithubPullRef) {
  if (
    !isGithubCommitSha(review.commitSha) ||
    !isGithubCommitSha(pull.headSha) ||
    review.commitSha === pull.headSha ||
    !isGithubRepositoryPart(pull.owner) ||
    !isGithubRepositoryPart(pull.repo)
  )
    return null

  return `https://github.com/${pull.owner}/${pull.repo}/compare/${review.commitSha}..${pull.headSha}`
}

function reviewerStateAfter(
  current: ReviewerState | null,
  review: GithubPRReview,
  pull: GithubPRDetail,
): ReviewerState | null {
  const state = review.state.toUpperCase()

  switch (state) {
    case 'APPROVED':
    case 'CHANGES_REQUESTED': {
      const version =
        pull.reviewsComplete === true ? reviewVersion(review, pull.headSha) : 'unverified'

      if (version !== 'current') return version

      return state === 'APPROVED' ? 'approved' : 'changes_requested'
    }
    case 'DISMISSED':
      return 'dismissed'
    // A plain comment never overturns an earlier decision.
    case 'COMMENTED':
      return current ?? 'commented'
    default:
      return null
  }
}

/** Latest decisive state per reviewer; a fresh review request resets a reviewer to pending. */
export function reviewers(pull: GithubPRDetail): Reviewer[] {
  const byLogin = new Map<string, Reviewer>()
  const submitted = pull.reviews
    .filter((review) => review.submittedAt)
    .sort((a, b) => (a.submittedAt ?? '').localeCompare(b.submittedAt ?? ''))

  for (const review of submitted) {
    if (review.author === pull.author) continue
    const state = reviewerStateAfter(byLogin.get(review.author)?.state ?? null, review, pull)

    if (state) {
      byLogin.set(review.author, { login: review.author, avatarUrl: review.authorAvatarUrl, state })
    }
  }
  for (const reviewer of pull.requestedReviewers) {
    byLogin.set(reviewer.login, { ...reviewer, state: 'pending' })
  }

  return [...byLogin.values()]
}

function undecidedReviewText(all: Reviewer[]): { headline: string; detail: string } {
  const count = (state: ReviewerState) => all.filter((reviewer) => reviewer.state === state).length
  const pending = count('pending')
  const commented = count('commented')
  const dismissed = count('dismissed')

  if (count('unverified') > 0) {
    return {
      headline: t('Review version unverified'),
      detail: t('GitHub did not identify the version reviewed.'),
    }
  }
  if (count('outdated') > 0) {
    return {
      headline: t('Review on an earlier version'),
      detail: t('Compare the changes before approving.'),
    }
  }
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
  const undecided = {
    decision: 'none',
    reviewers: all,
    tone: 'neutral',
    icon: 'pending',
  } as const

  if (pull.reviewsComplete !== true) {
    return {
      ...undecided,
      headline: t('Review version unverified'),
      detail: t('GitHub did not return a complete review history.'),
    }
  }
  const approvals = all.filter((reviewer) => reviewer.state === 'approved').length
  const changesRequested = all.filter((reviewer) => reviewer.state === 'changes_requested').length

  if (changesRequested > 0) {
    return {
      decision: 'changes_requested',
      reviewers: all,
      tone: 'error',
      icon: 'x',
      headline: t('Changes requested'),
      detail:
        changesRequested === 1
          ? t('{count} reviewer requested changes.', { count: changesRequested })
          : t('{count} reviewers requested changes.', { count: changesRequested }),
    }
  }
  if (approvals > 0 && !all.some((reviewer) => reviewer.state === 'unverified')) {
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
    ...undecided,
    ...undecidedReviewText(all),
  }
}
