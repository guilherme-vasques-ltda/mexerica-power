// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { READ_MAX_CHARS, neutralizeDocText } from './context'
import {
  defaultDocStoreDeps,
  docHashOf,
  extractAndCacheItem,
  findCachedByHash,
  isGroupAuthorizedForScope,
  upsertExtractedDocument,
} from './store-auth'

import type { DocAccessScope, DocTextStoreDeps } from './store-auth'
import type { DocReadResult, DocSearchMatch, DocSearchResult, StoredDocRecord } from './types'
import type { FileTransferItem } from '@/models'

export { docHashOf, findCachedByHash, upsertExtractedDocument }
export type { DocAccessScope, DocTextStoreDeps }

const MAX_SEARCH_MATCHES = 20

export async function setupDocTextIndexes(deps = defaultDocStoreDeps()): Promise<void> {
  const col = deps.collection()

  await Promise.all([
    col.createIndex({ teamId: 1, docHash: 1 }, { name: 'mexerica_doc_texts_team_hash' }),
    col.createIndex(
      { teamId: 1, groupId: 1, itemId: 1 },
      { name: 'mexerica_doc_texts_team_group_item' },
    ),
    col.createIndex(
      { teamId: 1, sessionId: 1, createdAt: -1 },
      { name: 'mexerica_doc_texts_team_session' },
    ),
    col.createIndex(
      { expiresAt: 1 },
      { expireAfterSeconds: 0, name: 'mexerica_doc_texts_expires_at' },
    ),
  ])
}

export async function resolveAuthorizedDoc(
  scope: DocAccessScope,
  ref: string,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<StoredDocRecord<ObjectId> | null> {
  const trimmed = ref.trim()
  const pair = /^([a-f0-9]{24}):([a-f0-9]{24})$/iu.exec(trimmed)

  if (pair) {
    const [, groupId, itemId] = pair as unknown as [string, string, string]

    if (!(await isGroupAuthorizedForScope(scope, groupId, deps))) return null
    const existing = await deps.collection().findOne({ teamId: scope.teamId, groupId, itemId })

    if (existing) return existing
    if (!ObjectId.isValid(scope.teamId)) return null
    const item = await deps.items().findOne({
      _id: new ObjectId(itemId),
      groupId: new ObjectId(groupId),
      teamId: new ObjectId(scope.teamId),
    })

    if (!item || item.status !== 'ready') return null

    return extractAndCacheItem(scope.teamId, scope.sessionId, item, deps)
  }

  if (!ObjectId.isValid(trimmed)) return null
  const record = await deps.collection().findOne({
    _id: new ObjectId(trimmed),
    teamId: scope.teamId,
  })

  if (!record) return null
  if (record.sessionId && scope.sessionId && record.sessionId === scope.sessionId) return record
  if (record.groupId && (await isGroupAuthorizedForScope(scope, record.groupId, deps))) {
    return record
  }
  if (scope.allowTeamWide) return record

  return null
}

export async function ensureGroupItemDoc(
  args: { teamId: string; sessionId?: string; item: FileTransferItem },
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<StoredDocRecord<ObjectId> | null> {
  const existing = await deps.collection().findOne({
    teamId: args.teamId,
    groupId: args.item.groupId.toHexString(),
    itemId: args.item._id.toHexString(),
  })

  if (existing) return existing

  return extractAndCacheItem(args.teamId, args.sessionId, args.item, deps)
}

export async function readDocumentPage(
  scope: DocAccessScope,
  ref: string,
  segment = 1,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<DocReadResult | null> {
  const record = await resolveAuthorizedDoc(scope, ref, deps)

  if (!record) return null
  const docId = record._id.toHexString()

  if (record.status !== 'ok' && record.status !== 'partial') {
    return {
      docId,
      fileName: record.fileName,
      kind: record.kind,
      status: record.status,
      note: record.note,
      segment: 1,
      segmentCount: 0,
      nextSegment: null,
      text: '',
    }
  }
  if (record.segments.length === 0) {
    return {
      docId,
      fileName: record.fileName,
      kind: record.kind,
      status: 'empty',
      note: record.note || 'No segments available.',
      segment: 1,
      segmentCount: 0,
      nextSegment: null,
      text: '',
    }
  }

  const startIdx = Math.max(0, Math.min(segment - 1, record.segments.length - 1))
  const parts: string[] = []
  let chars = 0
  let lastIdx = startIdx

  for (let i = startIdx; i < record.segments.length; i++) {
    const seg = record.segments[i]!
    const remainingBudget = Math.max(0, READ_MAX_CHARS - chars)
    const boundedRaw = seg.text.slice(0, remainingBudget + 1024)
    const block = `[${seg.label}]\n${neutralizeDocText(boundedRaw)}`

    if (parts.length > 0 && chars + block.length + 2 > READ_MAX_CHARS) break
    if (parts.length === 0 && block.length > READ_MAX_CHARS) {
      parts.push(`${block.slice(0, READ_MAX_CHARS)}…`)
      lastIdx = i
      break
    }
    parts.push(block)
    chars += block.length + 2
    lastIdx = i
  }

  const nextSegment = lastIdx + 1 < record.segments.length ? lastIdx + 2 : null

  return {
    docId,
    fileName: record.fileName,
    kind: record.kind,
    status: record.status,
    note: record.note,
    segment: startIdx + 1,
    segmentCount: record.segments.length,
    nextSegment,
    text: parts.join('\n\n'),
  }
}

function foldForSearch(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/gu, '')
    .toLowerCase()
}

export async function searchDocumentSegments(
  scope: DocAccessScope,
  ref: string,
  query: string,
  deps: DocTextStoreDeps = defaultDocStoreDeps(),
): Promise<DocSearchResult | null> {
  const record = await resolveAuthorizedDoc(scope, ref, deps)

  if (!record) return null
  const docId = record._id.toHexString()
  const needle = foldForSearch(query.trim())

  if ((record.status !== 'ok' && record.status !== 'partial') || !needle) {
    return {
      docId,
      fileName: record.fileName,
      kind: record.kind,
      status: record.status,
      note: record.note,
      query,
      totalMatches: 0,
      matches: [],
    }
  }

  const matches: DocSearchMatch[] = []
  let totalMatches = 0

  for (const seg of record.segments) {
    const clean = neutralizeDocText(seg.text)
    const folded = foldForSearch(clean)
    let pos = 0

    while (pos < folded.length) {
      const hit = folded.indexOf(needle, pos)

      if (hit < 0) break
      totalMatches++
      if (matches.length < MAX_SEARCH_MATCHES) {
        const start = Math.max(0, hit - 60)
        const end = Math.min(clean.length, hit + needle.length + 60)
        const prefix = start > 0 ? '…' : ''
        const suffix = end < clean.length ? '…' : ''

        matches.push({
          segmentIndex: seg.index,
          label: seg.label,
          snippet: `${prefix}${clean.slice(start, end).replace(/\s+/gu, ' ')}${suffix}`,
        })
      }
      pos = hit + Math.max(1, needle.length)
    }
  }

  return {
    docId,
    fileName: record.fileName,
    kind: record.kind,
    status: record.status,
    note: record.note,
    query,
    totalMatches,
    matches,
  }
}
