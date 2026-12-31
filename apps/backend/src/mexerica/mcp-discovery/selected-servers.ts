// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { getTeamMembership } from '@/lib/identity'
import { assembleConversationMcpServers, customMcpLogFields } from '@/lib/mcp/session-servers'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { logError, logEvent } from '@/lib/observability'

import { botPacksForTurn } from '../bot-packs/context'
import { ADMIN_ONLY_REASON, mayUseTeamMcp } from '../mcp-admin-only'

import { discoveryRecovery } from './recovery'
import { registrationRevision } from './registration'

import type { CatalogHandoff } from './handoff'
import type { DiscoveryState } from './recovery'
import type { ConversationMcpServers, CustomMcpProxyTarget } from '@/lib/mcp/session-servers'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

type Selection = {
  conversationId: string
  teamId: string
  /** Who the turn runs as; its owner when absent. */
  actorUserId?: string
  agentRuntime?: string
  proxy?: CustomMcpProxyTarget
  discovery?: CatalogHandoff
  reservedBytes?: number
  /** The turn asking, so a pack loaded or dropped during it shows from the next one. */
  turnKey?: string
  /** The verified owner of the turn. Recovery is tracked only where a user is opening a turn. */
  recoveryActor?: string
}
type Source = NonNullable<Awaited<ReturnType<typeof credentialSourceOf>>>
const empty = (): ConversationMcpServers => ({ servers: [], notices: [] })
const LOAD_NOTICE =
  'Custom MCP servers were not added: their selection could not be read for this turn.'
const HEX_ID = /^[a-f0-9]{24}$/iu

async function visibleIds(args: Selection, source: Source, begin: boolean) {
  const selected = source.credentialAccess?.mcpServerIds ?? []

  if (selected.length === 0) return selected
  const packs = await botPacksForTurn({
    sessionId: args.conversationId,
    teamId: args.teamId,
    turn: args.turnKey,
    begin,
  })

  return packs ? selected.filter((id) => !packs.hiddenMcpIds.has(id.toLowerCase())) : selected
}

async function registrations(teamId: string, selected: readonly string[]) {
  const ids = selected.filter((id) => HEX_ID.test(id)).map((id) => new ObjectId(id))

  return ids.length
    ? teamMcpServers()
        .find({ teamId, _id: { $in: ids } })
        .toArray()
    : []
}

const revisions = (rows: readonly TeamMcpServer[]) =>
  new Map(rows.map((row) => [row._id.toHexString(), registrationRevision(row)]))

async function confirmSelection(args: Selection, actor: string) {
  const [source, member] = await Promise.all([
    credentialSourceOf(args.conversationId),
    getTeamMembership(actor, args.teamId),
  ])

  if (!member || source?.teamId !== args.teamId || source.userId !== actor || source.archivedAt)
    return new Map<string, string>()

  return revisions(await registrations(args.teamId, await visibleIds(args, source, false)))
}

async function recoveryNotices(
  args: Selection,
  actor: string,
  attempt: ReturnType<typeof discoveryRecovery.begin>,
  rows: readonly TeamMcpServer[],
  states: ReadonlyMap<string, DiscoveryState>,
): Promise<string[]> {
  const expected = revisions(rows)
  let confirmed = expected

  if (discoveryRecovery.needsConfirmation(attempt, states)) {
    try {
      const live = await confirmSelection(args, actor)

      confirmed = new Map([...expected].filter(([id, revision]) => live.get(id) === revision))
    } catch {
      return []
    }
  }
  const recovered = discoveryRecovery.finish(attempt, confirmed, states)
  const names = new Map(rows.map((server) => [server._id.toHexString(), server.name]))

  return recovered.map(
    (id) =>
      `The actions from ${JSON.stringify(names.get(id))} are available again in this conversation. Mention this only if useful. Do not repeat an earlier action because its connection recovered.`,
  )
}

/**
 * Selected team MCP servers for one conversation. A task under a Bot uses the Bot's selection,
 * the same way its other connectors do. Unselected servers are not loaded.
 */
export async function selectedConversationMcpServers(
  args: Selection,
): Promise<ConversationMcpServers> {
  let source: Awaited<ReturnType<typeof credentialSourceOf>>

  try {
    source = await credentialSourceOf(args.conversationId)
  } catch (err) {
    if (err instanceof Error && err.message.includes('Database not connected')) return empty()
    logError('agent.mcp.selection_unreadable', err, {
      session_id: args.conversationId,
      team_id: args.teamId,
    })

    return { servers: [], notices: [LOAD_NOTICE] }
  }
  if (source?.teamId !== args.teamId) return empty()
  const runtime = args.agentRuntime ?? source.agentRuntime
  const actor = args.recoveryActor
  const attempt =
    config.mexericaMcpRecoveryNotices &&
    args.turnKey &&
    actor === source.userId &&
    !source.archivedAt &&
    runtime === 'antigravity'
      ? discoveryRecovery.begin({
          teamId: args.teamId,
          userId: actor,
          sessionId: args.conversationId,
        })
      : undefined
  let selected: string[]

  try {
    selected = await visibleIds(args, source, true)
  } catch (err) {
    logError('agent.mcp.packs_unreadable', err, {
      session_id: args.conversationId,
      team_id: args.teamId,
    })

    return { servers: [], notices: [LOAD_NOTICE] }
  }
  if (selected.length === 0) {
    if (attempt) discoveryRecovery.finish(attempt, new Map(), new Map())

    return empty()
  }
  const found = await registrations(args.teamId, selected)

  if (!(await mayUseTeamMcp(args.teamId, [args.actorUserId ?? source.userId, source.userId]))) {
    if (attempt) discoveryRecovery.finish(attempt, new Map(), new Map())

    return {
      servers: [],
      notices: found.map(({ name }) => `${name} was not added: ${ADMIN_ONLY_REASON}`),
    }
  }
  const states = attempt ? new Map<string, DiscoveryState>() : undefined
  const built = await assembleConversationMcpServers({
    selectedIds: selected,
    servers: found,
    agentRuntime: runtime,
    proxy: args.proxy,
    discovery: args.discovery,
    reservedBytes: args.reservedBytes,
    discoveryStates: states,
  })

  logEvent('info', 'agent.mcp.custom_servers', {
    session_id: args.conversationId,
    team_id: args.teamId,
    runtime,
    ...customMcpLogFields(built.servers, built.notices),
  })
  if (!attempt || !actor || !states) return built
  const recovered = await recoveryNotices(args, actor, attempt, found, states)

  return recovered.length ? { ...built, notices: [...built.notices, ...recovered] } : built
}
