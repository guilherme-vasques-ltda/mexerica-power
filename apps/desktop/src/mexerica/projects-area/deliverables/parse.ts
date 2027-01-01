// Reading what the server sends about deliverables (MEP-1296): anything that does not fit is
// dropped, unknown fields are ignored and a link that is not a web address becomes null.
import { isDeliverableKind, isDeliverableStatus, isWebLink } from './contract.ts'

import type { Deliverable, DeliverableSource, DeliverableSummary } from './contract.ts'

export function parseSource(value: unknown): DeliverableSource | null {
  const source = value as Partial<DeliverableSource> | null

  if (!source || (source.by !== 'person' && source.by !== 'bot')) return null
  if (typeof source.userId !== 'string') return null

  return {
    by: source.by,
    userId: source.userId,
    ...(typeof source.botId === 'string' ? { botId: source.botId } : {}),
    ...(typeof source.sessionId === 'string' ? { sessionId: source.sessionId } : {}),
  }
}

/** A summary as the server sent it, or null when it does not fit. Unknown fields are dropped. */
export function parseSummary(value: unknown): DeliverableSummary | null {
  const d = value as Partial<DeliverableSummary> | null
  const source = parseSource(d?.source)

  if (
    !d ||
    !source ||
    typeof d.id !== 'string' ||
    typeof d.projectId !== 'string' ||
    typeof d.folder !== 'string' ||
    !isDeliverableKind(d.kind) ||
    typeof d.title !== 'string' ||
    !isDeliverableStatus(d.status) ||
    (d.link !== null && typeof d.link !== 'string') ||
    typeof d.revision !== 'number' ||
    !Number.isSafeInteger(d.revision) ||
    d.revision < 1 ||
    typeof d.createdAt !== 'string' ||
    typeof d.updatedAt !== 'string' ||
    typeof d.canManage !== 'boolean'
  )
    return null

  return {
    id: d.id,
    projectId: d.projectId,
    folder: d.folder,
    kind: d.kind,
    title: d.title,
    status: d.status,
    link: d.link && isWebLink(d.link) ? d.link : null,
    source,
    revision: d.revision,
    createdAt: d.createdAt,
    updatedAt: d.updatedAt,
    ...(typeof d.textChangedAt === 'string' ? { textChangedAt: d.textChangedAt } : {}),
    canManage: d.canManage,
  }
}

/** A deliverable as the server sent it, or null for anything else. Extra fields are dropped. */
export function parseDeliverable(value: unknown): Deliverable | null {
  const summary = parseSummary(value)
  const content = (value as { content?: unknown } | null)?.content

  return summary && typeof content === 'string' ? { ...summary, content } : null
}

/** A deliverable from a `{ item }` answer, or null when it does not fit. */
export function parseDeliverableAnswer(value: unknown): Deliverable | null {
  return parseDeliverable((value as { item?: unknown } | null)?.item)
}

/** The list a server sent, keeping only well-formed summaries. Unknown fields are dropped. */
export function parseDeliverableList(value: unknown): DeliverableSummary[] {
  const items = (value as { items?: unknown } | null)?.items

  return (Array.isArray(items) ? items : []).flatMap((item: unknown) => {
    const summary = parseSummary(item)

    return summary ? [summary] : []
  })
}
