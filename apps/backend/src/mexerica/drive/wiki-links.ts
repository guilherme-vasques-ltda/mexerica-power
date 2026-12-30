import { createHash } from 'node:crypto'
import { config } from '@/config'
import { actorFor } from './access'
import { documents, conflict } from './storage'
import type { Actor } from './access'
import type { DocumentRow, Revision } from './storage'
import type { WikiLink } from './contract'

/** A publication can be withdrawn and published again without editing the file.
 * The private withdrawal key itself must never be a citation. */
export function edition(row: Pick<DocumentRow, '_id' | 'publicationId' | 'published'>) {
  if (!row.published) return undefined

  return createHash('sha256')
    .update(JSON.stringify(['wiki', row._id, row.publicationId ?? row.published.fileId]))
    .digest('hex')
}

export async function publications(teamId: string, ids?: string[]) {
  const live = await documents()
    .find(
      {
        teamId,
        archived: false,
        published: { $exists: true },
        ...(ids ? { _id: { $in: ids } } : {}),
      },
      { projection: { publicationId: 1, 'published.fileId': 1 } },
    )
    .toArray()

  return new Map(live.map((row) => [row._id, edition(row)!]))
}

export async function verifySearch(actor: Actor, rows: DocumentRow[]) {
  const live = await publications(actor.teamId)

  if (live.size !== rows.length || rows.some((row) => live.get(row._id) !== edition(row)))
    return conflict()
  await actorFor(actor.teamId, actor.userId, actor.botId)

  return live
}

export function pageLinks(
  row: DocumentRow,
  rev: Revision,
  live: Map<string, string>,
  wiki: boolean,
) {
  const references: WikiLink[] = []

  for (const ref of rev.references ?? []) {
    const current = live.get(ref.id)

    if (current && ref.id !== row._id)
      references.push({ id: ref.id, revision: wiki ? current : ref.revision })
  }

  return {
    references,
    edition: edition(row),
    ...(!wiki && references.some((ref) => ref.revision !== live.get(ref.id))
      ? { needsReview: true }
      : {}),
  }
}

export async function documentLinks(
  row: DocumentRow,
  rev: Revision,
  wiki: boolean,
  allowed: boolean,
) {
  if (!config.wikiReferences || !allowed) return {}
  const ids = rev.references?.map((ref) => ref.id) ?? []

  return pageLinks(row, rev, ids.length ? await publications(row.teamId, ids) : new Map(), wiki)
}

export async function setLinks(
  row: DocumentRow,
  refs: WikiLink[],
  review: boolean,
  publish = false,
) {
  if (!config.wikiReferences || new Set(refs.map((r) => r.id)).size !== refs.length)
    return conflict()
  const stored = row.head.references ?? []
  const live = await publications(
    row.teamId,
    [...refs, ...stored].map((r) => r.id),
  )
  const before = stored.filter((r) => live.has(r.id))

  if (publish) refs = before
  if (review && (before.length !== refs.length || before.some((r, i) => refs[i]?.id !== r.id)))
    return conflict()
  for (const ref of refs) {
    const current = live.get(ref.id)

    if (
      row._id === ref.id ||
      !current ||
      (ref.revision !== current &&
        !before.some((r) => r.id === ref.id && r.revision === ref.revision))
    )
      return conflict()
  }
  // Avoid mutating a snapshot shared with the head in memory.
  row.head = { ...row.head, references: refs }
}
