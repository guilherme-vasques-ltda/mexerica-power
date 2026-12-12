import { createHash } from 'node:crypto'

import { singularPortuguese } from '../portuguese-terms'

import { missing, permissions } from './access'
import { documents, ensureIndexes } from './storage'

import type { Actor } from './access'
import type { DriveEntry } from './contract'
import type { DocumentRow, Revision } from './storage'

export const readonly = { canManage: false, canEdit: false, canPublish: false }

type Rights = typeof readonly & { recovery?: boolean; payerLeft?: boolean }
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
    publishedVersion: row.published?.version,
    canEdit: rights.canEdit,
    canPublish: rights.canPublish,
    canManage: rights.canManage,
  }
}

// Only published words are searchable. Avoid copying Markdown or private folder names
// into the search projection. Neither a draft nor its attachments feed this index.
export function wikiTerms(text: string) {
  const tokens =
    text
      .normalize('NFD')
      .replace(/\p{M}/gu, '')
      .toLowerCase()
      .match(/[\p{L}\p{N}]+/gu) ?? []

  return [...new Set(tokens)].map((word) =>
    createHash('sha256')
      .update(singularPortuguese(word) ?? word)
      .digest('base64url')
      .slice(0, 16),
  )
}

export async function listFor(actor: Actor, wiki: boolean, query = '') {
  await ensureIndexes()
  const check = permissions(actor)
  const words = wiki && query.trim() ? wikiTerms(query) : []

  if (wiki && query.trim() && !words.length) return []
  const filter = listingFilter(actor, wiki, words)
  const cursor = documents().find(
    { teamId: actor.teamId, ...filter },
    { projection: { history: 0, comments: 0, publishedTerms: 0 } },
  )
  const entries: DriveEntry[] = []
  const terms = query.trim().toLowerCase().split(/\s+/u)

  for await (const row of cursor) {
    const rev = wiki ? row.published : row.head

    if (!rev) continue
    const rights = wiki ? readonly : await check(row)

    if (!rights) continue
    const text = `${rev.title} ${rev.folder}`.toLowerCase()

    if (wiki || terms.every((s) => text.includes(s))) entries.push(summary(row, rev, rights, wiki))
  }

  return entries.sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
}

function listingFilter(actor: Actor, wiki: boolean, words: string[]) {
  if (wiki)
    return {
      archived: false,
      published: { $exists: true },
      ...(words.length ? { publishedTerms: { $all: words } } : {}),
    }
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
