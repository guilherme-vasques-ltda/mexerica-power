import { config } from '@/config'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { AppError } from '@/lib/errors'

import { packId, resolvePacks } from './model'
import { mongoPackStore } from './store'

import type { PackSource } from './context'
import type { PackStore } from './store'

export type GuardDeps = {
  enabled: () => boolean
  source: (sessionId: string) => Promise<PackSource | null>
  store: Pick<PackStore, 'bot' | 'loaded'>
}

export const liveSource: GuardDeps['source'] = async (sessionId) => {
  const source = await credentialSourceOf(sessionId)

  return source?.teamId
    ? {
        sessionId: source.sessionId,
        userId: source.userId,
        teamId: source.teamId,
        mcpServerIds: source.credentialAccess?.mcpServerIds ?? [],
      }
    : null
}

export const liveGuardDeps: GuardDeps = {
  enabled: () => config.mexericaBotPacks.enabled,
  source: liveSource,
  store: mongoPackStore,
}

/**
 * The connected servers a Bot may not use right now: `off`, or `catalog` and not loaded in this
 * session. `turn` is the one the server verified for this call. A load counts only from a turn after
 * its own, so with no turn known it counts for nothing; a drop counts at once. States and generation
 * are read together.
 */
export async function hiddenMcpAtCall(
  sessionId: string,
  teamId: string,
  turn: string | undefined,
  deps: GuardDeps = liveGuardDeps,
): Promise<Set<string>> {
  if (!deps.enabled()) return new Set()
  const source = await deps.source(sessionId)

  if (source?.teamId !== teamId) return new Set()
  const bot = { botId: source.sessionId, teamId, ownerId: source.userId }
  const { states, generation } = await deps.store.bot(bot)

  if (Object.keys(states).length === 0) return new Set()
  const items = source.mcpServerIds.map((id) => ({
    id: packId('mcp', id.toLowerCase()),
    kind: 'mcp' as const,
    name: id,
    description: '',
  }))
  const loaded = (await deps.store.loaded(bot, sessionId, generation)).filter(
    (entry) => entry.dropTurn === undefined,
  )
  const { hidden } = resolvePacks({ items, states, loaded, turn: turn ?? '' })

  return new Set(hidden.map((item) => item.id.slice('mcp:'.length)))
}

/** A credential selection without the servers the Bot's packs keep out of use. */
export async function withoutHiddenMcp<T extends { mcpServerIds?: string[] }>(
  access: T,
  sessionId: string,
  teamId: string,
  turn: string | undefined,
  deps: GuardDeps = liveGuardDeps,
): Promise<T> {
  if (!deps.enabled() || !access.mcpServerIds?.length) return access
  const hidden = await hiddenMcpAtCall(sessionId, teamId, turn, deps)

  if (hidden.size === 0) return access

  return {
    ...access,
    mcpServerIds: access.mcpServerIds.filter((id) => !hidden.has(id.toLowerCase())),
  }
}

/** Refuses a send to a server the Bot's packs no longer allow, checked as late as the send itself. */
export async function assertPackAllowed(
  agent: { sessionId: string; turnKey?: string },
  teamId: string,
  serverId: string,
  deps?: GuardDeps,
) {
  const hidden = await hiddenMcpAtCall(agent.sessionId, teamId, agent.turnKey, deps)

  if (hidden.has(serverId))
    throw new AppError(403, 'forbidden', 'MCP server is not available for this conversation.')
}
