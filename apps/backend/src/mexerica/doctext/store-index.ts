// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { resolveAuthorizedDoc } from './store'
import { defaultDocStoreDeps } from './store-auth'

import type { DocAccessScope, DocTextStoreDeps } from './store-auth'
import type { DocSummary, IndexableDocumentText } from './types'

export async function getDocumentFullTextForIndex(
  scope: { teamId: string; sessionId?: string; allowTeamWide?: boolean },
  ref: { docId?: string; groupId?: string; itemId?: string },
  maxChars = 1_000_000,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<IndexableDocumentText | null> {
  if (!scope.sessionId && !scope.allowTeamWide) return null
  const target =
    ref.docId ?? (ref.groupId && ref.itemId ? `${ref.groupId}:${ref.itemId}` : undefined)

  if (!target) return null
  const record = await resolveAuthorizedDoc(scope, target, deps)

  if (!record) return null
  const readable = record.status === 'ok' || record.status === 'partial'
  const joined = readable ? record.segments.map((seg) => seg.text).join('\n\n') : ''
  const fullText = joined.length > maxChars ? joined.slice(0, maxChars) : joined

  return {
    docId: record._id.toHexString(),
    teamId: record.teamId,
    ...(record.groupId ? { groupId: record.groupId } : {}),
    ...(record.itemId ? { itemId: record.itemId } : {}),
    ...(record.sessionId ? { sessionId: record.sessionId } : {}),
    fileName: record.fileName,
    kind: record.kind,
    status: record.status,
    totalChars: record.totalChars,
    fullText,
    segments: record.segments.map(({ index, label, charCount }) => ({ index, label, charCount })),
  }
}

export async function getDocumentSummary(
  scope: DocAccessScope,
  ref: string,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<DocSummary | null> {
  const record = await resolveAuthorizedDoc(scope, ref, deps)

  if (!record) return null

  return {
    docId: record._id.toHexString(),
    ref: record._id.toHexString(),
    ...(record.groupId ? { groupId: record.groupId } : {}),
    ...(record.itemId ? { itemId: record.itemId } : {}),
    fileName: record.fileName,
    byteSize: record.byteSize,
    kind: record.kind,
    status: record.status,
    note: record.note,
    segmentCount: record.segmentCount,
    totalChars: record.totalChars,
    segments: record.segments.map(({ index, label, charCount }) => ({ index, label, charCount })),
  }
}

export async function listSessionDocumentIds(
  scope: { teamId: string; sessionId: string },
  limit = 100,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<string[]> {
  const rows = await deps
    .collection()
    .find({ teamId: scope.teamId, sessionId: scope.sessionId })
    .sort({ createdAt: -1 })
    .limit(limit)
    .toArray()

  return rows.map((row) => row._id.toHexString())
}
