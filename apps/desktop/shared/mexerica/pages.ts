// The pages a person publishes at mexerica.page, asked of the server that holds the key (MEP-2209).
import { safeId } from '../../src/mexerica/files/contract.ts'

import type {
  OutcomeMeasurements,
  OutcomePreview,
  PageOutcome,
  ReviewInput,
  StartOutcome,
} from './page-outcomes'
import type { PublicationReview } from './publication-review'

/** One page of a Bot, named the way its Drive names it. */
export type PageOrigin = { teamId: string; botId: string; artifactId: string }

export type PageVisibility = 'private' | 'link'

export type OnlinePage = {
  id: string
  slug: string
  url: string
  title: string
  visibility: PageVisibility
  version: number
  /** The version of the Bot's Drive that is online; null when the server does not know. */
  shows: number | null
  expiresAt?: number
  reviewsPublicChanges?: true
  review?: PublicationReview
}

export type Publication = { used: number; limit: number; page: OnlinePage | null }

/** A page in the person's list, with the Bot's page it came from while that exists. */
export type ListedPage = OnlinePage & {
  updatedAt: string
  deleting?: true
  /** The deletion did not reach the pages service, so the address may still open. */
  stillOnline?: true
  /**
   * `latest` is the newest version in the Drive and `latestFileId` its file, which an older server
   * does not send; `fileId`, the file of the one online.
   */
  origin: (PageOrigin & { latest: number; latestFileId?: string; fileId: string }) | null
}

/** The file of the newest version; null when the server does not say which one it is. */
export function newestFile({ origin, shows }: ListedPage): string | null {
  if (!origin) return null

  return origin.latestFileId ?? (shows === origin.latest ? origin.fileId : null)
}

export type Publications = {
  used: number
  limit: number
  renewsAt: string
  pages: ListedPage[]
  /** This server can hand a page of an archived Bot to another Bot. */
  handsOver?: true
  erasesDrive?: true
  pageOutcomes?: true
}

export const pageExpired = (page: OnlinePage, now = Date.now()) =>
  Boolean(page.expiresAt && page.expiresAt * 1000 <= now)

export type PublishInput = {
  version: number
  html: string
  /** The same for every try of one publication, so none is published twice. */
  requestId: string
  replaces?: { id: string; version: number }
}

export type PagesOp =
  | ({ kind: 'publication' } & PageOrigin)
  | ({ kind: 'publish' } & PageOrigin & PublishInput)
  | { kind: 'visibility'; id: string; version: number; visibility: PageVisibility }
  | { kind: 'open'; id: string; slug: string }
  | { kind: 'list' }
  | { kind: 'outcomes' }
  | { kind: 'startOutcome'; input: StartOutcome }
  | { kind: 'saveOutcome'; id: string; input: ReviewInput }
  | { kind: 'previewOutcome'; id: string; input: OutcomeMeasurements }
  | { kind: 'rename'; id: string; version: number; title: string }
  | { kind: 'delete'; id: string; version: number; purge?: true }
  | { kind: 'renew'; id: string; version: number; expiresAt: number }

/** `null` for a publication says this server does not publish pages. */
export type PagesResult<K extends PagesOp['kind']> = K extends 'publication'
  ? Publication | null
  : K extends 'open'
    ? string
    : K extends 'list'
      ? Publications
      : K extends 'outcomes'
        ? { outcomes: PageOutcome[] }
        : K extends 'startOutcome' | 'saveOutcome'
          ? PageOutcome
          : K extends 'previewOutcome'
            ? OutcomePreview
            : null

export type PagesRequest = (method: string, path: string, body?: unknown) => Promise<unknown>

const PAGE_URL = /^https:\/\/[a-z0-9][a-z0-9-]{0,62}\.mexerica\.page\/$/u
const OPENER = /^\/mexerica-pages\/open#[a-z0-9-]{1,63}\.[\w-]{1,200}$/u

const originPath = ({ teamId, botId, artifactId }: PageOrigin) =>
  `/agent/mexerica-pages/bots/${encodeURIComponent(safeId(botId))}/prototypes/` +
  `${encodeURIComponent(safeId(artifactId))}?teamId=${encodeURIComponent(teamId)}`

function parsePublications(raw: unknown): Publications {
  const { used, limit, renewsAt, pages, handsOver, erasesDrive, pageOutcomes } = raw as Publications

  if (typeof used !== 'number' || typeof limit !== 'number' || !Array.isArray(pages))
    throw new Error('Invalid answer')

  return {
    used,
    limit,
    renewsAt,
    pages: pages.filter((page) => PAGE_URL.test(page.url)),
    ...(handsOver === true ? { handsOver } : {}),
    ...(erasesDrive === true ? { erasesDrive } : {}),
    ...(pageOutcomes === true ? { pageOutcomes } : {}),
  }
}

export function parsePublication(raw: unknown): Publication {
  const { used, limit, page } = raw as Publication

  if (typeof used !== 'number' || typeof limit !== 'number') throw new Error('Invalid answer')
  if (page && !PAGE_URL.test(page.url)) throw new Error('Invalid page address')

  return { used, limit, page }
}

/** The link that opens a private page once: only this server's own opener is taken. */
function openerLink(raw: unknown, server: string): string {
  const url = String((raw as { url?: unknown } | null)?.url)
  const base = server.replace(/\/$/u, '')

  if (!url.startsWith(base) || !OPENER.test(url.slice(base.length)))
    throw new Error('The server answered without a page link')

  return url
}

export async function runPages<Op extends PagesOp>(
  request: PagesRequest,
  server: string,
  op: Op,
): Promise<PagesResult<Op['kind']>> {
  const run = async () => {
    switch (op.kind) {
      case 'publication':
        try {
          return parsePublication(await request('GET', originPath(op)))
        } catch (error) {
          if ((error as { status?: unknown }).status === 404) return null
          throw error
        }
      case 'publish': {
        const { version, html, requestId, replaces } = op

        await request('POST', originPath(op), { version, html, requestId, replaces })

        return null
      }
      case 'list':
        return parsePublications(await request('GET', '/agent/mexerica-pages'))
      case 'outcomes':
        return request('GET', '/agent/mexerica-pages/outcomes')
      case 'startOutcome':
        return request('POST', '/agent/mexerica-pages/outcomes', op.input)
      case 'saveOutcome':
        return request('POST', `/agent/mexerica-pages/outcomes/${safeId(op.id)}`, op.input)
      case 'previewOutcome':
        return request('POST', `/agent/mexerica-pages/outcomes/${safeId(op.id)}`, {
          ...op.input,
          preview: true,
        })
      case 'rename': {
        const { version, title } = op

        await request('PATCH', `/agent/mexerica-pages/${safeId(op.id)}`, { version, title })

        return null
      }
      case 'delete':
        await request(
          'DELETE',
          `/agent/mexerica-pages/${safeId(op.id)}?version=${String(op.version)}${op.purge ? '&purge=1' : ''}`,
        )

        return null
      case 'renew':
        await request('PATCH', `/agent/mexerica-pages/${safeId(op.id)}`, {
          version: op.version,
          renew: op.expiresAt,
        })

        return null
      case 'visibility': {
        const { version, visibility } = op

        await request('PATCH', `/agent/mexerica-pages/${safeId(op.id)}`, { version, visibility })

        return null
      }
      case 'open': {
        const path = `/agent/mexerica-pages/${safeId(op.id)}/open`

        return openerLink(await request('POST', path, { slug: op.slug }), server)
      }
    }
  }

  return (await run()) as PagesResult<Op['kind']>
}
