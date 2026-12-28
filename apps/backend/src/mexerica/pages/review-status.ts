import { reviewSummary } from '@/mexerica/publication-review/state'

import { callPages } from './gateway'

import type { PageDecision, PublishedPage } from './gateway'
import type { PageReview } from './review'
import type { Prototype } from '../prototypes/store'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'

export async function pageDecisions(
  settings: NonNullable<MexericaPagesSettings>,
  references: string[],
) {
  const decisions = new Map<string, PageDecision>()

  for (let at = 0; at < references.length; at += 50) {
    const batch = await callPages(settings, 'reviewStatus', '', {
      refs: references.slice(at, at + 50),
    })

    for (const decision of batch) decisions.set(decision.id, decision)
  }

  return decisions
}

export async function withoutDecidedShare(
  settings: NonNullable<MexericaPagesSettings>,
  line: Prototype,
) {
  const review = line.publicationReview

  if (review?.status !== 'pending' || review.candidate.action !== 'share') return line
  const { size } = await pageDecisions(settings, [review.id.toHexString()])

  return size ? { ...line, publicationReview: undefined } : line
}

export function pageReviewSummary(
  review: PageReview | undefined,
  decisions: Map<string, PageDecision>,
) {
  if (review?.status !== 'pending') return reviewSummary(review)
  const remote = decisions.get(review.id.toHexString())

  if (remote?.reason === 'withdrawn') return {}

  return remote
    ? { review: { status: remote.state, ...(remote.reason ? { reason: remote.reason } : {}) } }
    : reviewSummary(review)
}

export function pageWithDecision(
  page: PublishedPage,
  review: PageReview | undefined,
  decisions: Map<string, PageDecision>,
) {
  const decision = review?.status === 'pending' ? decisions.get(review.id.toHexString()) : undefined

  if (decision?.pageId !== page.id || decision.version < page.version) return page
  const { title, visibility, version } = decision

  return { ...page, title, visibility, version }
}
