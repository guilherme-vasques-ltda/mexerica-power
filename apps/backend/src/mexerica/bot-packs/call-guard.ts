import { config } from '@/config'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'

import { packId, resolvePacks } from './model'
import { mongoPackStore } from './store'

import type { PackSource } from './context'
import type { PackStates } from './model'
import type { PackStore } from './store'

export type GuardDeps = {
  enabled: () => boolean
  source: (sessionId: string) => Promise<PackSource | null>
  store: Pick<PackStore, 'states' | 'generation' | 'loaded' | 'turn'>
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

async function statesOf(sessionId: string, teamId: string, deps: GuardDeps) {
  if (!deps.enabled()) return null
  const source = await deps.source(sessionId)

  if (source?.teamId !== teamId) return null
  const bot = { botId: source.sessionId, teamId, ownerId: source.userId }
  const states: PackStates = await deps.store.states(bot)

  return Object.keys(states).length === 0 ? null : { source, bot, states }
}

/**
 * The connected servers a Bot may not use right now: `off`, or `catalog` and not loaded in this
 * session. It is read at the moment of the call and follows the turn's own rule: a load counts from
 * the turn after the one that made it, and a drop counts at once.
 */
export async function hiddenMcpAtCall(
  sessionId: string,
  teamId: string,
  deps: GuardDeps = liveGuardDeps,
): Promise<Set<string>> {
  const known = await statesOf(sessionId, teamId, deps)

  if (!known) return new Set()
  const items = known.source.mcpServerIds.map((id) => ({
    id: packId('mcp', id.toLowerCase()),
    kind: 'mcp' as const,
    name: id,
    description: '',
  }))
  const [generation, turn] = await Promise.all([
    deps.store.generation(known.bot),
    deps.store.turn(known.bot, sessionId),
  ])
  const loaded = (await deps.store.loaded(known.bot, sessionId, generation)).filter(
    (entry) => entry.dropTurn === undefined,
  )
  const { hidden } = resolvePacks({ items, states: known.states, loaded, turn: turn ?? '' })

  return new Set(hidden.map((item) => item.id.slice('mcp:'.length)))
}

/** A credential selection without the servers the Bot's packs keep out of use. */
export async function withoutHiddenMcp<T extends { mcpServerIds?: string[] }>(
  access: T,
  sessionId: string,
  teamId: string,
  deps: GuardDeps = liveGuardDeps,
): Promise<T> {
  if (!deps.enabled() || !access.mcpServerIds?.length) return access
  const hidden = await hiddenMcpAtCall(sessionId, teamId, deps)

  if (hidden.size === 0) return access

  return {
    ...access,
    mcpServerIds: access.mcpServerIds.filter((id) => !hidden.has(id.toLowerCase())),
  }
}

/** The names of the team skills the Bot's owner turned off. */
export async function offSkillNames(
  sessionId: string,
  teamId: string,
  deps: GuardDeps = liveGuardDeps,
): Promise<Set<string>> {
  const known = await statesOf(sessionId, teamId, deps)

  return new Set(
    Object.entries(known?.states ?? {})
      .filter(([id, state]) => state === 'off' && id.startsWith('skill:'))
      .map(([id]) => id.slice('skill:'.length)),
  )
}
