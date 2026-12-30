import { isToolApproval } from '../../lib/runtimeExecution.ts'

import { pausedStepCount, requestNeedsYou } from './request-status.ts'

import type { BergaRequest, TowerItem, TowerPage, TowerStatus } from './contract.ts'
import type { RuntimeExecution } from '../../lib/runtimeExecution.ts'

export { pausedStepCount, requestNeedsYou }

/** The list's groups, top to bottom: what needs the person, then trouble, then the rest. */
export const GROUP_ORDER: readonly TowerStatus[] = [
  'attention',
  'blocked',
  'failed',
  'ready',
  'working',
  'waiting',
  'unknown',
  'done',
]

export type TowerTab = 'all' | 'needs' | 'active' | 'blocked' | 'done'

const TAB_STATUSES: Record<Exclude<TowerTab, 'all'>, readonly TowerStatus[]> = {
  needs: ['attention', 'ready'],
  active: ['working', 'waiting', 'unknown'],
  blocked: ['blocked', 'failed'],
  done: ['done'],
}

export const TOWER_TABS: readonly TowerTab[] = ['all', 'needs', 'active', 'blocked', 'done']

export type TowerRow = TowerItem & { live: TowerStatus; inbox?: boolean }

/** Every loaded page's items once each, newest page first, and the rest from the first page. */
export function mergePages(pages: readonly TowerPage[]): TowerPage | undefined {
  if (pages.length === 0) return undefined
  const [first] = pages
  const seen = new Set<string>()
  const items: TowerItem[] = []

  for (const page of pages)
    for (const item of page.items) {
      if (seen.has(item.sessionId)) continue
      seen.add(item.sessionId)
      items.push(item)
    }

  // A grouped step's report is only available from a currently visible, owned Task.
  const reports = new Map(
    items
      .filter((item) => item.owned && item.summary)
      .map((item) => [item.sessionId, item.summary]),
  )
  const requests = first.requests.map((request) => ({
    ...request,
    steps: request.steps.map((step) => {
      const summary = step.sessionId && reports.get(step.sessionId)

      return summary ? { ...step, summary } : step
    }),
  }))

  return { ...first, items, requests, nextCursor: pages.at(-1)?.nextCursor ?? null }
}

/** Sessions a request already lists as its steps; they show under it, not again on their own. */
export function stepSessions(requests: readonly BergaRequest[]): Set<string> {
  return new Set(requests.flatMap((request) => request.steps.flatMap((s) => s.sessionId ?? [])))
}

const FINAL_STATUSES = new Set<TowerStatus>(['done', 'failed', 'blocked'])
const hasApproval = (runtime?: RuntimeExecution) => runtime?.requests?.some(isToolApproval)

/**
 * The state to show: the server's, corrected only by what this Desktop knows for sure. A
 * question open in the Inbox makes it "needs you"; a running turn makes a quiet one "working". A
 * lost connection never turns work into "done": it becomes "status to confirm".
 */
export function liveStatus(
  item: TowerItem,
  runtime: RuntimeExecution | undefined,
  waitingOnYou: ReadonlySet<string>,
): TowerStatus {
  if (item.status === 'attention' || waitingOnYou.has(item.sessionId)) return 'attention'
  if (item.owned && hasApproval(runtime)) return 'attention'
  if (FINAL_STATUSES.has(item.status)) return item.status
  const running = runtime?.state === 'active' && runtime.phase !== 'resume_disconnected'

  if (running) return 'working'
  if (
    item.status === 'working' &&
    (runtime?.state === 'disconnected' || runtime?.state === 'interrupted')
  )
    return 'unknown'

  return item.status
}

export function towerRows(
  items: readonly TowerItem[],
  requests: readonly BergaRequest[],
  runtimes: ReadonlyMap<string, RuntimeExecution>,
  waitingOnYou: ReadonlySet<string>,
): TowerRow[] {
  const steps = stepSessions(requests)

  return items
    .filter((item) => !steps.has(item.sessionId))
    .map((item) => ({
      ...item,
      inbox: waitingOnYou.has(item.sessionId),
      live: liveStatus(item, runtimes.get(item.sessionId), waitingOnYou),
    }))
}

// A grouped Task is never rendered as a second row. Its pending approval must still
// surface on the request itself, even before its page of native Tasks is loaded.
export function withRequestAttention(
  page: TowerPage | undefined,
  runtimes: ReadonlyMap<string, RuntimeExecution>,
  inbox: ReadonlySet<string>,
): TowerPage | undefined {
  if (!page) return undefined
  const waiting = new Set(inbox)

  for (const item of page.items)
    if (item.owned && item.status === 'attention') waiting.add(item.sessionId)
  const requests = page.requests.map((request) => annotateRequestAttention(request, runtimes, waiting))

  return { ...page, requests }
}

export function annotateRequestAttention(
  request: BergaRequest,
  runtimes: ReadonlyMap<string, RuntimeExecution>,
  waiting: ReadonlySet<string>,
): BergaRequest {
  if (!request.canStop) return request
  const steps = request.steps.map((step) => {
    const id = step.sessionId

    if (!id || !(waiting.has(id) || hasApproval(runtimes.get(id)))) return step

    return { ...step, status: 'attention' }
  })

  return steps.some((step) => step.status === 'attention')
    ? { ...request, status: 'attention', steps }
    : request
}

export type TowerFilter = {
  tab: TowerTab
  query: string
  botId: string
  source: '' | 'bot' | 'task' | 'request'
}

export const EMPTY_FILTER: TowerFilter = { tab: 'all', query: '', botId: '', source: '' }

const fold = (value: string) =>
  value
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()

function matches(row: TowerRow, filter: TowerFilter, query: string): boolean {
  if (filter.botId && row.botId !== filter.botId) return false
  if (filter.source && row.source !== filter.source) return false
  if (!query) return true

  return [row.title, row.botName, row.summary, row.sessionId]
    .filter((field): field is string => Boolean(field))
    .some((field) => fold(field).includes(query))
}

export function requestPaused(request: BergaRequest) {
  return request.pause?.state === 'paused' && requestDisplayStatus(request) !== 'attention'
}

/** The request's state on screen: a paused failure reads as attention, never as a real failure. */
export function requestDisplayStatus(request: BergaRequest): TowerStatus {
  return requestNeedsYou(request) ? 'attention' : towerStatusOf(request.status)
}

export function inTab(status: TowerStatus, tab: TowerTab): boolean {
  return tab === 'all' || TAB_STATUSES[tab].includes(status)
}

/** Rows the search, Bot and origin filters keep, before the tab picks a state. */
export function filtered(rows: readonly TowerRow[], filter: TowerFilter): TowerRow[] {
  const query = fold(filter.query.trim())

  return rows.filter((row) => matches(row, filter, query))
}

export function tabCounts(
  rows: readonly TowerRow[],
  requests: readonly BergaRequest[] = [],
): Record<TowerTab, number> {
  const counts: Record<TowerTab, number> = {
    all: rows.length + requests.length,
    needs: 0,
    active: 0,
    blocked: 0,
    done: 0,
  }

  const statuses = [
    ...rows.map((row) => row.live),
    ...requests.filter((request) => !requestPaused(request)).map(requestDisplayStatus),
  ]

  for (const status of statuses)
    for (const tab of TOWER_TABS) if (tab !== 'all' && inTab(status, tab)) counts[tab] += 1

  return counts
}

export function grouped(rows: readonly TowerRow[], tab: TowerTab) {
  return GROUP_ORDER.filter((status) => inTab(status, tab))
    .map((status) => ({
      status,
      rows: rows
        .filter((row) => row.live === status)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt)),
    }))
    .filter((group) => group.rows.length > 0)
}

const SYNONYMS: Record<string, TowerStatus> = {
  running: 'working',
  queued: 'waiting',
  pending: 'waiting',
  delivered: 'done',
  completed: 'done',
  stopped: 'failed',
  cancelled: 'failed',
  canceled: 'failed',
}

/** A request's free-form state read as one of the tower's, for the tabs. */
export function towerStatusOf(status: string): TowerStatus {
  return (GROUP_ORDER as readonly string[]).includes(status)
    ? (status as TowerStatus)
    : (SYNONYMS[status] ?? 'unknown')
}

const FINISHED = new Set(['done', 'delivered', 'completed', 'skipped', 'cancelled', 'canceled'])

/** A step closed as finished; a blocked, incomplete or handoff outcome never counts as concluded. */
export function isConcludedStep(step: BergaRequest['steps'][number]): boolean {
  return FINISHED.has(step.status) && (!step.outcome || step.outcome.kind === 'done')
}

/** How many of a request's steps finished, out of all. */
export function stepProgress(request: BergaRequest): { done: number; total: number } {
  return {
    done: request.steps.filter(isConcludedStep).length,
    total: request.steps.length,
  }
}

/** Requests the search finds, by title or any step's title. */
export function filteredRequests(requests: readonly BergaRequest[], filter: TowerFilter) {
  const query = fold(filter.query.trim())

  return requests.filter((request) => {
    if (filter.botId && !request.steps.some((step) => step.botId === filter.botId)) return false
    if (filter.source && filter.source !== 'request') return false
    if (!query) return true

    return [request.title, ...request.steps.map((step) => step.title)].some((field) =>
      fold(field).includes(query),
    )
  })
}

/**
 * What waits on the person's decision, from the server's page alone: proposals to confirm and
 * requests or Tasks it marks as needing them. Run states and the Inbox are left out, so the
 * sidebar can count without following them.
 */
export function pendingDecisions(page: TowerPage | undefined): number {
  if (!page) return 0
  const steps = stepSessions(page.requests)
  const items = page.items.filter(
    (item) => item.status === 'attention' && !steps.has(item.sessionId),
  )
  const requests = page.requests.filter((request) => requestDisplayStatus(request) === 'attention')

  return page.proposals.length + items.length + requests.length
}
