// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { searchHybrid } from '@/mexerica/memory-hybrid/search'

import { expandSearchQuery } from '../search-text'

import { availableTo, playbookScope } from './availability'
import { exactErrorMatches, exactFirst } from './error-sig-search'
import {
  agentMemories,
  LIVE_RECORD_FILTER,
  memoryRecordAccessFilter,
  memorySessionAccessFilter,
  teamMemories,
} from './shared'

import type { PlaybookViewer } from './availability'
import type { AgentMemoryRecord, AgentTeamMemory, PlaybookStatus } from '../types'
import type { MemoryMatch } from '@/lib/agent/memory-slots/types-events'

// Mongo interprets free text as OR. In hybrid mode avoid promoting rows
// solely because a common Portuguese or English function word matched.
const common = new Set(
  'a as o os de da das do dos em no na nos nas um uma e é para como que qual quais quem onde the a an is are what which where how of on in to'.split(
    ' ',
  ),
)

const PLAYBOOK_LIMIT = 5

function textQuery(query: string, hybrid?: boolean) {
  if (!hybrid) return expandSearchQuery(query)
  const words = query.split(/\s+/u).filter((word) => !common.has(word.toLowerCase()))

  return expandSearchQuery(words.join(' ') || query)
}

export function recordText(row: AgentMemoryRecord) {
  return row.title && row.title !== row.text ? [row.title, row.text].join(' ') : row.text
}

// Full-text search across every record the session may read (personal pool +
// this team's team-scope records), ranked by relevance.
// ADR-0008 rung 1: the escape hatch for pools larger than the top-50 index —
// the model queries by keyword, the server searches the FULL readable set.
export async function searchMemoryRecords(
  userId: string,
  teamId: string | null | undefined,
  query: string,
  limit = 8,
  // ADR-0008 rung 2: optional narrowing at recall time. tags = ALL must be
  // present on the record; scope restricts within what access already allows.
  filters?: { tags?: string[]; scope?: 'personal' | 'team'; sessionId?: string },
): Promise<(AgentMemoryRecord & { score: number; matchedBy: MemoryMatch })[]> {
  const trimmed = query.trim()

  if (!trimmed) return []

  const collection = agentMemories()

  return searchHybrid<AgentMemoryRecord>({
    collection,
    viewer: JSON.stringify([teamId, userId]),
    query: trimmed,
    limit,
    fields: { text: 1, title: 1 },
    text: recordText,
    scope: async () => ({
      $and: [
        memoryRecordAccessFilter(userId, teamId),
        memorySessionAccessFilter(filters?.sessionId),
        await availableTo(userId, teamId, filters?.sessionId),
      ],
      ...LIVE_RECORD_FILTER,
      ...(filters?.tags?.length ? { categories: { $all: filters.tags } } : {}),
      ...(filters?.scope ? { scope: filters.scope } : {}),
    }),
    lexical: (scope, hybrid) =>
      collection
        .find<AgentMemoryRecord & { score: number }>(
          { ...scope, $text: { $search: textQuery(trimmed, hybrid) } },
          { projection: { hybridVector: 0, score: { $meta: 'textScore' } } },
        )
        .sort({ score: { $meta: 'textScore' } })
        .limit(limit)
        .toArray(),
  }) as Promise<(AgentMemoryRecord & { score: number; matchedBy: MemoryMatch })[]>
}

export type PlaybookSearchHit = {
  memoryId: string
  title: string
  triggerSignals: string[]
  status: PlaybookStatus
  score: number
  /** The other indexed text (case evidence, CJK shadow tokens), for relevance checks. */
  matchText: string
}

// Keyword recall over this team's playbooks (ADR-0008 track A2) — summaries only;
// the model loads full detail with memory_get(memoryId). Mirrors get-by-id
// visibility: active + needs_review, never tombstoned states.
export async function searchTeamPlaybooks(
  teamId: string,
  query: string,
  viewer: PlaybookViewer,
): Promise<PlaybookSearchHit[]> {
  const trimmed = query.trim()

  if (!trimmed) return []
  const collection = teamMemories()
  const projection = {
    gene: 1,
    status: 1,
    'capsules.problem': 1,
    'capsules.rootCause': 1,
    searchText: 1,
    updatedAt: 1,
    revision: 1,
  }
  const docs = await searchHybrid<AgentTeamMemory>({
    collection,
    viewer: JSON.stringify([teamId, viewer.userId]),
    query: trimmed,
    limit: PLAYBOOK_LIMIT,
    fields: { 'gene.title': 1, 'gene.triggerSignals': 1 },
    text: (row) => [row.gene.title, ...row.gene.triggerSignals].join(' '),
    projection,
    scope: async () => ({
      ...(await playbookScope(teamId, viewer)),
      status: { $in: ['active', 'needs_review'] },
    }),
    lexical: (scope, hybrid) =>
      collection
        .find<AgentTeamMemory & { score: number }>(
          { ...scope, $text: { $search: textQuery(trimmed, hybrid) } },
          { projection: { ...projection, score: { $meta: 'textScore' } } },
        )
        .sort({ score: { $meta: 'textScore' } })
        .limit(PLAYBOOK_LIMIT)
        .toArray(),
  })
  const exact = await exactErrorMatches(teamId, trimmed, viewer, projection, PLAYBOOK_LIMIT)

  return exactFirst(exact, docs, PLAYBOOK_LIMIT).map((d) => ({
    memoryId: d._id.toHexString(),
    title: d.gene.title,
    triggerSignals: d.gene.triggerSignals,
    status: d.status,
    score: d.score ?? 0,
    matchText: [
      ...(d.capsules ?? []).flatMap((c) => [c.problem, c.rootCause ?? '']),
      d.searchText ?? '',
    ].join(' '),
  }))
}

// ── Rung 0.5: relevance clock (ADR-0008) ────────────────────────────────
// Persist that a memory was actually loaded. Deliberately NOT touching
// updatedAt: index ordering and the cached prompt must never churn on reads.
// Callers fire-and-forget — a lost bump is noise, a blocked turn is not.

export async function recordMemoryFetches(memoryIds: ObjectId[]): Promise<void> {
  if (memoryIds.length === 0) return
  const now = new Date()

  await agentMemories().updateMany(
    { _id: { $in: memoryIds }, ...LIVE_RECORD_FILTER },
    { $inc: { fetchCount: 1 }, $set: { lastFetchedAt: now } },
  )
}

export async function recordPlaybookFetch(teamId: string, memoryId: string): Promise<void> {
  if (!ObjectId.isValid(memoryId)) return
  await teamMemories().updateOne(
    { _id: new ObjectId(memoryId), teamId },
    { $inc: { fetchCount: 1 }, $set: { lastFetchedAt: new Date() } },
  )
}
