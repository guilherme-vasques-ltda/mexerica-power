// The Director's zero-token filter: which tasks the person can see changed since it last looked.
// Only code runs here. A wake with nothing new never reaches a model.
import { isBot } from '@/lib/agent/db/access'
import { attentionInputRequests } from '@/lib/agent/db/pending-decision'
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations } from '@/lib/agent/db/shared'
import { resolveConversationAccessList } from '@/lib/agent/devices/conversation-computer'
import { getActiveAgentRunsForSessions } from '@/lib/agent/run-store'

import { MAX_AGE_MS, MIN_IDLE_MS } from './autopilot-gate'
import { clip } from './history-parts'
import { towerRows } from './tower'

import type { DirectorFocus } from './director-policy'
import type { DirectorVerdict, SeenEntry } from './director-store'
import type { Scope } from './proposal-store'
import type { AgentConversation } from '@/lib/agent/db/shared'

const SCAN_LIMIT = 80
const SCAN_PAGES = 5
const TITLE_CHARS = 120

export type DirectorReason = 'decision' | 'failed' | 'blocked' | 'stalled' | 'finished'

export type DirectorItem = {
  sessionId: string
  title: string
  verdict: DirectorVerdict
  reason: DirectorReason
  /** When it last changed in a way the Director should see. */
  attentionAt: Date
  /** A private task of the person's own, the only kind whose text may reach a model. */
  ownPrivate: boolean
  questionId?: string
  askedAt?: number
  idleMinutes: number
  projectId?: string
}

export type DirectorGateDeps = {
  findVisible: (
    scope: Scope,
    since: Date,
    quietBefore: Date,
    focus: DirectorFocus,
  ) => Promise<AgentConversation[]>
  access: (rows: AgentConversation[], viewerId: string) => Promise<unknown[]>
  activeRuns: (rows: AgentConversation[]) => Promise<unknown[]>
}

/** The tasks the person sees in the control tower: their own and the ones they take part in. */
const audience = (scope: Scope) => ({
  teamId: scope.teamId,
  ...NOT_A_BOT,
  archivedAt: { $exists: false },
  [`memberArchivedAt.${scope.userId}`]: { $exists: false },
  $or: [{ userId: scope.userId }, { participantIds: scope.userId }],
  'metadata.source': { $ne: 'agent.berga' },
})

const involved = (row: AgentConversation, userId: string) =>
  row.userId === userId || Boolean(row.participantIds?.includes(userId))

/** Reads the tower's own pages, newest first, and keeps the person's quiet tasks in the window. */
async function liveFindVisible(scope: Scope, since: Date, quietBefore: Date, focus: DirectorFocus) {
  const found: AgentConversation[] = []
  let cursor: string | undefined

  for (let page = 0; page < SCAN_PAGES && found.length < SCAN_LIMIT; page++) {
    const { rows, nextCursor } = await towerRows(
      scope,
      cursor,
      false,
      focus.kind === 'all' ? undefined : focus,
    )

    found.push(
      ...rows.filter(
        (row) =>
          involved(row, scope.userId) &&
          row.lastActiveAt >= since &&
          row.lastActiveAt <= quietBefore,
      ),
    )
    const oldest = rows.at(-1)?.lastActiveAt

    if (!nextCursor || !oldest || oldest < since) break
    cursor = nextCursor
  }

  return found.slice(0, SCAN_LIMIT)
}

export const defaultDirectorGateDeps: DirectorGateDeps = {
  findVisible: liveFindVisible,
  access: (rows, viewerId) => resolveConversationAccessList(rows, viewerId),
  activeRuns: (rows) => getActiveAgentRunsForSessions(rows),
}

/**
 * Which of these tasks the person may still open now. A summary or a log line is read again
 * through this, so a task they left, lost access to or archived drops out of what they see.
 */
export async function stillVisible(
  scope: Scope,
  sessionIds: readonly string[],
): Promise<Set<string>> {
  if (!sessionIds.length) return new Set()
  const rows = await agentConversations()
    .find({ ...audience(scope), sessionId: { $in: [...new Set(sessionIds)] } })
    .toArray()
  const access = await resolveConversationAccessList(rows, scope.userId)

  return new Set(
    rows.filter((row, i) => !isBot(row) && Boolean(access[i])).map((row) => row.sessionId),
  )
}

const RANK: Record<DirectorReason, number> = {
  decision: 0,
  failed: 1,
  blocked: 2,
  stalled: 3,
  finished: 4,
}

/** Same shape the stalled-task check accepts; the check itself still verifies it again live. */
const ownPrivateShape = (row: AgentConversation, userId: string) =>
  row.userId === userId &&
  row.metadata?.source === 'app' &&
  row.generalAccess === 'none' &&
  !row.participantIds?.length &&
  !row.kind &&
  !row.parentSessionId &&
  !row.delegation

function reportReason(status: string | undefined): DirectorReason {
  if (status === 'failed' || status === 'blocked') return status
  if (status === 'done' || status === 'ready') return 'finished'

  return 'stalled'
}

export function classifyRow(row: AgentConversation, userId: string, now: Date): DirectorItem {
  const owned = row.userId === userId
  // Only the owner answers a task's questions, as in the control tower.
  const question = owned
    ? attentionInputRequests(row).find((q) => !q.snoozedUntil || q.snoozedUntil <= now)
    : undefined
  const report = row.taskReport
  const reason: DirectorReason = question ? 'decision' : reportReason(report?.status)
  const times = [row.lastActiveAt.getTime(), report?.at.getTime() ?? 0]

  if (question) times.push(new Date(question.askedAt).getTime())

  return {
    sessionId: row.sessionId,
    title: clip(row.title || 'Untitled', TITLE_CHARS),
    verdict: reason === 'finished' ? 'finished' : 'needs_you',
    reason,
    attentionAt: new Date(Math.max(...times)),
    ...(question ? { questionId: question.id, askedAt: new Date(question.askedAt).getTime() } : {}),
    ownPrivate: (reason === 'stalled' || reason === 'failed') && ownPrivateShape(row, userId),
    idleMinutes: Math.max(0, Math.floor((now.getTime() - row.lastActiveAt.getTime()) / 60_000)),
    ...(row.mexericaProjectId ? { projectId: row.mexericaProjectId } : {}),
  }
}

export function inFocus(row: AgentConversation, focus: DirectorFocus): boolean {
  if (focus.kind === 'pinned') return focus.sessionIds.includes(row.sessionId)
  if (focus.kind === 'projects')
    return Boolean(row.mexericaProjectId && focus.projectIds.includes(row.mexericaProjectId))

  return true
}

export function isNew(item: DirectorItem, seen: ReadonlyMap<string, SeenEntry>): boolean {
  const last = seen.get(item.sessionId)

  if (!last || (last.reason && last.reason !== item.reason)) return true
  if (last.questionId && item.questionId)
    return last.questionId !== item.questionId || last.askedAt !== item.askedAt

  return last.at < item.attentionAt
}

export type GateResult = { looked: number; fresh: DirectorItem[] }

/** Lists the visible, quiet, accessible tasks in focus and keeps the ones that changed. */
export async function directorCandidates(
  scope: Scope,
  input: { now: Date; focus: DirectorFocus; seen: readonly SeenEntry[]; sweep: boolean },
  deps: DirectorGateDeps = defaultDirectorGateDeps,
): Promise<GateResult> {
  const { now } = input
  const rows = (
    await deps.findVisible(
      scope,
      new Date(now.getTime() - MAX_AGE_MS),
      new Date(now.getTime() - MIN_IDLE_MS),
      input.focus,
    )
  ).filter((row) => !isBot(row) && inFocus(row, input.focus))

  if (!rows.length) return { looked: 0, fresh: [] }
  const [access, runs] = await Promise.all([deps.access(rows, scope.userId), deps.activeRuns(rows)])
  const visible = rows.filter((_, i) => Boolean(access[i]) && !runs[i])
  const seen = new Map(input.seen.map((entry) => [entry.sessionId, entry]))
  const items = visible.map((row) => classifyRow(row, scope.userId, now))
  const fresh = input.sweep ? items : items.filter((item) => isNew(item, seen))

  fresh.sort(
    (a, b) => RANK[a.reason] - RANK[b.reason] || b.attentionAt.getTime() - a.attentionAt.getTime(),
  )

  return { looked: visible.length, fresh }
}
