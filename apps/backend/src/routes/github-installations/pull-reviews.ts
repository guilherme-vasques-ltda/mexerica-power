// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import type { githubJsonFor } from './shared'

type RawReview = {
  id: number
  user: { login: string; avatar_url: string } | null
  state: string
  body: string | null
  submitted_at: string | null
  html_url: string
  commit_id?: string | null
}

const PAGE_SIZE = 100
const MAX_PAGES = 5

export async function readPullReviews(
  githubJson: ReturnType<typeof githubJsonFor>,
  pullNumber: number,
) {
  const reviews = new Map<number, RawReview>()

  for (let page = 1; page <= MAX_PAGES; page += 1) {
    const items = await githubJson<RawReview[]>(
      `/pulls/${String(pullNumber)}/reviews?per_page=${String(PAGE_SIZE)}&page=${String(page)}`,
    ).catch(() => null)

    if (!Array.isArray(items) || items.some((review) => reviews.has(review.id))) break
    for (const review of items) reviews.set(review.id, review)
    if (items.length < PAGE_SIZE) return { reviews: [...reviews.values()], complete: true }
  }

  return { reviews: [...reviews.values()], complete: false }
}
