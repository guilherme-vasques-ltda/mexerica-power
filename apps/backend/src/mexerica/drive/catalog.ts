import { config } from '@/config'
import { pageLinks, verifySearch, edition } from './wiki-links'
import { missing, permissions } from './access'
import { ensureIndexes } from './document-indexes'
import { documents } from './storage'
import { wikiMatches, words } from './wiki-search'

import type { Actor } from './access'
import type { DriveEntry } from './contract'
import type { BotStorageContext } from '../bot-storage/files'
import type { DocumentRow, Revision } from './storage'
import type { Coverage } from './wiki-search'

export type View = number | 'wiki' | undefined

/** The revision a request asks for. */
export function selected(row: DocumentRow, view: View) {
  if (view === 'wiki') return row.archived ? undefined : row.published
  if (view === undefined || view === row.head.version) return row.head

  return row.history.find((v) => v.version === view)
}

export const readonly = { canManage: false, canEdit: false, canPublish: false }

/** A group whose owner left, seen by the team owner before moving it: title only (MEP-427). */
export const titleOnly = (rights: object) => 'titleOnly' in rights && rights.titleOnly === true

type Rights = typeof readonly & {
  recovery?: boolean
  payerLeft?: boolean
  canMove?: boolean
  titleOnly?: boolean
}
export function summary(
  row: DocumentRow,
  rev: Revision,
  rights: Rights,
  wiki: boolean,
): DriveEntry {
  return {
    id: row._id,
    title: rev.title,
    folder: wiki ? '' : rev.folder,
    version: rev.version,
    updatedAt: rev.createdAt,
    ownerId: wiki ? '' : row.ownerId,
    scope: wiki ? 'team' : row.scope,
    ...(!wiki && row.ref ? { ref: row.ref } : {}),
    template: !wiki && rev.template,
    archived: row.archived || Boolean(rights.recovery),
    ...(!wiki && rights.payerLeft ? { payerLeft: true } : {}),
    ...(!wiki && rights.titleOnly ? { titleOnly: true } : {}),
    publishedVersion: row.published?.version,
    canEdit: rights.canEdit,
    canPublish: rights.canPublish,
    canManage: rights.canManage,
    ...(!wiki && rights.canMove
      ? { canMove: true, ...(row.leftovers?.length ? { leftovers: row.leftovers.length } : {}) }
      : {}),
  }
}

export async function listFor(
  ctx: BotStorageContext,
  actor: Actor,
  wiki: boolean,
  query = '',
  coverage?: Coverage,
) {
  await ensureIndexes()
  const check = permissions(actor)

  if (wiki && query.trim() && !words(query).size) return []
  const rows = await documents()
    .find({ teamId: actor.teamId, ...listingFilter(actor, wiki) }, { projection: { history: 0 } })
    .toArray()
  const found = wiki && query.trim() ? await wikiMatches(ctx, actor, rows, query, coverage) : rows
  const live =
    wiki && (query.trim() || config.wikiReferences)
      ? query.trim()
        ? await verifySearch(actor, rows)
        : new Map(rows.map((r) => [r._id, edition(r)!]))
      : undefined
  const entries: DriveEntry[] = []
  const terms = query.trim().toLowerCase().split(/\s+/u)

  for (const row of found) {
    const rev = wiki ? row.published : row.head

    if (!rev) continue
    const rights = wiki ? readonly : await check(row)

    if (!rights) continue
    const text = `${rev.title} ${rev.folder}`.toLowerCase()

    if (wiki || terms.every((s) => text.includes(s)))
      entries.push({
        ...summary(row, rev, rights, wiki),
        ...(live && config.wikiReferences && !actor.botId ? pageLinks(row, rev, live, wiki) : {}),
      })
  }

  return entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

/** How many documents or Wiki pages one search of ⌘K answers with. */
const FOUND_LIMIT = 20

/** What ⌘K finds (MEP-1560): the same list the person already opens, and how much was not read. */
export async function searchFor(
  ctx: BotStorageContext,
  actor: Actor,
  wiki: boolean,
  query: string,
) {
  const coverage: Coverage = { unread: 0 }
  const entries = (await listFor(ctx, actor, wiki, query, coverage)).filter(
    (entry) => !entry.archived,
  )

  return {
    total: entries.length,
    unread: coverage.unread,
    items: entries
      .slice(0, FOUND_LIMIT)
      .map(({ id, title, folder, updatedAt }) => ({ id, title, folder, updatedAt })),
  }
}

export async function browseDocuments(actor: Actor) {
  const rows = await documents()
    .find(
      {
        teamId: actor.teamId,
        archived: false,
        scope: { $in: ['personal', 'team'] },
        ...listingFilter(actor, false),
      },
      { projection: { history: 0 } },
    )
    .toArray()

  return rows
    .flatMap((row) => (row.head ? [summary(row, row.head, readonly, false)] : []))
    .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

function listingFilter(actor: Actor, wiki: boolean) {
  if (wiki) return { archived: false, published: { $exists: true } }
  if (actor.botId)
    return {
      $or: [
        { scope: 'bot' as const, ref: actor.botId },
        {
          scope: 'personal' as const,
          grants: { $elemMatch: { kind: 'bot' as const, id: actor.botId } },
        },
      ],
    }

  return {
    $or: [
      { scope: { $ne: 'personal' as const } },
      { ownerId: actor.userId },
      { grants: { $elemMatch: { kind: 'user' as const, id: actor.userId } } },
    ],
  }
}

// Recovery does not depend on reading any storage object. A Wiki administrator
// only gets the capability for the published snapshot, even when also its author.
export async function recoveryFor(actor: Actor, id: string, wiki: boolean) {
  if (actor.botId || (wiki && !actor.teamAdmin)) return missing()
  const row = await documents().findOne(
    { _id: id, teamId: actor.teamId, archived: false, scope: { $in: ['personal', 'team'] } },
    {
      projection: wiki
        ? { 'published.title': 1, publicationId: 1 }
        : {
            scope: 1,
            ownerId: 1,
            archived: 1,
            'head.title': 1,
            'head.version': 1,
            'published.version': 1,
            sequence: 1,
            grants: 1,
          },
    },
  )

  if (!row) return missing()
  if (wiki) {
    if (!row.published || !row.publicationId) return missing()

    return { id, title: row.published.title, withdrawKey: row.publicationId }
  }
  if (!(await permissions(actor)(row))?.canManage) return missing()

  return {
    id,
    title: row.head.title,
    version: row.head.version,
    sequence: row.sequence,
    grants: row.grants,
    publishedVersion: row.published?.version,
  }
}
