import { AppError } from '@/lib/errors'

import type { MexericaPagesSettings } from '@/config/mexerica-pages'

const TIMEOUT_MS = 30_000

/** What the gateway may answer, in the words and status this server gives the app. */
const REFUSALS: Record<string, [400 | 403 | 404 | 409 | 413 | 429, string]> = {
  invalid: [400, 'Invalid request'],
  size: [413, 'This page is too large to publish'],
  suspended: [403, 'Publishing is suspended for this account'],
  monthly_limit: [409, 'You have used all the pages of this month'],
  storage_limit: [409, 'Your published pages have used all their space'],
  idempotency_conflict: [409, 'This request was already used for another change'],
  conflict: [409, 'This page changed or its address is taken. Reload and try again.'],
  slow_down: [429, 'Too many changes at once. Try again in a minute.'],
  unavailable: [404, 'Page not found'],
}

export type PublishedPage = {
  id: string
  slug: string
  title: string
  source: string
  bytes: number
  visibility: 'private' | 'link'
  version: number
  /** Unix seconds. */
  updated: number
  expiresAt?: number
}

export type ModeratedPage = {
  id: string
  owner: string
  version: number
  visibility: 'private' | 'link'
  suspended: number
  updated?: number
  suspendedByPages?: number
  suspendedByReports?: number
}

export type PageSuspensionSource = 'pages' | 'reports'

export type PublishedPages = {
  stats: {
    used: number
    limit: number
    bytes: number
    cloud: number
    suspended: number
    purges?: true
  }
  pages: PublishedPage[]
}

export type PageInput = {
  title: string
  html: string
  /** The same for every try of one publication, so a lost answer never publishes twice. */
  requestId: string
  /** The page this comes from; an account has one live publication of each. */
  source: string
} & (
  | { slug: string; cloudUntil?: number }
  | { pageId: string; baseVersion: number; reviewBase?: PageReviewBase }
)

export type PageState = Pick<PublishedPage, 'title' | 'visibility'>
export type PageReviewBase = PageState & { reference: string }
export type PageDecision = { id: string; pageId: string; version: number } & PageState &
  (
    | { state: 'approved'; reason: null }
    | {
        state: 'rejected'
        reason: 'unsafe_preview' | 'offensive_content' | 'private_information' | 'withdrawn'
      }
  )

type Actions = {
  find: [{ slug: string }, ModeratedPage]
  suspend: [{ suspended: boolean }, { owner: string; suspended: boolean }]
  setSuspension: [{ source: PageSuspensionSource; suspended: boolean }, { owner: string }]
  report: [object, { month: string; totals: Record<string, number> }]
  publish: [{ input: PageInput }, { pageId: string; version: number }]
  list: [{ offset: number }, PublishedPages]
  open: [{ id: string }, string]
  inspect: [{ id: string; version: number }, PageState & { html: string }]
  preview: [{ html: string; panelOrigin: string }, { url: string }]
  reviewStatus: [{ refs: string[] }, PageDecision[]]
  rejectReview: [
    { id: string; reference: string; reason: NonNullable<PageDecision['reason']> },
    { reason: NonNullable<PageDecision['reason']> },
  ]
  review: [
    { id: string; version: number; before: PageState; title: string; requestId: string },
    { id: string },
  ]
  change: [
    { id: string; version: number; action: string; value?: string; cloudUntil?: number },
    { id: string; expiresAt?: number },
  ]
}

/** One call to the gateway as `owner`, which the caller must take from the person's sign-in. */
export async function callPages<A extends keyof Actions>(
  settings: NonNullable<MexericaPagesSettings>,
  action: A,
  owner: string,
  input: Actions[A][0],
): Promise<Actions[A][1]> {
  let status: number
  let body: { result?: Actions[A][1]; error?: string } | null

  try {
    const response = await fetch(`${settings.url}/v1/${action}`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${settings.key}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...input, owner }),
      redirect: 'error',
      signal: AbortSignal.timeout(TIMEOUT_MS),
    })

    status = response.status
    body = (await response.json()) as typeof body
  } catch {
    throw new AppError(503, 'pages_unreachable', 'Published pages are not available right now')
  }
  if (status === 200 && body?.result !== undefined) return body.result
  if (action === 'setSuspension' && status === 404 && body?.error === 'not_found')
    throw new AppError(404, 'pages_not_found', 'Scoped suspensions are not available')
  const refusal = status === 503 ? undefined : REFUSALS[body?.error ?? '']

  if (refusal) throw new AppError(refusal[0], `pages_${String(body?.error)}`, refusal[1])
  throw new AppError(503, 'pages_unreachable', 'Published pages are not available right now')
}

/** Where a page answers on the web. */
export const pageUrl = (slug: string) => `https://${slug}.mexerica.page/`

const PER_ANSWER = 50

async function* batches(settings: NonNullable<MexericaPagesSettings>, owner: string) {
  for (let offset = 0; ; offset += PER_ANSWER) {
    const batch = await callPages(settings, 'list', owner, { offset })

    yield batch
    if (batch.pages.length < PER_ANSWER) return
  }
}

/** The account's usage and its live publication of `source`, if there is one. */
export async function findPage(
  settings: NonNullable<MexericaPagesSettings>,
  owner: string,
  source: string,
) {
  let used = 0
  let limit = 0

  for await (const { stats, pages } of batches(settings, owner)) {
    ;({ used, limit } = stats)
    const page = pages.find((item) => item.source === source)

    if (page) return { used, limit, page }
  }

  return { used, limit, page: undefined }
}

/** Everything the account has online, newest change first. */
export async function allPages(settings: NonNullable<MexericaPagesSettings>, owner: string) {
  let used = 0
  let limit = 0
  let purges = false
  // A page changed between two answers may come in both.
  const found = new Map<string, PublishedPage>()

  for await (const { stats, pages } of batches(settings, owner)) {
    ;({ used, limit } = stats)
    purges ||= stats.purges === true
    for (const page of pages) found.set(page.id, page)
  }

  return { used, limit, purges, pages: [...found.values()] }
}
