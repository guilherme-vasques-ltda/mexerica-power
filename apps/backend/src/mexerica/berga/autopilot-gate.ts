// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { openInputRequests } from '@/lib/agent/db/pending-decision'
import { NOT_A_BOT } from '@/lib/agent/db/read-state'
import { agentConversations, agentMessages } from '@/lib/agent/db/shared'
import { todoNeedsLogin } from '@/lib/agent/todos'

import { externalLinks, privateAppTask } from '../internal-audience'

import { buildExcerpt } from './autopilot-excerpt'
import { inspectActiveRuns, inspectQueueState } from './autopilot-live-state'
import { liveOwnerSpan } from './autopilot-owner-span'
import { autopilotProposalId, existingAutopilotIds } from './autopilot-store'
import { clip } from './history-parts'

import type { ExcerptLine, InterruptedReason } from './autopilot-excerpt'
import type { LiveState } from './autopilot-live-state'
import type { Scope } from './proposal-store'
import type { AgentConversation, AgentMessage } from '@/lib/agent/db/shared'

export { buildExcerpt, inspectInterruption, isVerifiedOwnerHumanMessage } from './autopilot-excerpt'
export { inspectActiveRuns, inspectQueueState } from './autopilot-live-state'
export type { ExcerptLine, InterruptedReason } from './autopilot-excerpt'
export type { LiveState } from './autopilot-live-state'

export const MIN_IDLE_MS = 3 * 60_000
export const MAX_AGE_MS = 7 * 24 * 60 * 60_000
export const MAX_CANDIDATES = 3
const SCAN_LIMIT = 40
const EXCERPT_MESSAGES = 6
const TITLE_CHARS = 120

export type DiagnosticCandidate = {
  sessionId: string
  taskTitle: string
  lastHumanMessageId: string
  idleMinutes: number
  interrupted: boolean
  interruptedReason?: InterruptedReason
  excerpt: ExcerptLine[]
}

export type GateDeps = {
  now: () => Date
  findConversation: (scope: Scope, sessionId: string) => Promise<AgentConversation | null>
  findConversationsByIds: (scope: Scope, sessionIds: string[]) => Promise<AgentConversation[]>
  findIdleCandidates: (scope: Scope, since: Date, quietBefore: Date) => Promise<AgentConversation[]>
  externalLinks: (ids: string[]) => Promise<Set<string>>
  hasFullAccess: (sessionId: string, userId: string) => Promise<boolean>
  hasTodoLoginWait: (teamId: string, sessionId: string, userId: string) => Promise<boolean>
  activeRuns: (rows: { userId: string; sessionId: string }[]) => Promise<LiveState[]>
  queueState: (userId: string, sessionId: string) => Promise<LiveState>
  readRecentMessages: (userId: string, sessionId: string) => Promise<AgentMessage[]>
  /** Everything since the owner's last message, that message included; null when not found or too long. */
  readOwnerSpan: (userId: string, sessionId: string) => Promise<AgentMessage[] | null>
  existingIds: (scope: Scope, ids: string[], now: Date) => Promise<Set<string>>
}

async function liveRecentMessages(userId: string, sessionId: string): Promise<AgentMessage[]> {
  const docs = await agentMessages()
    .find({ sessionId, userId })
    .sort({ index: -1 })
    .limit(EXCERPT_MESSAGES)
    .toArray()

  return docs.reverse()
}

const liveFindConversation = (scope: Scope, sessionId: string) =>
  agentConversations().findOne({ teamId: scope.teamId, userId: scope.userId, sessionId })

const liveFindByIds = (scope: Scope, sessionIds: string[]) =>
  agentConversations()
    .find({ teamId: scope.teamId, userId: scope.userId, sessionId: { $in: sessionIds } })
    .toArray()

const liveFindIdle = (scope: Scope, since: Date, quietBefore: Date) =>
  agentConversations()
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

export const defaultGateDeps: GateDeps = {
  now: () => new Date(),
  findConversation: liveFindConversation,
  findConversationsByIds: liveFindByIds,
  findIdleCandidates: liveFindIdle,
  externalLinks,
  hasFullAccess: getSessionBypass,
  hasTodoLoginWait: todoNeedsLogin,
  activeRuns: (rows) => inspectActiveRuns(rows),
  queueState: (userId, sessionId) => inspectQueueState(userId, sessionId),
  readRecentMessages: liveRecentMessages,
  readOwnerSpan: liveOwnerSpan,
  existingIds: existingAutopilotIds,
}

export function isBaseEligible(row: AgentConversation, scope: Scope, links: Set<string>): boolean {
  if (!privateAppTask(row, { ...scope, sessionId: row.sessionId }, links)) return false
  if (openInputRequests(row).length > 0) return false
  if ((row.waitingAnswers?.length ?? 0) > 0) return false
  if (row.taskReport?.status === 'done') return false

  return true
}

function toCandidate(
  row: AgentConversation,
  parsed: NonNullable<ReturnType<typeof buildExcerpt>>,
  now: Date,
): DiagnosticCandidate {
  return {
    sessionId: row.sessionId,
    taskTitle: clip(row.title || 'Untitled', TITLE_CHARS),
    lastHumanMessageId: parsed.lastHumanMessageId,
    idleMinutes: Math.max(1, Math.floor((now.getTime() - row.lastActiveAt.getTime()) / 60_000)),
    interrupted: parsed.interruption.interrupted,
    ...(parsed.interruption.reason ? { interruptedReason: parsed.interruption.reason } : {}),
    excerpt: parsed.excerpt,
  }
}

/** Re-verifies one session immediately before classification or persistence. */
export async function verifyCandidateLive(
  scope: Scope,
  sessionId: string,
  expectedLastHumanMessageId: string,
  overrides: Partial<GateDeps> = {},
): Promise<DiagnosticCandidate | null> {
  const deps: GateDeps = { ...defaultGateDeps, ...overrides }
  const now = deps.now()
  const row = await deps.findConversation(scope, sessionId)

  if (!row) return null
  const since = new Date(now.getTime() - MAX_AGE_MS)
  const quietBefore = new Date(now.getTime() - MIN_IDLE_MS)

  if (row.lastActiveAt < since || row.lastActiveAt > quietBefore) return null
  const [links, runStates, fullAccess, queue] = await Promise.all([
    deps.externalLinks([sessionId]),
    deps.activeRuns([{ userId: scope.userId, sessionId }]),
    deps.hasFullAccess(sessionId, scope.userId),
    deps.queueState(scope.userId, sessionId),
  ])

  if (
    !isBaseEligible(row, scope, links) ||
    runStates[0] !== 'idle' ||
    fullAccess ||
    queue !== 'idle'
  )
    return null
  const messages = await deps.readRecentMessages(scope.userId, sessionId)
  const parsed = buildExcerpt(messages, scope.userId)

  if (parsed?.lastHumanMessageId !== expectedLastHumanMessageId) return null

  return toCandidate(row, parsed, now)
}

/** Deterministic zero-token filter for private standalone tasks that look stalled. */
export async function selectDiagnosticCandidates(
  scope: Scope,
  overrides: Partial<GateDeps> = {},
): Promise<DiagnosticCandidate[]> {
  const deps: GateDeps = { ...defaultGateDeps, ...overrides }
  const now = deps.now()
  const rows = await deps.findIdleCandidates(
    scope,
    new Date(now.getTime() - MAX_AGE_MS),
    new Date(now.getTime() - MIN_IDLE_MS),
  )

  if (!rows.length) return []
  const links = await deps.externalLinks(rows.map((row) => row.sessionId))
  const privates = rows.filter((row) => isBaseEligible(row, scope, links))

  if (!privates.length) return []
  const runStates = await deps.activeRuns(
    privates.map((row) => ({ userId: scope.userId, sessionId: row.sessionId })),
  )
  const built: DiagnosticCandidate[] = []

  for (let i = 0; i < privates.length; i++) {
    const row = privates[i]

    if (!row || runStates[i] !== 'idle') continue
    if (await deps.hasFullAccess(row.sessionId, scope.userId)) continue
    if ((await deps.queueState(scope.userId, row.sessionId)) !== 'idle') continue
    const parsed = buildExcerpt(
      await deps.readRecentMessages(scope.userId, row.sessionId),
      scope.userId,
    )

    if (parsed) built.push(toCandidate(row, parsed, now))
  }

  if (!built.length) return []
  const ids = built.map((item) =>
    autopilotProposalId(scope, item.sessionId, item.lastHumanMessageId),
  )
  const already = await deps.existingIds(scope, ids, now)
  const fresh = built.filter((_, i) => ids[i] !== undefined && !already.has(ids[i]))

  fresh.sort((a, b) => Number(b.interrupted) - Number(a.interrupted))

  return fresh.slice(0, MAX_CANDIDATES)
}

export type ProposalFreshness = { staleIds: string[]; hiddenIds: string[] }

async function checkDocFreshness(input: {
  scope: Scope
  doc: { _id: string; sessionId: string; lastHumanMessageId: string }
  row: AgentConversation | undefined
  links: Set<string>
  runState: LiveState
  deps: GateDeps
}): Promise<'eligible' | 'stale' | 'unavailable'> {
  const { scope, doc, row, links, runState, deps } = input

  if (!row || !isBaseEligible(row, scope, links)) return 'stale'
  if (runState === 'busy') return 'stale'
  if (runState === 'unavailable') return 'unavailable'
  try {
    if (await deps.hasFullAccess(doc.sessionId, scope.userId)) return 'stale'
    const queue = await deps.queueState(scope.userId, doc.sessionId)

    if (queue !== 'idle') return queue === 'busy' ? 'stale' : 'unavailable'
    const parsed = buildExcerpt(
      await deps.readRecentMessages(scope.userId, doc.sessionId),
      scope.userId,
    )

    return parsed?.lastHumanMessageId === doc.lastHumanMessageId ? 'eligible' : 'stale'
  } catch {
    return 'unavailable'
  }
}

/** Separates confirmed-stale proposals from those hidden temporarily by transient infrastructure failures. */
export async function classifyProposalsFreshness(
  scope: Scope,
  docs: { _id: string; sessionId: string; lastHumanMessageId: string }[],
  overrides: Partial<GateDeps> = {},
): Promise<ProposalFreshness> {
  if (!docs.length) return { staleIds: [], hiddenIds: [] }
  const deps: GateDeps = { ...defaultGateDeps, ...overrides }
  const sessionIds = [...new Set(docs.map((doc) => doc.sessionId))]
  let rows: AgentConversation[]
  let links: Set<string>

  try {
    ;[rows, links] = await Promise.all([
      deps.findConversationsByIds(scope, sessionIds),
      deps.externalLinks(sessionIds),
    ])
  } catch {
    return { staleIds: [], hiddenIds: docs.map((doc) => doc._id) }
  }
  const byId = new Map(rows.map((row) => [row.sessionId, row]))
  const runStates = await deps.activeRuns(
    sessionIds.map((sessionId) => ({ userId: scope.userId, sessionId })),
  )
  const runById = new Map(
    sessionIds.map((sessionId, i) => [sessionId, runStates[i] ?? 'unavailable']),
  )
  const staleIds: string[] = []
  const hiddenIds: string[] = []

  for (const doc of docs) {
    const verdict = await checkDocFreshness({
      scope,
      doc,
      row: byId.get(doc.sessionId),
      links,
      runState: runById.get(doc.sessionId) ?? 'unavailable',
      deps,
    })

    if (verdict === 'stale') staleIds.push(doc._id)
    else if (verdict === 'unavailable') hiddenIds.push(doc._id)
  }

  return { staleIds, hiddenIds }
}
