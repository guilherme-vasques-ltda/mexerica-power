// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { relevantToQuestion } from '@/mexerica/automatic-context'
import { preferSpecificFormat } from '@/mexerica/memory-attributes'
import { crowdedSearch } from '@/mexerica/memory-crowded-search'
import { implicitTerms } from '@/mexerica/memory-evidence'
import { searchHybrid } from '@/mexerica/memory-hybrid/search'
import {
  directQuestion,
  factQuery,
  focusedResults,
  personalQuestion,
  questionGroups,
  ticketMention,
} from '@/mexerica/memory-question'
import { comparisonPlan, comparisonRequest, singleTeamTopic } from '@/mexerica/team-comparison'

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
import type { Filter } from 'mongodb'

// Mongo interprets free text as OR. Avoid promoting rows
// solely because a common Portuguese or English function word matched.
const common = new Set(
  'a as o os de da das do dos em no na nos nas um uma e é para como que qual quais quem onde the a an is are what which where how of on in to'.split(
    ' ',
  ),
)

const PLAYBOOK_LIMIT = 5

function textQuery(query: string) {
  // Expand phrases such as “on call” before dropping individual function words.
  const expanded = expandSearchQuery(query)
  const words = expanded.split(/\s+/u).filter((word) => !common.has(word.toLowerCase()))

  return words.join(' ') || expanded
}

export function recordText(row: AgentMemoryRecord) {
  return row.title && row.title !== row.text ? [row.title, row.text].join(' ') : row.text
}

// ADR-0008 rung 1: keyword search over the full readable set.
export async function searchMemoryRecords(
  userId: string,
  teamId: string | null | undefined,
  query: string,
  limit = 8,
  // ADR-0008 rung 2: tags must all match; scope only narrows access.
  filters?: { tags?: string[]; scope?: 'personal' | 'team'; sessionId?: string },
): Promise<(AgentMemoryRecord & { score: number; matchedBy: MemoryMatch })[]> {
  const trimmed = factQuery(query)

  if (!trimmed) return []

  const collection = agentMemories()
  const ticket = ticketMention(trimmed)
  const { groups, extra } =
    filters?.scope === 'personal'
      ? personalQuestion(trimmed)
      : { groups: questionGroups(trimmed), extra: [] }
  const question = directQuestion(trimmed) && groups.length > 0
  const expanded = question ? [implicitTerms(trimmed, groups), ...extra].join(' ') : ''
  const accepts = question ? relevantToQuestion(trimmed, false, groups) : () => true

  const readScope = async (): Promise<Filter<AgentMemoryRecord>> => ({
    $and: [
      memoryRecordAccessFilter(userId, teamId),
      memorySessionAccessFilter(filters?.sessionId),
      ...(ticket ? [{ $or: [{ title: ticket.pattern }, { text: ticket.pattern }] }] : []),
      await availableTo(userId, teamId, filters?.sessionId),
    ],
    ...LIVE_RECORD_FILTER,
    ...(filters?.tags?.length ? { categories: { $all: filters.tags } } : {}),
    ...(filters?.scope ? { scope: filters.scope } : {}),
  })

  const single = filters?.scope === 'team' ? singleTeamTopic(trimmed) : undefined
  // Look past the output cutoff for comparisons, not for ordinary searches.
  const compare = filters?.scope === 'team' && comparisonRequest(trimmed)
  const window = compare && limit >= 2 ? limit + Math.min(limit, 8) : limit
  const keywords = textQuery(expanded ? [trimmed, expanded].join(' ') : trimmed)
  let recovered = false
  const matches = await searchHybrid<AgentMemoryRecord>({
    collection,
    viewer: JSON.stringify([teamId, userId]),
    query: trimmed,
    limit: window,
    fields: { text: 1, title: 1 },
    text: recordText,
    scope: readScope,
    lexical: async (scope) => {
      recovered = false
      const lookup = (filter: Filter<AgentMemoryRecord>, key: string) =>
        collection
          .find<AgentMemoryRecord & { score: number }>(
            { ...filter, $text: { $search: key } },
            { projection: { hybridVector: 0, score: { $meta: 'textScore' } } },
          )
          .sort({ score: { $meta: 'textScore' } })
          .limit(window)
          .toArray()
      const rows = await lookup(scope, single ? '"' + single.name + '" ' + keywords : keywords)

      if (filters?.scope !== 'personal' || ticket) return rows
      const retry = crowdedSearch(trimmed, groups, rows, window)

      if (!retry) return rows
      const extra = await lookup(await readScope(), textQuery(retry.keywords))
      const better = retry.answers(extra.filter((row) => accepts(recordText(row))))

      recovered = better.length > 0

      // Recheck visibility even when a weak retry leaves the original order.
      return recovered ? better : lookup(await readScope(), keywords)
    },
  })

  const comparison = compare ? comparisonPlan(trimmed, matches, recordText) : undefined
  let compared = comparison?.rows

  if (comparison?.rows.length) {
    // Only a saturated window can hide another rule below the cutoff.
    const lookup = matches.length === window && limit >= 2 ? comparison.lookup : undefined
    const extra = lookup
      ? await collection
          .find<AgentMemoryRecord & { score: number }>(
            {
              ...(await readScope()),
              $text: { $search: '"' + lookup.name + '" ' + textQuery(lookup.topic) },
            },
            { projection: { hybridVector: 0, score: { $meta: 'textScore' } } },
          )
          .sort({ score: { $meta: 'textScore' } })
          .limit(limit)
          .toArray()
      : []
    const byId = new Map(comparison.rows.map((row) => [String(row._id), row]))

    for (const row of extra) {
      if (!byId.has(String(row._id))) byId.set(String(row._id), { ...row, matchedBy: 'text' })
    }
    // Authorization, expiry and the record revision may change between reads.
    // Check by ID even if both sides came from the initial comparison window.
    const current = await collection
      .find(
        {
          $and: [
            await readScope(),
            {
              $or: [...byId.values()].map(({ _id, updatedAt, revision }) => ({
                _id,
                updatedAt,
                revision: revision ?? { $exists: false },
              })),
            },
          ],
        },
        { projection: { _id: 1 } },
      )
      .toArray()
    const visible = new Set(current.map((row) => String(row._id)))
    const verified = [...byId.values()].filter((row) => visible.has(String(row._id)))

    compared = (
      extra.length ? comparisonPlan(trimmed, verified, recordText)!.rows : verified
    ).slice(0, limit)
  }
  const selected =
    compared ??
    focusedResults(
      trimmed,
      matches.filter(
        (row) =>
          (!recovered || row.matchedBy !== 'meaning') &&
          accepts(recordText(row)) &&
          (!single || single.accepts(recordText(row))),
      ),
      recordText,
      groups,
    )

  const scoped =
    filters?.scope === 'personal' && !ticket
      ? preferSpecificFormat(trimmed, selected, recordText)
      : selected

  return scoped.map((row) => ({
    ...row,
    score: row.score ?? 0,
  }))
}

export type PlaybookSearchHit = {
  memoryId: string
  title: string
  triggerSignals: string[]
  status: PlaybookStatus
  revision: number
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
    lexical: (scope) =>
      collection
        .find<AgentTeamMemory & { score: number }>(
          { ...scope, $text: { $search: textQuery(trimmed) } },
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
    revision: d.revision,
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
