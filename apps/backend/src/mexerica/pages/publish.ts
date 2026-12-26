import { createHash } from 'node:crypto'

import { AppError } from '@/lib/errors'

import { prototypes } from '../prototypes/store'

import { callPages, findPage, pageUrl } from './gateway'

import type { StorageSpace } from '../bot-storage/types'
import type { Prototype } from '../prototypes/store'
import type { MexericaPagesSettings } from '@/config/mexerica-pages'

type Settings = NonNullable<MexericaPagesSettings>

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

/** What the card says: the live page, which version of the Drive it shows and the month's usage. */
export async function publicationOf(settings: Settings, owner: string, line: Prototype) {
  const { stats, page } = await findPage(settings, owner, line._id)
  const { online } = line
  const known = online?.pageId === page?.id && online?.pageVersion === page?.version

  return {
    used: stats.used,
    limit: stats.limit,
    page: page
      ? {
          id: page.id,
          slug: page.slug,
          url: pageUrl(page.slug),
          title: page.title,
          visibility: page.visibility,
          version: page.version,
          shows: known ? (online?.version ?? null) : null,
        }
      : null,
  }
}

export async function publish(
  settings: Settings,
  owner: string,
  line: Prototype,
  { version, html, requestId, replaces }: Publication,
) {
  const kept = line.versions.find((item) => item.version === version)

  if (!kept) throw new AppError(404, 'not_found', 'Page not found')
  const { pageId, version: pageVersion } = await callPages(settings, 'publish', owner, {
    input: {
      title: kept.title,
      html,
      requestId,
      source: line._id,
      ...(replaces
        ? { pageId: replaces.id, baseVersion: replaces.version }
        : { slug: slugFor(kept.title, requestId) }),
    },
  })

  // A slower answer of an older update never hides the newer one.
  await prototypes().updateOne(
    {
      _id: line._id,
      $nor: [{ 'online.pageId': pageId, 'online.pageVersion': { $gt: pageVersion } }],
    },
    { $set: { online: { pageId, pageVersion, version } } },
  )

  return { id: pageId, version: pageVersion }
}
