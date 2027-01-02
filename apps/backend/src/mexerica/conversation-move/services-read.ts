// MEP-2644: the reads behind the destination's services. Only stored choices and what the computer
// last announced: no stream to it, no call to a provider, no change to an account or permission.
// The caller has already shown the reader owns the conversation and may use the destination.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import {
  isSkillsStoreConfigured,
  listSkillObjects,
  personalSkillsScope,
} from '@/lib/agent/skill-store/service'
import { decryptCustomMcpSecret } from '@/lib/byos/secrets'
import { mcpServerUrlReason, reservedMcpServerName, teamMcpServers } from '@/lib/mcp/team-servers'
import { logError } from '@/lib/observability'

import { botPacksForTurn } from '../bot-packs/context'
import { botSourceOf } from '../bot-topics/bot-source'
import { pluginsBrandText } from '../brand'
import { createCatalogActions } from '../composio-actions'
import { isLiveConnection } from '../composio-generic-keys'
import { catalogConnectionKey } from '../connection-policy'
import { mongoConnectionPolicyStore } from '../connection-policy-store'
import { calendarPolicyConnections } from '../google-calendar/policy-connections'
import { mayUseTeamMcp } from '../mcp-admin-only'
import { queryServerBoundary } from '../mcp-query-profile'
import { providerAvailable } from '../official-mcp/availability'
import { connectionView } from '../official-mcp/grants'
import { accountGate } from '../official-mcp/kept-accounts'
import { officialMcpProvider } from '../official-mcp/providers'
import { officialMcpConnections } from '../official-mcp/store'
import { whatsappNumberCollection } from '../whatsapp/numbers'

import { destinationServices } from './services'

import type { AgentConversation } from '@/lib/agent/db'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'
import type { BotSource } from '../bot-topics/bot-source'
import type { ConnectionRead, DestinationServices } from './services'

type Moving = Pick<AgentConversation, 'sessionId' | 'teamId' | 'userId' | 'runtimeId'>
type Owner = { teamId: string; userId: string; sessionId: string }

/** What the conversation selected, read by the same gates its turns take. */
export type SelectionRead = {
  offered: (deviceId: string) => Promise<{ exec: boolean; terminal: boolean }>
  otherConnections: () => Promise<boolean>
}

export type ServicesDeps = {
  enabled: (teamId: string) => boolean
  source: (sessionId: string) => Promise<BotSource | null>
  status: (userId: string, deviceId: string) => Promise<LocalRuntimeStatus | null>
  connections: (owner: Owner, source: BotSource) => Promise<ConnectionRead[]>
  whatsapp: (botId: string) => Promise<boolean>
  personalSkills: (teamId: string, userId: string) => Promise<boolean>
}

const policyOf = (teamId: string, source: BotSource, connection: string) =>
  mongoConnectionPolicyStore.read({ teamId, botId: source.sessionId, connection })

async function plugins({ teamId, userId }: Owner, source: BotSource): Promise<ConnectionRead[]> {
  if (!config.byos.mexericaComposioCatalog || source.topic) return []
  const bot = { teamId, ownerUserId: userId, botId: source.sessionId }
  const rows = await createCatalogActions().offered(bot)

  return Promise.all(
    rows
      .filter(({ given }) => given)
      .map(async ({ row }) => {
        const key = catalogConnectionKey(row._id)
        const service = pluginsBrandText(row.serviceName)

        return {
          key,
          // A team connection's account is not every member's to see.
          name: row.space !== 'team' && row.identity ? `${service} · ${row.identity}` : service,
          source: 'plugin' as const,
          live: isLiveConnection(row),
          classified: true,
          policy: await policyOf(teamId, source, key),
          mark: row.updatedAt.toISOString(),
        }
      }),
  )
}

async function officials({ teamId, userId }: Owner, source: BotSource): Promise<ConnectionRead[]> {
  if (!config.mexericaOfficialMcp.enabled) return []
  const rows = await officialMcpConnections()
    .find({ teamId, userId, status: { $in: ['active', 'reconnect'] } })
    .sort({ createdAt: 1, _id: 1 })
    .toArray()

  if (!rows.length) return []
  const open = await accountGate(source)

  return rows.flatMap((row) => {
    const provider = officialMcpProvider(row.provider)

    if (!provider || !providerAvailable(provider) || !open(row)) return []

    return [
      {
        key: `official:${row._id.toHexString()}`,
        name: connectionView(row).name,
        source: 'official' as const,
        live: row.status === 'active',
        classified: true,
        mark: `${row.account ?? ''}:${row.clientId}:${row.generation}`,
      },
    ]
  })
}

async function calendars({ teamId, userId }: Owner, source: BotSource): Promise<ConnectionRead[]> {
  const rows = await calendarPolicyConnections(userId, teamId)
  const read = await Promise.all(
    rows.map(async (row) => ({
      key: row.connection,
      name: row.name,
      source: 'calendar' as const,
      live: row.active,
      classified: true,
      policy: await policyOf(teamId, source, row.connection),
      mark: row.account,
    })),
  )

  // A private topic uses a calendar only by an explicit choice.
  return read.filter(({ policy }) => policy !== null || !source.topic)
}

/** What a turn's own handoff would refuse without asking the server. */
function refusedAtHandoff(row: TeamMcpServer) {
  if (reservedMcpServerName(row.name) || mcpServerUrlReason(row.url)) return true
  try {
    for (const { value } of row.headers) decryptCustomMcpSecret(value)

    return false
  } catch {
    return true
  }
}

async function teamServers(
  { teamId, userId }: Owner,
  source: BotSource,
): Promise<ConnectionRead[]> {
  const ids = (source.credentialAccess?.mcpServerIds ?? []).filter((id) => ObjectId.isValid(id))

  if (!ids.length) return []
  const rows = await teamMcpServers()
    .find({ teamId, _id: { $in: ids.map((id) => new ObjectId(id)) } })
    .toArray()
  const allowed = await mayUseTeamMcp({}, teamId, userId)

  return Promise.all(
    rows.map(async (row) => {
      const boundary = queryServerBoundary(row)
      const key = boundary.kind === 'query' ? boundary.connection : `mcp:${row._id.toHexString()}`

      return {
        key,
        name: row.name,
        source: 'mcp' as const,
        live: true,
        ...(boundary.kind === 'blocked' || refusedAtHandoff(row)
          ? { doubtful: true as const }
          : {}),
        classified: boundary.kind === 'query',
        policy: allowed
          ? await policyOf(teamId, source, key)
          : { mode: 'none' as const, effects: [], revision: 0 },
        mark: row.updatedAt.toISOString(),
      }
    }),
  )
}

/** The accounts the conversation uses today: those its Agent's packs keep out are left out too. */
export async function liveConnections(owner: Owner, source: BotSource): Promise<ConnectionRead[]> {
  const [read, packs] = await Promise.all([
    Promise.all([
      plugins(owner, source),
      officials(owner, source),
      teamServers(owner, source),
      calendars(owner, source),
    ]),
    botPacksForTurn({ sessionId: owner.sessionId, teamId: owner.teamId }),
  ])
  const hidden = {
    plugin: packs?.hiddenPluginIds,
    official: packs?.hiddenConnectorIds,
    mcp: packs?.hiddenMcpIds,
    calendar: undefined,
  }

  return read.flat().filter(({ key, source: kind }) => !hidden[kind]?.has(key.split(':')[1] ?? ''))
}

export const liveServicesDeps: ServicesDeps = {
  enabled: (teamId) => {
    const { enabled, teams } = config.mexericaMoveServices

    return enabled && (!teams.length || teams.some((team) => team === '*' || team === teamId))
  },
  source: botSourceOf,
  status: async (userId, deviceId) =>
    (await runtimePresenceStore().get(userId, deviceId))?.status ?? null,
  connections: liveConnections,
  whatsapp: async (botId) =>
    (await whatsappNumberCollection().countDocuments(
      { _id: botId, state: { $in: ['connected', 'reconnecting'] } },
      { limit: 1 },
    )) > 0,
  personalSkills: async (teamId, userId) =>
    isSkillsStoreConfigured() &&
    (await listSkillObjects(personalSkillsScope(teamId, userId))).objects.length > 0,
}

/** Undefined where the team does not have it, so the app shows the dialog it always had. */
export async function moveServices(
  conversation: Moving,
  targetId: string,
  selection: SelectionRead,
  deps: ServicesDeps = liveServicesDeps,
): Promise<DestinationServices | undefined> {
  const { teamId, userId, sessionId } = conversation

  if (!teamId || !deps.enabled(teamId)) return undefined
  const to = parseLocalRuntimeId(targetId)
  const from = parseLocalRuntimeId(conversation.runtimeId ?? '')
  const unread = (error: unknown) => {
    logError('agent.move_services.unread', error, { session_id: sessionId, team_id: teamId })

    return null
  }
  const source = await deps.source(sessionId).catch(unread)
  const own = source?.teamId === teamId && source.userId === userId ? source : null
  const [status, currentStatus, connections, whatsapp, personalSkills, offered, otherConnections] =
    await Promise.all([
      to ? deps.status(to.userId, to.deviceId).catch(unread) : null,
      from ? deps.status(from.userId, from.deviceId).catch(unread) : null,
      own ? deps.connections({ teamId, userId, sessionId }, own).catch(unread) : null,
      // The number is the Agent's own: a job below it moves without it.
      own?.sessionId === sessionId ? deps.whatsapp(sessionId).catch(unread) : false,
      deps.personalSkills(teamId, userId).catch(unread),
      own && to ? selection.offered(to.deviceId).catch(unread) : null,
      own ? selection.otherConnections().catch(unread) : null,
    ])

  return destinationServices(
    {
      teamId,
      targetId,
      provider: to?.provider ?? 'unknown',
      status,
      connections,
      sameComputer: Boolean(
        from && to && from.userId === to.userId && from.deviceId === to.deviceId,
      ),
      offered,
      whatsapp,
      personalSkills,
      otherConnections,
    },
    from ? { provider: from.provider, status: currentStatus } : undefined,
  )
}
