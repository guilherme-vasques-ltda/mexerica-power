import { config } from '@/config'
import { dashboardPanelIdFromSessionId } from '@/lib/dashboards/panel-principal'
import { AppError } from '@/lib/errors'

import { botSourceOf } from '../bot-topics/bot-source'

import { packId, resolvePacks } from './model'
import { mongoPackStore } from './store'

import type { PackSource } from './context'
import type { PackKind } from './model'
import type { PackStore } from './store'

export type GuardDeps = {
  enabled: () => boolean
  /** Null where no pack can exist: a dashboard panel, or a conversation with no team. Undefined for one that is gone. */
  source: (sessionId: string) => Promise<PackSource | null | undefined>
  store: Pick<PackStore, 'bot' | 'session'>
}

export const liveSource: GuardDeps['source'] = async (sessionId) => {
  if (dashboardPanelIdFromSessionId(sessionId)) return null
  const source = await botSourceOf(sessionId)

  if (!source) return undefined

  return source.teamId
    ? {
        sessionId: source.sessionId,
        userId: source.userId,
        teamId: source.teamId,
        mcpServerIds: source.credentialAccess?.mcpServerIds ?? [],
        ...(source.topic ? { topic: true as const } : {}),
      }
    : null
}

export const liveGuardDeps: GuardDeps = {
  enabled: () => config.mexericaBotPacks.enabled,
  source: liveSource,
  store: mongoPackStore,
}

/**
 * Whether the Bot's packs let it reach each server or connection right now: not `off`, and loaded in
 * this session when `catalog`. `turn` is the one the server verified for this call: a load counts only
 * for a turn that began after it, so with no turn known it counts for nothing, and a drop counts at
 * once. States and generation are read together. A conversation that is gone or moved team reaches
 * nothing.
 */
export async function packGateAtCall(
  sessionId: string,
  teamId: string,
  turn: string | undefined,
  deps: GuardDeps = liveGuardDeps,
): Promise<(kind: PackKind, key: string) => boolean> {
  const open = () => true

  if (!deps.enabled()) return open
  const source = await deps.source(sessionId)

  if (source === null) return open
  if (source?.teamId !== teamId) return () => false
  const bot = { botId: source.sessionId, teamId, ownerId: source.userId }
  const { states, generation } = await deps.store.bot(bot)

  if (Object.keys(states).length === 0) return open
  const session = await deps.store.session(bot, sessionId, generation)

  return (kind, key) => {
    const id = packId(kind, key)

    return (
      resolvePacks({
        items: [{ id, kind, name: id, description: '' }],
        states,
        loaded: session.packs,
        order: session.order(turn),
        at: 'call',
      }).visible.length === 1
    )
  }
}

export async function mcpGateAtCall(
  ...args: Parameters<typeof packGateAtCall>
): Promise<(serverId: string) => boolean> {
  const allowed = await packGateAtCall(...args)

  return (serverId) => allowed('mcp', serverId.toLowerCase())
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
  const allowed = await mcpGateAtCall(sessionId, teamId, turn, deps)

  if (access.mcpServerIds.every(allowed)) return access

  return { ...access, mcpServerIds: access.mcpServerIds.filter(allowed) }
}

/** Refuses a send to a server the Bot's packs do not allow; run it as the last wait before the send. */
export async function assertPackAllowed(
  agent: { sessionId: string; turnKey?: string },
  teamId: string,
  serverId: string,
  deps?: GuardDeps,
) {
  const allowed = await mcpGateAtCall(agent.sessionId, teamId, agent.turnKey, deps)

  if (!allowed(serverId))
    throw new AppError(403, 'forbidden', 'MCP server is not available for this conversation.')
}

/** The same refusal for one account of an official connector. */
export async function assertConnectorAllowed(
  agent: { sessionId: string; turnKey?: string },
  teamId: string,
  accountId: string,
  deps?: GuardDeps,
) {
  const allowed = await packGateAtCall(agent.sessionId, teamId, agent.turnKey, deps)

  if (!allowed('connector', accountId))
    throw new AppError(403, 'forbidden', 'This connection is not available in this conversation.')
}
