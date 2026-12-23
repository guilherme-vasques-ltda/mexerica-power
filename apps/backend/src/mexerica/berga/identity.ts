// BERGA's identity: one native, private conversation per member of a team, marked by the
// server and found by that marker alone. It needs no Bot, has no face and no parent, and is
// created with no Full Access, the team's or the member's own agent, and the owner's connections
// only when full access is on (connections.ts).
import { randomUUID } from 'node:crypto'

import { initializeSessionBypass } from '@/lib/agent/auto-mode/store'
import { restoreArchivedConversation } from '@/lib/agent/db/archive'
import { agentConversations } from '@/lib/agent/db/shared'
import { resolveForNewSession } from '@/lib/agent/memory-slots/session-stamp'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import { newBergaCredentials } from './connections'
import { bergaFullAccess } from './full-access'
import { BERGA_NAME, BERGA_SOURCE } from './marker'

import type { BergaScope } from './marker'
import type { AgentConversation } from '@/lib/agent/db/shared'
import type { OpenAbProvider } from '@/lib/claude-code-preview/runtime-provider'

export {
  BERGA_SOURCE,
  bergaProtected,
  isBerga,
  isBergaSession,
  NOT_BERGA,
  refuseBerga,
} from './marker'
export type { BergaProtectedAction, BergaScope } from './marker'

export const BERGA_TITLE = BERGA_NAME
const INDEX_NAME = 'berga_identity_unique'
const DUPLICATE_KEY = 11000

type NewRuntime = { agentRuntime: OpenAbProvider; runtimeId?: string; runtimeLabel?: string }

export type OpenBergaDeps = {
  resolveRuntime: (teamId: string, userId: string) => Promise<NewRuntime>
}

const liveDeps: OpenBergaDeps = {
  // Lazy: the runtime catalog pulls the provider registry, far from this module's callers.
  resolveRuntime: async (teamId, userId) => {
    const { resolveNewConversationRuntime } =
      await import('@/lib/claude-code-preview/conversation-chat-route')

    return resolveNewConversationRuntime(teamId, userId)
  },
}

const INDEX_SPEC = {
  key: { teamId: 1, userId: 1 },
  options: {
    name: INDEX_NAME,
    unique: true,
    partialFilterExpression: { 'metadata.source': BERGA_SOURCE },
  },
} as const

let indexReady = false

/** One BERGA per member and team; the index is what settles a race between two first opens. */
export async function setupBergaIdentity(): Promise<void> {
  try {
    await agentConversations().createIndex(INDEX_SPEC.key, INDEX_SPEC.options)
    // At startup repeated data does not throw (mexerica/unique-indexes), so it is read back.
    indexReady = await listed()
  } catch (error) {
    logError('mexerica.berga.identity_index_failed', error)
  }
}

/** The title rename's filter, read through the identity index so it never scans every chat. */
export const RENAME_FILTER = { 'metadata.source': BERGA_SOURCE, title: BERGA_TITLE.toUpperCase() }
export const RENAME_HINT = INDEX_NAME

/**
 * Chats created under the name's earlier spelling take the current one; only the title moves.
 * Run once at startup, after the identity index; without that index it only logs.
 */
export async function renameStoredTitles(): Promise<void> {
  try {
    await agentConversations().updateMany(
      RENAME_FILTER,
      { $set: { title: BERGA_TITLE } },
      { hint: RENAME_HINT },
    )
  } catch (error) {
    logError('mexerica.berga.title_rename_failed', error)
  }
}

/** Whether the stored index is the unique, BERGA-only one: a lookalike would not settle races. */
function isIdentityIndex(index: {
  name?: string
  key?: Record<string, unknown>
  unique?: boolean
  partialFilterExpression?: Record<string, unknown>
}): boolean {
  return (
    index.name === INDEX_NAME &&
    index.unique === true &&
    JSON.stringify(index.key) === JSON.stringify(INDEX_SPEC.key) &&
    index.partialFilterExpression?.['metadata.source'] === BERGA_SOURCE
  )
}

/**
 * Fails closed: without the unique index two first opens could each create a BERGA, so
 * none is created until it exists. Builds it once more before refusing.
 */
const listed = async () =>
  (
    await agentConversations()
      .listIndexes()
      .toArray()
      .catch(() => [])
  ).some(isIdentityIndex)

async function assertIdentityIndex(): Promise<void> {
  if (indexReady) return
  if (!(await listed())) await setupBergaIdentity()
  if (!(await listed())) {
    throw new AppError(
      503,
      'berga_unavailable',
      'Berga is not available on this server yet. Try again in a moment.',
    )
  }
}

/** Tests only: forget that the index was confirmed. */
export function resetBergaIdentityIndexCheck(): void {
  indexReady = false
}

export async function findBerga(scope: BergaScope): Promise<AgentConversation | null> {
  return agentConversations().findOne({
    teamId: scope.teamId,
    userId: scope.userId,
    'metadata.source': BERGA_SOURCE,
  })
}

/** "No agent in this team yet" is the state the BERGA entry shows, not a failure. */
function runtimeRequired(error: unknown): AppError | null {
  if (!(error instanceof AppError) || !error.code.endsWith('_setup_required')) return null

  return new AppError(
    409,
    'berga_runtime_required',
    'Berga needs an AI in this team. Add one in Settings → Computers and sign it in.',
    undefined,
    { cause: error },
  )
}

function bergaConversation(
  scope: BergaScope,
  locale: string,
  runtime: NewRuntime,
): AgentConversation {
  const now = new Date()

  return {
    sessionId: randomUUID(),
    userId: scope.userId,
    teamId: scope.teamId,
    title: BERGA_TITLE,
    titleManuallySet: true,
    firstMessage: '',
    messageCount: 0,
    createdAt: now,
    lastActiveAt: now,
    memoryProvider: resolveForNewSession({ teamId: scope.teamId }).providerId,
    // A person's own chat: they get its notifications, nobody else reads it.
    watcherIds: [scope.userId],
    generalAccess: 'none',
    credentialAccess: newBergaCredentials(scope.userId),
    agentRuntime: runtime.agentRuntime,
    ...(runtime.runtimeId
      ? {
          runtimeId: runtime.runtimeId,
          ...(runtime.runtimeLabel ? { runtimeLabel: runtime.runtimeLabel } : {}),
        }
      : {}),
    metadata: { locale, source: BERGA_SOURCE, ...settledConnections() },
  }
}

// With full access a new Berga's connections are its owner's to choose from the start.
const settledConnections = (): Record<string, true> =>
  bergaFullAccess() ? { bergaConnectionsSettled: true } : {}

/**
 * The member's BERGA chat in this team, created on first open. Two first opens at once
 * both get the one the unique index kept. An archived one (from before it was protected)
 * opens again. Team membership is the route's to check.
 */
export async function openBerga(
  scope: BergaScope,
  locale: string,
  deps: OpenBergaDeps = liveDeps,
): Promise<{ sessionId: string }> {
  const existing = await findBerga(scope)

  if (existing) {
    if (existing.archivedAt)
      await restoreArchivedConversation(existing.sessionId, {
        source: 'user',
        userId: scope.userId,
      })

    return { sessionId: existing.sessionId }
  }
  const runtime = await deps.resolveRuntime(scope.teamId, scope.userId).catch((error: unknown) => {
    throw runtimeRequired(error) ?? error
  })
  const conversation = bergaConversation(scope, locale, runtime)

  await assertIdentityIndex()
  try {
    await agentConversations().insertOne(conversation)
  } catch (error) {
    if ((error as { code?: number }).code !== DUPLICATE_KEY) throw error
    const winner = await findBerga(scope)

    if (!winner) throw error

    return { sessionId: winner.sessionId }
  }
  await initializeSessionBypass(conversation.sessionId, scope.userId, false)
  logEvent('info', 'mexerica.berga.opened', {
    team_id: scope.teamId,
    session_id: conversation.sessionId,
  })

  return { sessionId: conversation.sessionId }
}
