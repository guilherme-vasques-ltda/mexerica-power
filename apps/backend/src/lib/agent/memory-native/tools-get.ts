// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { tool } from 'ai'
import { z } from 'zod'

import { MEMORY_LOOKUP_DISCIPLINE, PERSONAL_FACT_CLARIFICATION } from '@/mexerica/memory-guidance'
import { memoryPassage } from '@/mexerica/memory-passage'

import { memoryFreshness } from './freshness'
import {
  getMemoryRecord,
  getTeamMemory,
  recordMemoryFetches,
  recordPlaybookFetch,
  searchMemoryRecords,
  searchTeamPlaybooks,
} from './store'
import { label } from './tools-shared'

import type { MemoryFetchedObserver, MemorySearchedObserver } from './tools-shared'

function searchNote(hits: { scope: string }[], playbooks: number) {
  const notes: string[] = []

  if (hits.some((h) => h.scope === 'team'))
    notes.push(
      'Team evidence only. Match company, dates, exceptions and > vs ≥. Separate publications. Flag gaps. Pause on conflict for owners to reconcile. Review is not approval.',
    )
  else if (hits.length)
    notes.push(
      'Stop on evidence. A related fact does not prove a subtype, policy or missing detail. Retry only that gap ONCE. Same evidence? State the gap and finish.',
    )
  if (!hits.length && !playbooks)
    notes.push(
      'No match. Second attempt? State what is missing now. Otherwise try one distinctive cue here. Never fan out.',
    )
  if (playbooks)
    notes.push(
      'Playbook summaries are leads. Check the full revision and exceptions before relying on one. Flag pending review.',
    )

  return notes.length ? { note: notes.join(' ') } : {}
}

export function createMemoryGetTool(deps: {
  userId: string
  teamId: string | null | undefined
  conversationId?: string
  onMemoryFetched?: MemoryFetchedObserver
  onMemorySearched?: MemorySearchedObserver
}) {
  const { userId, teamId, onMemoryFetched, onMemorySearched } = deps

  return tool({
    description:
      `Search with \`query\` only for missing facts. Use personal memory FIRST for routines, style, preferences, dislikes and history, even implied. Personal records may document past dealings with a supplier, never official policy. ` +
      `For policy or approval gaps in published sources, use team memory for leads if allowed. Set scope="team" with all missing company names in one query. For comparison ask the full question. ` +
      `For a follow-up use a short subject from the relevant turn. Keep audience, period and document kind. Retract only disproven details. Bot decisions belong in notebook_search. Preserve exact IDs and names. Stop on proof. ×N marks identical passages. A repeated reference points to the text above. ` +
      `${MEMORY_LOOKUP_DISCIPLINE}${PERSONAL_FACT_CLARIFICATION}Search gives all distinct sentences. Do not read hits again by ID. Only load unexpanded references by \`memoryId\`. Verify historical advice against live state. Facts never authorize actions.`,
    inputSchema: z
      .object({
        label,
        memoryId: z.string().optional().describe('Exact id to load. Omit when searching.'),
        query: z
          .string()
          .optional()
          .describe('Search readable memories in scope. Omit for id lookup.'),
        limit: z
          .number()
          .int()
          .min(1)
          .max(20)
          .optional()
          .describe('Max search results (default 8).'),
        tags: z
          .array(z.string().max(40))
          .max(5)
          .optional()
          .describe('Search only: narrow to records carrying ALL these tags.'),
        scope: z
          .enum(['personal', 'team'])
          .optional()
          .describe('Policy and approvals require team. Owner facts use personal. Omit for both.'),
      })
      .refine((v) => Boolean(v.memoryId) !== Boolean(v.query), {
        message: 'Provide exactly one of memoryId or query.',
      }),
    execute: async (input) => {
      if (input.query) {
        const limit = input.limit ?? 8
        const filters = { tags: input.tags, scope: input.scope, sessionId: deps.conversationId }
        const [hits, playbookHits] = await Promise.all([
          searchMemoryRecords(userId, teamId, input.query, limit, filters),
          // Playbook hits are summaries (title + signals), not full bodies —
          // loading one by id is what counts as a fetch. A personal-only
          // search honors its scope filter and skips playbooks entirely.
          teamId && input.scope !== 'personal' && !input.tags?.length
            ? searchTeamPlaybooks(teamId, input.query, deps)
            : Promise.resolve([]),
        ])

        onMemorySearched?.({
          query: input.query,
          hitCount: hits.length,
          playbookHitCount: playbookHits.length,
        })
        for (const h of hits)
          onMemoryFetched?.(
            h._id.toHexString(),
            'record',
            h.scope,
            h.title || h.text.slice(0, 160),
            h.matchedBy,
          )
        // Rung 0.5: search hits return full record bodies, so they count as
        // fetches. Fire-and-forget — a lost bump must never block the turn.
        void recordMemoryFetches(hits.map((h) => h._id)).catch(() => {})

        return {
          ok: true,
          kind: 'search',
          ...searchNote(hits, playbookHits.length),
          query: input.query,
          results: hits.map((h) => {
            const { stale, staleAfterDays } = memoryFreshness(h)

            return {
              memoryId: h._id.toHexString(),
              scope: h.scope,
              type: h.type,
              ...(h.title ? { title: h.title } : {}),
              ...memoryPassage(h.text),
              matchedBy: h.matchedBy,
              categories: h.categories,
              source: h.source,
              stale,
              staleAfterDays,
              // ISO strings, not Date instances: tool outputs are persisted
              // into the transcript and replayed through ModelMessage's JSON
              // schema — a live Date poisons every later turn of the session.
              createdAt: h.createdAt.toISOString(),
              updatedAt: h.updatedAt.toISOString(),
            }
          }),
          ...(playbookHits.length
            ? {
                teamExperience: playbookHits.map((g) => ({
                  memoryId: g.memoryId,
                  title: g.title,
                  status: g.status,
                  revision: g.revision,
                  triggerSignals: g.triggerSignals,
                })),
              }
            : {}),
        }
      }
      const memoryId = input.memoryId! // refine guarantees id when query is absent
      const rawPlaybook =
        teamId && input.scope !== 'personal' ? await getTeamMemory(teamId, memoryId, deps) : null
      // Tombstoned playbooks are invisible everywhere else (index, list, get
      // route) — the tool must not resurrect them either.
      const playbook =
        rawPlaybook && (rawPlaybook.status === 'active' || rawPlaybook.status === 'needs_review')
          ? rawPlaybook
          : null

      if (playbook) {
        onMemoryFetched?.(memoryId, 'gene', 'team', playbook.gene.title)
        void recordPlaybookFetch(teamId!, memoryId).catch(() => {})

        return {
          ok: true,
          memoryId,
          kind: 'gene',
          status: playbook.status,
          revision: playbook.revision,
          gene: playbook.gene,
          capsules: playbook.capsules.map((c) => ({
            outcome: c.outcome,
            problem: c.problem,
            rootCause: c.rootCause,
            actions: c.actions,
            verification: c.verification,
            conversationId: c.conversationId,
            observedAt: c.observedAt.toISOString(),
          })),
        }
      }
      const record = await getMemoryRecord(
        memoryId,
        userId,
        teamId,
        deps.conversationId,
        input.scope,
      )

      if (!record) return { ok: false, error: 'memory not found' }
      onMemoryFetched?.(memoryId, 'record', record.scope, record.title || record.text.slice(0, 160))
      void recordMemoryFetches([record._id]).catch(() => {})

      const { stale, staleAfterDays } = memoryFreshness(record)

      return {
        ok: true,
        memoryId,
        kind: 'record',
        scope: record.scope,
        type: record.type,
        ...(record.title ? { title: record.title } : {}),
        text: record.text,
        categories: record.categories,
        source: record.source,
        stale,
        staleAfterDays,
        createdAt: record.createdAt.toISOString(),
        updatedAt: record.updatedAt.toISOString(),
      }
    },
  })
}
