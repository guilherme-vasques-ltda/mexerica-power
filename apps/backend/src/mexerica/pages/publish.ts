import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'
import { logEvent } from '@/lib/observability'

import { prototypes } from '../prototypes/store'
import { writePrototype } from '../prototypes/write'

import { pageCloudUntil } from './cloud-expiry'
import { allPages, callPages, findPage, pageUrl } from './gateway'

import type { StorageSpace } from '../bot-storage/types'
import type { Prototype } from '../prototypes/store'
import type { PublishedPage } from './gateway'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'

type Settings = NonNullable<MexericaPagesSettings>

const SAO_PAULO_MS = 3 * 60 * 60 * 1000

export type Publication = {
  /** The version of the Bot's Drive the person confirmed. */
  version: number
  /** That version as one file, the same the person downloads. */
  html: string
  requestId: string
  /** The page to update, as the person saw it. Absent publishes a new one. */
  replaces?: { id: string; version: number }
}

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

const answered = (page: PublishedPage, line: Prototype | undefined) => ({
  id: page.id,
  slug: page.slug,
  url: pageUrl(page.slug),
  title: page.title,
  visibility: page.visibility,
  version: page.version,
  shows: shownVersion(line, page),
  ...(page.expiresAt ? { expiresAt: page.expiresAt } : {}),
})

/** What the card says: the live page, which version of the Drive it shows and the month's usage. */
export async function publicationOf(settings: Settings, owner: string, line: Prototype) {
  const { page, ...usage } = await findPage(settings, owner, line._id)

  return { ...usage, page: page ? answered(page, line) : null }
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
    .find({ _id: { $in: pages.map((page) => page.source) }, userId: owner })
    .toArray()
  const byId = new Map(lines.map((line) => [line._id, line]))

  return {
    ...usage,
    renewsAt: renewsAt().toISOString(),
    ...(purges ? { erasesDrive: true } : {}),
    /** An app offers another Bot only where the server can hand a page over. */
    handsOver: true,
    pages: pages.map((page) => {
      const line = byId.get(page.source)
      const shown = answered(page, line)
      const latest = line?.versions.at(-1)
      const kept = line?.versions.find((item) => item.version === shown.shows) ?? latest

      return {
        ...shown,
        updatedAt: new Date(page.updated * 1000).toISOString(),
        ...(line?.deletingPage ? { deleting: true } : {}),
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

/** Renames, shares or deletes a page, and leaves who did it on record without what it says. */
export async function changePage(
  settings: Settings,
  owner: string,
  change: {
    id: string
    version: number
    action: 'title' | 'visibility' | 'renew'
    value?: string
  },
) {
  const { action, value } = change
  const origin =
    action === 'renew'
      ? await prototypes().findOne(
          { userId: owner, 'online.pageId': change.id, deletingPage: { $exists: false } },
          { projection: { teamId: 1 } },
        )
      : null
  const cloudUntil = origin ? await pageCloudUntil(owner, origin.teamId) : undefined
  const result = await callPages(settings, 'change', owner, { ...change, cloudUntil })

  logEvent('info', 'pages.changed', {
    action,
    ...(action === 'visibility' ? { visibility: value } : {}),
  })

  return result
}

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

    return publishVersion(settings, owner, current, input)
  })
}

async function publishVersion(
  settings: Settings,
  owner: string,
  line: Prototype,
  { version, html, requestId, replaces }: Publication,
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
        ? { pageId: replaces.id, baseVersion: replaces.version }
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
