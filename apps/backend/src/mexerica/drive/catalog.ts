import { createHash } from 'node:crypto'

import { singularPortuguese } from '../portuguese-terms'

import { permissions } from './access'
import { documents, ensureIndexes } from './storage'

import type { Actor } from './access'
import type { DriveEntry } from './contract'
import type { DocumentRow, Revision } from './storage'

export const readonly = { canManage: false, canEdit: false, canPublish: false }

type Rights = typeof readonly & { recovery?: boolean }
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
