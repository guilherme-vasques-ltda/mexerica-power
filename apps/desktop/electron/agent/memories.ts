// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { callJson } from './http'

import type {
  AgentMemoryIngestEventPage,
  AgentMemoryItem,
  AgentMemoryPage,
  AgentMemoryScope,
  AgentMemoryScorecard,
} from '../../src/api/agent-audit-types.ts'

export type { AgentMemoryScope } from '../../src/api/agent-audit-types.ts'

export async function listMemories(
  cursor?: string,
  limit?: number,
  teamId?: string,
  scope: AgentMemoryScope = 'personal',
  state?: 'live' | 'removed',
  freshness?: 'stale' | 'soon',
): Promise<AgentMemoryPage> {
  const params = new URLSearchParams()

  if (cursor) params.set('cursor', cursor)
  if (limit) params.set('limit', String(limit))
  if (teamId) params.set('teamId', teamId)
  params.set('scope', scope)
  if (state === 'removed') params.set('state', 'removed')
  if (freshness === 'stale' || freshness === 'soon') params.set('freshness', freshness)
  const q = params.toString() ? `?${String(params)}` : ''

  return callJson<AgentMemoryPage>('GET', `/agent/memories${q}`)
}

export async function restoreMemory(
  memoryId: string,
  teamId?: string,
  scope: AgentMemoryScope = 'personal',
): Promise<void> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  params.set('scope', scope)
  const q = params.toString() ? `?${String(params)}` : ''

  await callJson<{ ok: boolean }>(
    'POST',
    `/agent/memories/${encodeURIComponent(memoryId)}/restore${q}`,
  )
}

export async function getMemory(
  memoryId: string,
  teamId?: string,
  scope: AgentMemoryScope = 'personal',
): Promise<AgentMemoryItem> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  params.set('scope', scope)
  const q = params.toString() ? `?${String(params)}` : ''

  return callJson<AgentMemoryItem>('GET', `/agent/memories/${encodeURIComponent(memoryId)}${q}`)
}

export async function getMemoryIngestEvent(
  sessionId: string,
  teamId?: string,
  eventId?: string,
): Promise<AgentMemoryIngestEventPage> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  if (eventId) params.set('eventId', eventId)
  const q = params.toString() ? `?${String(params)}` : ''

  return callJson<AgentMemoryIngestEventPage>(
    'GET',
    `/agent/memories/ingest/${encodeURIComponent(sessionId)}${q}`,
  )
}

export type MemoryAttributionRow = {
  memoryId: string
  tier: 'recalled' | 'fetched' | 'considered' | 'applied' | 'not_applicable'
  turnKey: string
}

// Track A: per-turn attribution tiers for the provenance ribbon's badges.
// Fetched lazily — the judge lands after the SSE stream closes.
export async function getMemoryAttribution(
  sessionId: string,
  teamId?: string,
  turnKey?: string,
): Promise<{ rows: MemoryAttributionRow[] }> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  if (turnKey) params.set('turnKey', turnKey)
  const q = params.toString() ? `?${String(params)}` : ''

  return callJson<{ rows: MemoryAttributionRow[] }>(
    'GET',
    `/agent/memories/attribution/${encodeURIComponent(sessionId)}${q}`,
  )
}

// Track A 2.3: pool health + per-memory retention for the Memories view.
export async function getMemoryScorecard(
  teamId?: string,
  ids?: string[],
): Promise<AgentMemoryScorecard> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  if (ids?.length) params.set('ids', ids.slice(0, 100).join(','))
  const q = params.toString() ? `?${String(params)}` : ''

  return callJson<AgentMemoryScorecard>('GET', `/agent/memories/scorecard${q}`)
}

export async function deleteMemory(
  memoryId: string,
  teamId?: string,
  scope: AgentMemoryScope = 'personal',
  reason?: string,
): Promise<void> {
  const params = new URLSearchParams()

  if (teamId) params.set('teamId', teamId)
  params.set('scope', scope)
  const q = params.toString() ? `?${String(params)}` : ''

  // Reason rides the JSON body, never the URL — free-form human text must
  // not end up in access logs / proxies / tunnel logs.
  await callJson<{ ok: boolean }>(
    'DELETE',
    `/agent/memories/${encodeURIComponent(memoryId)}${q}`,
    reason?.trim() ? { reason: reason.trim() } : undefined,
  )
}
