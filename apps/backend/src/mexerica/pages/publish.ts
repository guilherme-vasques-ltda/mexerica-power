import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'
import { publicationReviewEnabled } from '@/mexerica/publication-review/names'
import { reviewSummary } from '@/mexerica/publication-review/state'

import { prototypes } from '../prototypes/store'
import { writePrototype } from '../prototypes/write'
import { requirePublicationReviewReady } from '../moderation/readiness'

import { pageCloudUntil } from './cloud-expiry'
import { allPages, callPages, findPage, pageUrl } from './gateway'
import { clearPageReview, replayUpdate, requestShare, requestUpdate } from './review'
import { pageDecisions, pageReviewSummary, pageWithDecision } from './review-status'

import type { StorageSpace } from '../bot-storage/types'
import type { Prototype } from '../prototypes/store'
import type { PageReviewBase, PublishedPage } from './gateway'
import type { Publication } from './review'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'

type Settings = NonNullable<MexericaPagesSettings>

const SAO_PAULO_MS = 3 * 60 * 60 * 1000

export async function prototypeOf(space: StorageSpace, artifactId: string): Promise<Prototype> {
  const line = await prototypes().findOne({ teamId: space.teamId, botId: space.ref, artifactId })

  if (!line) throw new AppError(404, 'not_found', 'Page not found')

  return line
}

/** An address a person can read, that nobody guesses and that a repeated request finds again. */
export function slugFor(title: string, requestId: string): string {
  const words = title
    .normalize('NFKD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .split(/[^a-z0-9]+/u)
    .filter(Boolean)
    .join('-')
    .slice(0, 40)
  const suffix = createHash('sha256').update(requestId).digest('hex').slice(0, 10)

  return [words, suffix].filter(Boolean).join('-').replace(/-{2,}/gu, '-')
}

/** The Drive version a live page shows, when this server published it. */
function shownVersion(line: Prototype | undefined, page: PublishedPage) {
  const online = line?.online

  return online?.pageId === page.id && online.pageVersion === page.version ? online.version : null
}

const answered = (
  published: PublishedPage,
  line: Prototype | undefined,
  decisions: Awaited<ReturnType<typeof pageDecisions>>,
) => {
  const review =
    line?.publicationReview?.pageId === published.id ? line.publicationReview : undefined
  const page = pageWithDecision(published, review, decisions)
  const decision = review?.status === 'pending' ? decisions.get(review.id.toHexString()) : undefined
  const candidate =
    review?.status === 'pending' && review.candidate.action === 'update'
      ? review.candidate
      : undefined
  const approved =
    decision?.state === 'approved' && candidate && page.version === candidate.version + 1

  return {
    id: page.id,
    slug: page.slug,
    url: pageUrl(page.slug),
    title: page.title,
    visibility: page.visibility,
    version: page.version,
    shows: approved ? candidate.input.version : shownVersion(line, page),
    ...(page.expiresAt ? { expiresAt: page.expiresAt } : {}),
    ...(publicationReviewEnabled()
      ? {
          reviewsPublicChanges: true,
          ...pageReviewSummary(review, decisions),
        }
      : {}),
  }
}

/** What the card says: the live page, which version of the Drive it shows and the month's usage. */
export async function publicationOf(settings: Settings, owner: string, line: Prototype) {
  const { page, ...usage } = await findPage(settings, owner, line._id)
  const review = line.publicationReview
  const ids =
    publicationReviewEnabled() && review?.status === 'pending' ? [review.id.toHexString()] : []

  return { ...usage, page: page ? answered(page, line, await pageDecisions(settings, ids)) : null }
}

/** When the month's pages start over: midnight in São Paulo, like the pages service counts. */
export function renewsAt(now = new Date()): Date {
  const local = new Date(now.getTime() - SAO_PAULO_MS)

  return new Date(Date.UTC(local.getUTCFullYear(), local.getUTCMonth() + 1, 1) + SAO_PAULO_MS)
}

/** Everything the person has online, each with the Bot's page it came from while that exists. */
export async function publicationsOf(settings: Settings, owner: string) {
  const { pages, purges, ...usage } = await allPages(settings, owner)
  const pending = await prototypes()
    .find({ userId: owner, deletingPage: { $exists: true } })
    .toArray()
  const known = new Set(pages.map(({ id }) => id))

  for (const { deletingPage } of pending)
    if (deletingPage && !known.has(deletingPage.id)) pages.push(deletingPage)
  const lines = await prototypes()
    .find(
      { _id: { $in: pages.map((page) => page.source) }, userId: owner },
      { projection: { 'publicationReview.candidate.input.html': 0 } },
    )
    .toArray()
  const byId = new Map(lines.map((line) => [line._id, line]))
  const decisions = await pageDecisions(
    settings,
    publicationReviewEnabled()
      ? lines.flatMap(({ publicationReview: review }) =>
          review?.status === 'pending' ? [review.id.toHexString()] : [],
        )
      : [],
  )

  return {
    ...usage,
    renewsAt: renewsAt().toISOString(),
    ...(purges ? { erasesDrive: true } : {}),
    /** An app offers another Bot only where the server can hand a page over. */
    handsOver: true,
    pages: pages.map((page) => {
      const line = byId.get(page.source)
      const shown = answered(page, line, decisions)
      const latest = line?.versions.at(-1)
      const kept = line?.versions.find((item) => item.version === shown.shows) ?? latest

      return {
        ...shown,
        updatedAt: new Date(page.updated * 1000).toISOString(),
        ...(line?.deletingPage ? { deleting: true } : {}),
        // The service still has the page, so its address opens until the deletion finishes.
        ...(line?.deletingPage && known.has(page.id) ? { stillOnline: true } : {}),
        origin:
          line && latest && kept
            ? {
                teamId: line.teamId,
                botId: line.botId,
                artifactId: line.artifactId,
                latest: latest.version,
                latestFileId: latest.fileId,
                fileId: kept.fileId,
              }
            : null,
      }
    }),
  }
}

const conflict = () =>
  new AppError(409, 'pages_conflict', 'The page changed. Reload and try again.')

export async function publish(
  settings: Settings,
  owner: string,
  line: Prototype,
  input: Publication,
) {
  return writePrototype(line._id, async (verify) => {
    const current = await prototypes().findOne({
      _id: line._id,
      userId: owner,
      botId: line.botId,
      deletingPage: { $exists: false },
      erasingAccountSpaces: { $exists: false },
    })

    if (!current) throw new AppError(404, 'not_found', 'Page not found')
    await verify()

    if (!publicationReviewEnabled()) return publishVersion(settings, owner, current, input)
    const replay = replayUpdate(current, input)

    if (replay && input.replaces) {
      return {
        id: replay.pageId,
        version:
          replay.status === 'approved'
            ? (current.online?.pageVersion ?? input.replaces.version)
            : input.replaces.version,
        ...reviewSummary(replay),
      }
    }
    if (input.replaces) {
      const { page } = await findPage(settings, owner, current._id)

      if (page?.id !== input.replaces.id) throw conflict()
      if (page.visibility === 'link') {
        if (page.version !== input.replaces.version) throw conflict()
        await requirePublicationReviewReady()
        const review = await requestUpdate(current, page, input)

        return { id: page.id, version: page.version, ...reviewSummary(review) }
      }
      if (
        current.publicationReview?.pageId === page.id &&
        current.publicationReview.status === 'pending'
      ) {
        await requirePublicationReviewReady()
        const result = await publishVersion(settings, owner, current, input)
        const { page: updated } = await findPage(settings, owner, current._id)

        if (
          !updated ||
          updated.id !== result.id ||
          updated.version !== result.version ||
          updated.visibility !== 'private'
        )
          throw conflict()
        const review = await requestShare(settings, current, updated)

        return { ...result, ...reviewSummary(review) }
      }
    }
    const result = await publishVersion(settings, owner, current, input)

    await clearPageReview(current)

    return result
  })
}

export async function publishVersion(
  settings: Settings,
  owner: string,
  line: Prototype,
  { version, html, requestId, replaces }: Publication,
  reviewBase?: PageReviewBase,
) {
  const kept = line.versions.find((item) => item.version === version)

  if (!kept) throw new AppError(404, 'not_found', 'Page not found')
  const cloudUntil = replaces ? undefined : await pageCloudUntil(owner, line.teamId)
  const { pageId, version: pageVersion } = await callPages(settings, 'publish', owner, {
    input: {
      title: kept.title,
      html,
      requestId,
      source: line._id,
      ...(replaces
        ? {
            pageId: replaces.id,
            baseVersion: replaces.version,
            ...(reviewBase ? { reviewBase } : {}),
          }
        : { slug: slugFor(kept.title, requestId), cloudUntil }),
    },
  })

  logEvent('info', 'pages.published', {
    update: Boolean(replaces),
  })
  // A slower answer of an older update never hides the newer one.
  await prototypes().updateOne(
    {
      _id: line._id,
      deletingPage: { $exists: false },
      erasingAccountSpaces: { $exists: false },
      $nor: [{ 'online.pageId': pageId, 'online.pageVersion': { $gt: pageVersion } }],
    },
    { $set: { online: { pageId, pageVersion, version } } },
  )

  return { id: pageId, version: pageVersion }
}
