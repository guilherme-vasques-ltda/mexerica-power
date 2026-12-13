// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { localQueues, pendingKey, tryRedis } from '@/lib/agent/pending-messages'
import { conversationTurnInFlight } from '@/lib/agent/run-admission'
import { getActiveAgentRunsForSessions } from '@/lib/agent/run-store/active-runs'

import { externalLinks, privateAppTask } from '../internal-audience'

import { autopilotProposalId, existingAutopilotIds } from './autopilot-store'
import { clip, messageText, record } from './history-parts'

import type { Scope } from './proposal-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'
import type { UIMessage } from 'ai'

export const MIN_IDLE_MS = 3 * 60_000
export const MAX_AGE_MS = 7 * 24 * 60 * 60_000
export const MAX_CANDIDATES = 3
const SCAN_LIMIT = 40
const EXCERPT_MESSAGES = 6
const EXCERPT_CHARS = 500
const TITLE_CHARS = 120

export type ExcerptLine = { role: 'user' | 'assistant'; text: string }

export type DiagnosticCandidate = {
  sessionId: string
  taskTitle: string
  lastHumanMessageId: string
  idleMinutes: number
  interrupted: boolean
  interruptedReason?: string
  excerpt: ExcerptLine[]
}

export type GateDeps = {
  now: () => Date
  externalLinks: (ids: string[]) => Promise<Set<string>>
  hasFullAccess: (sessionId: string, userId: string) => Promise<boolean>
  activeRuns: (rows: { userId: string; sessionId: string }[]) => Promise<boolean[]>
  hasQueued: (userId: string, sessionId: string) => Promise<boolean>
  readRecentMessages: (userId: string, sessionId: string) => Promise<AgentMessage[]>
  existingIds: (scope: Scope, ids: string[], now: Date) => Promise<Set<string>>
}

async function liveActiveRuns(rows: { userId: string; sessionId: string }[]): Promise<boolean[]> {
  if (!rows.length) return []
  const local = rows.map((row) => conversationTurnInFlight(row.sessionId))

  if (!config.redis.enabled) return local
  try {
    const shared = await getActiveAgentRunsForSessions(rows)

    return rows.map((_, i) => local[i] === true || shared[i] !== null)
  } catch {
    // Uncertain shared-run state fails closed so busy sessions are never inspected.
    return rows.map(() => true)
  }
}

async function liveHasQueued(userId: string, sessionId: string): Promise<boolean> {
  const key = pendingKey(userId, sessionId)

  if ((localQueues.get(key)?.length ?? 0) > 0) return true
  if (!config.redis.enabled) return false
  const length = await tryRedis((client) => client.llen(key))

  // A failed Redis read is treated as busy rather than assuming the queue is empty.
  return length === null || length > 0
}

async function liveRecentMessages(userId: string, sessionId: string): Promise<AgentMessage[]> {
  const docs = await agentMessages()
    .find({ sessionId, userId })
    .sort({ index: -1 })
    .limit(EXCERPT_MESSAGES)
    .toArray()

  return docs.reverse()
}

export const defaultGateDeps: GateDeps = {
  now: () => new Date(),
  externalLinks,
  hasFullAccess: getSessionBypass,
  activeRuns: liveActiveRuns,
  hasQueued: liveHasQueued,
  readRecentMessages: liveRecentMessages,
  existingIds: existingAutopilotIds,
}

type InterruptionState = { cancelled: boolean; interrupted: boolean; reason?: string }

export function inspectInterruption(parts: unknown[]): InterruptionState {
  for (let i = parts.length - 1; i >= 0; i--) {
    const part = record(parts[i])

    if (part?.type !== 'turn-interrupted') continue
    const reason = typeof part.reason === 'string' ? part.reason : ''

    if (reason === 'cancelled') return { cancelled: true, interrupted: false }

    return {
      cancelled: false,
      interrupted: true,
      ...(reason ? { reason: clip(reason, 80) } : {}),
    }
  }

  return { cancelled: false, interrupted: false }
}

/** Sanitized plain-text excerpt from recent messages; omits raw tool calls and files. */
export function buildExcerpt(
  messages: AgentMessage[],
): { lastHumanMessageId: string; interruption: InterruptionState; excerpt: ExcerptLine[] } | null {
  const last = messages.at(-1)

  if (last?.role !== 'assistant') return null
  const interruption = inspectInterruption(last.parts)

  if (interruption.cancelled) return null
  const lastHuman = [...messages].reverse().find((message) => message.role === 'user')

  if (!lastHuman?.messageId) return null
  const excerpt: ExcerptLine[] = []

  for (const message of messages) {
    const plain = clip(
      messageText({
        id: message.messageId,
        role: message.role,
        parts: message.parts,
      } as UIMessage),
      EXCERPT_CHARS,
    )

    if (plain) excerpt.push({ role: message.role, text: plain })
    else if (message === last && interruption.interrupted) {
      excerpt.push({
        role: 'assistant',
        text: interruption.reason
          ? `[Turn interrupted: ${interruption.reason}]`
          : '[Turn interrupted]',
      })
    }
  }

  if (!excerpt.length) return null

  return { lastHumanMessageId: lastHuman.messageId, interruption, excerpt }
}

export function isBaseEligible(row: AgentConversation, scope: Scope, links: Set<string>): boolean {
  if (!privateAppTask(row, { ...scope, sessionId: row.sessionId }, links)) return false
  if (openInputRequests(row).length > 0) return false
  if ((row.waitingAnswers?.length ?? 0) > 0) return false
  if (row.taskReport?.status === 'done') return false

  return true
}

/** Deterministic zero-token filter for private standalone tasks that look stalled. */
export async function selectDiagnosticCandidates(
  scope: Scope,
  overrides: Partial<GateDeps> = {},
): Promise<DiagnosticCandidate[]> {
  const deps: GateDeps = { ...defaultGateDeps, ...overrides }
  const now = deps.now()
  const since = new Date(now.getTime() - MAX_AGE_MS)
  const quietBefore = new Date(now.getTime() - MIN_IDLE_MS)
  const rows = await agentConversations()
    .find({
      teamId: scope.teamId,
      userId: scope.userId,
      ...NOT_A_BOT,
      archivedAt: { $exists: false },
      kind: { $exists: false },
      parentSessionId: { $exists: false },
      delegation: { $exists: false },
      'metadata.source': 'app',
      generalAccess: 'none',
      lastActiveAt: { $gte: since, $lte: quietBefore },
    })
    .sort({ lastActiveAt: -1 })
    .limit(SCAN_LIMIT)
    .toArray()

  if (!rows.length) return []
  const links = await deps.externalLinks(rows.map((row) => row.sessionId))
  const privates = rows.filter((row) => isBaseEligible(row, scope, links))

  if (!privates.length) return []
  const busy = await deps.activeRuns(
    privates.map((row) => ({ userId: scope.userId, sessionId: row.sessionId })),
  )
  const built: DiagnosticCandidate[] = []

  for (let i = 0; i < privates.length; i++) {
    const row = privates[i]

    if (!row || busy[i]) continue
    if (await deps.hasFullAccess(row.sessionId, scope.userId)) continue
    if (await deps.hasQueued(scope.userId, row.sessionId)) continue
    const messages = await deps.readRecentMessages(scope.userId, row.sessionId)
    const parsed = buildExcerpt(messages)

    if (!parsed) continue
    built.push({
      sessionId: row.sessionId,
      taskTitle: clip(row.title || 'Untitled', TITLE_CHARS),
      lastHumanMessageId: parsed.lastHumanMessageId,
      idleMinutes: Math.max(1, Math.floor((now.getTime() - row.lastActiveAt.getTime()) / 60_000)),
      interrupted: parsed.interruption.interrupted,
      ...(parsed.interruption.reason ? { interruptedReason: parsed.interruption.reason } : {}),
      excerpt: parsed.excerpt,
    })
  }

  if (!built.length) return []
  const ids = built.map((item) =>
    autopilotProposalId(scope, item.sessionId, item.lastHumanMessageId),
  )
  const already = await deps.existingIds(scope, ids, now)
  const fresh = built.filter((_, i) => {
    const id = ids[i]

    return id !== undefined && !already.has(id)
  })

  fresh.sort((a, b) => Number(b.interrupted) - Number(a.interrupted))

  return fresh.slice(0, MAX_CANDIDATES)
}

/** Re-checks stored open proposals against live session state so stale cards disappear cleanly. */
export async function findStaleProposalIds(
  scope: Scope,
  docs: { _id: string; sessionId: string; lastHumanMessageId: string }[],
  overrides: Partial<GateDeps> = {},
): Promise<string[]> {
  if (!docs.length) return []
  const deps: GateDeps = { ...defaultGateDeps, ...overrides }
  const sessionIds = [...new Set(docs.map((doc) => doc.sessionId))]
  const rows = await agentConversations()
    .find({ teamId: scope.teamId, userId: scope.userId, sessionId: { $in: sessionIds } })
    .toArray()
  const byId = new Map(rows.map((row) => [row.sessionId, row]))
  const links = await deps.externalLinks(sessionIds)
  const busy = await deps.activeRuns(
    sessionIds.map((sessionId) => ({ userId: scope.userId, sessionId })),
  )
  const busyById = new Map(sessionIds.map((sessionId, i) => [sessionId, Boolean(busy[i])]))
  const stale: string[] = []

  for (const doc of docs) {
    const row = byId.get(doc.sessionId)

    if (!row || !isBaseEligible(row, scope, links) || busyById.get(doc.sessionId)) {
      stale.push(doc._id)
      continue
    }
    if (await deps.hasFullAccess(doc.sessionId, scope.userId)) {
      stale.push(doc._id)
      continue
    }
    if (await deps.hasQueued(scope.userId, doc.sessionId)) {
      stale.push(doc._id)
      continue
    }
    const messages = await deps.readRecentMessages(scope.userId, doc.sessionId)
    const parsed = buildExcerpt(messages)

    if (!parsed?.lastHumanMessageId || parsed.lastHumanMessageId !== doc.lastHumanMessageId)
      stale.push(doc._id)
  }

  return stale
}
