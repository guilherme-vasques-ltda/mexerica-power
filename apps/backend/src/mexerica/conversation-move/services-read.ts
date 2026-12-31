// MEP-2644: the reads behind the destination's services. Only stored choices and what the computer
// last announced: no stream to it, no call to a provider, no write. The caller has already shown
// the reader owns the conversation and may use the destination.
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { parseLocalRuntimeId } from '@/lib/agent/devices/local-runtime/address'
import { runtimePresenceStore } from '@/lib/agent/devices/local-runtime/presence'
import {
  isSkillsStoreConfigured,
  listSkillObjects,
  personalSkillsScope,
} from '@/lib/agent/skill-store/service'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { logError } from '@/lib/observability'

import { botSourceOf } from '../bot-topics/bot-source'
import { createCatalogActions } from '../composio-actions'
import { isLiveConnection } from '../composio-generic-keys'
import { catalogConnectionKey } from '../connection-policy'
import { mongoConnectionPolicyStore } from '../connection-policy-store'
import { queryServerBoundary } from '../mcp-query-profile'
import { officialConversationAccounts } from '../official-mcp/conversation-accounts'
import { whatsappNumberCollection } from '../whatsapp/numbers'

import { destinationServices } from './services'

import type { AgentConversation } from '@/lib/agent/db'
import type { LocalRuntimeStatus } from '@/lib/agent/devices/local-runtime/protocol'
import type { BotSource } from '../bot-topics/bot-source'
import type { ConnectionRead, DestinationServices } from './services'

type Moving = Pick<AgentConversation, 'sessionId' | 'teamId' | 'userId' | 'runtimeId'>
type Owner = { teamId: string; userId: string; sessionId: string }

export type ServicesDeps = {
  enabled: (teamId: string) => boolean
  source: (sessionId: string) => Promise<BotSource | null>
  status: (userId: string, deviceId: string) => Promise<LocalRuntimeStatus | null>
  connections: (owner: Owner, source: BotSource) => Promise<ConnectionRead[]>
  whatsapp: (botId: string) => Promise<boolean>
  personalSkills: (teamId: string, userId: string) => Promise<boolean>
}

async function plugins({ teamId, userId }: Owner, source: BotSource): Promise<ConnectionRead[]> {
  if (!config.byos.mexericaComposioCatalog || source.topic) return []
  const bot = { teamId, ownerUserId: userId, botId: source.sessionId }
  const rows = await createCatalogActions().offered(bot)

  return Promise.all(
    rows
      .filter(({ given }) => given)
      .map(async ({ row }) => {
        const key = catalogConnectionKey(row._id)

        return {
          key,
          name: row.serviceName,
          source: 'plugin' as const,
          live: isLiveConnection(row),
          classified: true,
          policy: await mongoConnectionPolicyStore.read({
            teamId,
            botId: source.sessionId,
            connection: key,
          }),
          mark: row.updatedAt.toISOString(),
        }
      }),
  )
}

async function officials({ teamId, userId, sessionId }: Owner): Promise<ConnectionRead[]> {
  const input = { teamId, userId, conversationId: sessionId }
  const [all, active] = await Promise.all([
    officialConversationAccounts(input),
    officialConversationAccounts({ ...input, activeOnly: true }),
  ])
  const live = new Set(active.map(({ id }) => id))

  return all.map(({ id, label }) => ({
    key: `official:${id}`,
    name: label,
    source: 'official' as const,
    live: live.has(id),
    classified: true,
    mark: id,
  }))
}

async function teamServers({ teamId }: Owner, source: BotSource): Promise<ConnectionRead[]> {
  const ids = (source.credentialAccess?.mcpServerIds ?? []).filter((id) => ObjectId.isValid(id))

  if (!ids.length) return []
  const rows = await teamMcpServers()
    .find({ teamId, _id: { $in: ids.map((id) => new ObjectId(id)) } })
    .toArray()

  return Promise.all(
    rows.map(async (row) => {
      const boundary = queryServerBoundary(row)
      const key = boundary.kind === 'query' ? boundary.connection : `mcp:${row._id.toHexString()}`

      return {
        key,
        name: row.name,
        source: 'mcp' as const,
        live: boundary.kind !== 'blocked',
        classified: boundary.kind === 'query',
        policy: await mongoConnectionPolicyStore.read({
          teamId,
          botId: source.sessionId,
          connection: key,
        }),
        mark: row.updatedAt.toISOString(),
      }
    }),
  )
}

export const liveServicesDeps: ServicesDeps = {
  enabled: (teamId) =>
    config.mexericaMoveServices.teams.some((team) => team === '*' || team === teamId),
  source: botSourceOf,
  status: async (userId, deviceId) =>
    (await runtimePresenceStore().get(userId, deviceId))?.status ?? null,
  connections: async (owner, source) =>
    (
      await Promise.all([plugins(owner, source), officials(owner), teamServers(owner, source)])
    ).flat(),
  whatsapp: async (botId) =>
    (await whatsappNumberCollection().countDocuments(
      { _id: botId, state: { $in: ['connected', 'reconnecting'] } },
      { limit: 1 },
    )) > 0,
  personalSkills: async (teamId, userId) =>
    isSkillsStoreConfigured() &&
    (await listSkillObjects(personalSkillsScope(teamId, userId))).objects.length > 0,
}

/** Undefined where the team is not in the pilot, so the app shows the dialog it always had. */
export async function moveServices(
  conversation: Moving,
  targetId: string,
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
  const [status, connections, whatsapp, personalSkills] = await Promise.all([
    to ? deps.status(to.userId, to.deviceId).catch(unread) : null,
    own ? deps.connections({ teamId, userId, sessionId }, own).catch(unread) : null,
    own ? deps.whatsapp(own.sessionId).catch(() => true) : false,
    deps.personalSkills(teamId, userId).catch(unread),
  ])

  return destinationServices({
    teamId,
    targetId,
    provider: to?.provider ?? 'unknown',
    status,
    connections,
    sameComputer: Boolean(from && to && from.userId === to.userId && from.deviceId === to.deviceId),
    ownComputer: to?.userId === userId,
    whatsapp,
    personalSkills,
    gmail: Boolean(own?.mexericaGmailGrant),
  })
}
