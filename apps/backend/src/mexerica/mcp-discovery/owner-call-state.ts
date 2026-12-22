import { getSessionBypass } from '@/lib/agent/auto-mode/store'
import { credentialSourceOf } from '@/lib/agent/db/credential-source'
import { decryptCustomMcpSecret } from '@/lib/byos/secrets'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { parseObjectId } from '@/lib/objectid'
import { decideConnectionAction } from '@/mexerica/connection-policy'
import { mongoConnectionPolicyStore } from '@/mexerica/connection-policy-store'
import { queryMcpDeclaration, queryServerBoundary } from '@/mexerica/mcp-query-profile'
import { mongoStore } from '@/mexerica/plugins/store'
import { pluginTurnRead } from '@/mexerica/plugins/turn-guard'
import { heldByVoice } from '@/mexerica/voice/relay/origin'
import { getAgentCredentialAccess } from '@/routes/agent-sessions/shared'

import { externalReadRevision } from './external-read'
import { resolveOrdinaryPolicy } from './ordinary-policy'
import { registrationRevision, toolRevision } from './registration'

import type { DisplayableArgument } from './approval-arguments'
import type { CatalogTarget } from './handoff'
import type { DiscoveryAudience } from './presentation'
import type { McpQueryProfile } from '@/mexerica/connector-query-tools'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'

const fields = new Map<string, ReadonlyMap<string, DisplayableArgument>>([
  [
    'resolve-library-id',
    new Map([
      ['libraryName', 'string'],
      ['query', 'string'],
    ]),
  ],
  [
    'query-docs',
    new Map([
      ['libraryId', 'string'],
      ['query', 'string'],
    ]),
  ],
  [
    'firecrawl_search',
    new Map([
      ['query', 'string'],
      ['limit', 'number'],
    ]),
  ],
])

export const agentOf = ({ actorId, sessionId, turnId }: DiscoveryAudience) => ({
  userId: actorId,
  sessionId,
  turnKey: turnId,
})

function protectedFor(row: TeamMcpServer) {
  try {
    return row.headers.flatMap(({ value }) => {
      const opened = decryptCustomMcpSecret(value)

      return [opened, opened.replace(/^Bearer\s+/iu, '')]
    })
  } catch {
    return undefined
  }
}

async function profileGrant(
  profile: McpQueryProfile,
  target: CatalogTarget,
  pair: Parameters<typeof mongoConnectionPolicyStore.read>[0],
) {
  const allowedFields = fields.get(target.tool)
  const declared = queryMcpDeclaration(profile).find((tool) => tool.name === target.tool)

  if (!allowedFields || !declared || toolRevision(declared) !== target.toolVersion) return
  const policy = await mongoConnectionPolicyStore.read(pair)

  if (!decideConnectionAction(policy, { effects: ['read'], verified: true }).allowed) return

  return { kind: 'query' as const, fields: allowedFields, profile, revision: policy?.revision ?? 0 }
}

export async function checkedOwnerCall(audience: DiscoveryAudience, target: CatalogTarget) {
  const { teamId, actorId, sessionId, turnId } = audience

  if (await heldByVoice(sessionId).catch(() => true)) return
  const access = await getAgentCredentialAccess(agentOf(audience), teamId)
  const selected = (id: string) => id.toLowerCase() === target.serverId

  if (!access.mcpServerIds.some(selected)) return
  const row = await teamMcpServers().findOne({
    teamId,
    _id: parseObjectId(target.serverId, 'mcpServerId'),
  })

  if (!row || registrationRevision(row) !== target.connectionRevision) return
  const boundary = queryServerBoundary(row)

  if (boundary.kind === 'blocked') return
  const source = await credentialSourceOf(sessionId)

  if (source?.teamId !== teamId) return
  const pair = {
    teamId,
    botId: source.sessionId,
    connection: boundary.kind === 'query' ? boundary.connection : `mcp:${target.serverId}`,
  }
  const policy =
    boundary.kind === 'query'
      ? await profileGrant(boundary.profile, target, pair)
      : await resolveOrdinaryPolicy(
          pair,
          source.sessionId === sessionId &&
            source.userId === actorId &&
            Boolean(source.credentialAccess?.mcpServerIds?.some(selected)),
        )

  if (!policy) return
  const protectedValues = protectedFor(row)

  if (!protectedValues) return
  const pluginRead = await pluginTurnRead(sessionId)
  const pluginMark = pluginRead
    ? await mongoStore.sessionReadAt({ teamId, userId: actorId }, sessionId)
    : undefined
  const bypass = await getSessionBypass(sessionId, actorId)
  const externalRead = await externalReadRevision(audience, turnId)

  return {
    ...audience,
    ownerId: actorId,
    target,
    pair,
    policy,
    ...(policy.kind === 'query' ? { fields: policy.fields } : {}),
    protectedValues,
    policyRevision: JSON.stringify([pair.botId, pair.connection, policy.kind, policy.revision]),
    readRevision: JSON.stringify([pluginRead, pluginMark?.getTime(), externalRead]),
    mode: bypass ? 'full' : 'automatic',
    requiresHuman: policy.kind !== 'query' || pluginRead || Boolean(externalRead),
    externalRead: Boolean(externalRead),
    pluginRead,
  }
}

export type CheckedOwnerCall = NonNullable<Awaited<ReturnType<typeof checkedOwnerCall>>>

export async function catalogAuthorizedRevisions(audience: DiscoveryAudience) {
  const { teamId, sessionId, actorId } = audience
  const authorized = new Map<string, string>()

  if (await heldByVoice(sessionId).catch(() => true)) return authorized
  const [access, source] = await Promise.all([
    getAgentCredentialAccess(agentOf(audience), teamId),
    credentialSourceOf(sessionId),
  ])

  if (source?.teamId !== teamId) return authorized
  const rows = await teamMcpServers()
    .find({
      teamId,
      _id: { $in: access.mcpServerIds.map((id) => parseObjectId(id, 'mcpServerId')) },
    })
    .toArray()
  const explicit =
    source.sessionId === sessionId && source.userId === actorId
      ? new Set(source.credentialAccess?.mcpServerIds?.map((id) => id.toLowerCase()))
      : new Set<string>()

  await Promise.all(
    rows.map(async (row) => {
      const boundary = queryServerBoundary(row)

      if (boundary.kind === 'blocked' || !protectedFor(row)) return
      const id = row._id.toHexString()
      const policy = await mongoConnectionPolicyStore.read({
        teamId,
        botId: source.sessionId,
        connection: boundary.kind === 'query' ? boundary.connection : `mcp:${id}`,
      })
      const allowed =
        boundary.kind === 'query'
          ? decideConnectionAction(policy, { effects: ['read'], verified: true }).allowed
          : policy
            ? decideConnectionAction(policy, { effects: null, verified: true }).allowed
            : explicit.has(id)

      if (allowed) authorized.set(id, registrationRevision(row))
    }),
  )

  return authorized
}
