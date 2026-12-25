// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'
import { z } from 'zod'

import { urlForReader } from '@/lib/byos/redact-url'
import { encryptCustomMcpSecret } from '@/lib/byos/secrets'
import { withTransaction } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { probeRemoteMcpServer } from '@/lib/mcp/probe'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { chatConnectAvailable } from '@/mexerica/chat-connect'
import { retestChatMcp } from '@/mexerica/chat-mcp-status'
import { ensureConnectionPolicyIndexes } from '@/mexerica/connection-policy-store'
import { resolveLanguage } from '@/mexerica/error-copy'
import { forgetDeviceGrant } from '@/mexerica/mcp-assist/grants'
import { invalidateMcpPromptsCache } from '@/mexerica/mcp-extras/prompts-client'
import {
  leavesMintlify,
  mintlifyRegistrationRevision,
  queryRegistrationRevision,
} from '@/mexerica/mcp-query-profile'
import { closeAfterMintlify } from '@/mexerica/mintlify-registration'
import { requireTeamRole } from '@/middleware/auth'
import { sealHeaders } from '@/routes/stored-headers'

import {
  createSchema,
  probeSchema,
  resolveProbeHeaders,
  updateSchema,
  view,
} from './team-mcp-servers-schema'

import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { McpProbeInput, McpProbeResult } from '@/lib/mcp/probe'
import type { TeamMcpServer } from '@/lib/mcp/team-servers'
import type { TeamAuthVariables } from '@/middleware/auth'
import type { ClientSession } from 'mongodb'

const MAX_MCP_SERVERS = 20

function isDuplicateKeyError(err: unknown): boolean {
  return typeof err === 'object' && err !== null && 'code' in err && err.code === 11000
}

async function assertNameAvailable(
  teamId: string,
  name: string,
  excludeId?: ObjectId,
): Promise<void> {
  const existing = await teamMcpServers().find({ teamId }).toArray()
  const lower = name.toLowerCase()
  const taken = existing.some(
    (doc) => doc.name.toLowerCase() === lower && (!excludeId || !doc._id.equals(excludeId)),
  )

  if (taken) {
    throw new AppError(409, 'mcp_server_name_taken', 'An MCP server with this name already exists.')
  }
}

async function findServer(teamId: string, id: string): Promise<TeamMcpServer> {
  const server = await teamMcpServers().findOne({
    _id: parseObjectId(id, 'mcpServerId'),
    teamId,
  })

  if (!server) throw new AppError(404, 'mcp_server_not_found', 'MCP server not found.')

  return server
}

// Changing the URL must never carry over stored secrets to a different destination:
// re-entered header values are accepted, omitted values are refused, and omitting
// `headers` drops the stored ones.
function resolveUpdatedHeaders(
  server: TeamMcpServer,
  headers: { name: string; value?: string }[] | undefined,
  urlChanged: boolean,
): { name: string; value: EncryptedSecret }[] | undefined {
  if (urlChanged) {
    return headers ? sealHeaders([], headers, encryptCustomMcpSecret) : []
  }

  return headers ? sealHeaders(server.headers, headers, encryptCustomMcpSecret) : undefined
}

export type TeamMcpServersRouteDeps = {
  probe?: (input: McpProbeInput) => Promise<McpProbeResult>
}

export function createTeamMcpServersRoutes(deps: TeamMcpServersRouteDeps = {}) {
  const routes = new Hono<{ Variables: TeamAuthVariables }>()
  const runProbe = deps.probe ?? probeRemoteMcpServer

  // URLs and header names describe the team's systems: administrators only.
  routes.use('*', requireTeamRole('ADMINISTRATOR'))

  routes.post('/probe', zv('json', probeSchema), async (c) => {
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'A signed-in session is required')
    }
    const input = c.req.valid('json')
    let storedHeaders: { name: string; value: EncryptedSecret }[] = []

    if (input.serverId !== undefined) {
      const server = await findServer(c.get('teamId'), input.serverId)

      // Never carry stored secrets to a different URL when probing an edited server.
      storedHeaders = input.url === server.url ? server.headers : []
    }
    const headers = resolveProbeHeaders(storedHeaders, input.headers)
    const result = await runProbe({ url: input.url, headers })

    c.header('Cache-Control', 'no-store')

    return c.json(result)
  })

  routes.post(
    '/:id/probe',
    zv('json', z.strictObject({ sessionId: z.string().min(1).max(160) })),
    async (c) => {
      if (!chatConnectAvailable()) return c.notFound()
      if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun'))
        throw new AppError(403, 'session_required', 'A signed-in session is required')
      const id = parseObjectId(c.req.param('id'), 'mcpServerId').toHexString()
      const result = await retestChatMcp(
        {
          sessionId: c.req.valid('json').sessionId,
          teamId: c.get('teamId'),
          userId: c.get('userId'),
          locale: resolveLanguage({
            atlasLocale: c.req.header('X-Atlas-Locale'),
            acceptLanguage: c.req.header('Accept-Language'),
          }),
        },
        id,
      )

      c.header('Cache-Control', 'no-store')

      return c.json(result)
    },
  )

  routes.get('/', async (c) => {
    const servers = await teamMcpServers()
      .find({ teamId: c.get('teamId') })
      .sort({ createdAt: 1 })
      .toArray()

    return c.json({
      mcpServers: servers.map((server) => ({ ...view(server), url: urlForReader(c, server.url) })),
    })
  })

  routes.post('/', zv('json', createSchema), async (c) => {
    const input = c.req.valid('json')
    const teamId = c.get('teamId')

    if ((await teamMcpServers().countDocuments({ teamId })) >= MAX_MCP_SERVERS) {
      throw new AppError(
        409,
        'mcp_server_limit',
        `A team can have up to ${String(MAX_MCP_SERVERS)} MCP servers.`,
      )
    }
    await assertNameAvailable(teamId, input.name)
    const now = new Date()
    const server: TeamMcpServer = {
      _id: new ObjectId(),
      teamId,
      name: input.name,
      url: input.url,
      headers: sealHeaders([], input.headers, encryptCustomMcpSecret),
      createdBy: c.get('userId'),
      createdAt: now,
      updatedAt: now,
    }
    const revision = queryRegistrationRevision(server, server.url)

    if (revision) server.mexericaQueryRevision = revision
    const mintlifyRevision = mintlifyRegistrationRevision(server.url)

    if (mintlifyRevision) server.mexericaMintlifyRevision = mintlifyRevision

    try {
      await teamMcpServers().insertOne(server)
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new AppError(
          409,
          'mcp_server_name_taken',
          'An MCP server with this name already exists.',
        )
      }
      throw err
    }

    return c.json({ mcpServer: view(server) }, 201)
  })

  routes.patch('/:id', zv('json', updateSchema), async (c) => {
    const { headers, ...rest } = c.req.valid('json')
    const server = await findServer(c.get('teamId'), c.req.param('id'))

    if (rest.name !== undefined) {
      await assertNameAvailable(server.teamId, rest.name, server._id)
    }
    const urlChanged = rest.url !== undefined && rest.url !== server.url
    const nextHeaders = resolveUpdatedHeaders(server, headers, urlChanged)
    const revision =
      urlChanged || headers !== undefined || !server.mexericaQueryRevision
        ? queryRegistrationRevision(server, rest.url ?? server.url)
        : undefined
    const mintlifyRevision =
      urlChanged || headers !== undefined
        ? mintlifyRegistrationRevision(rest.url ?? server.url)
        : undefined
    let updated: TeamMcpServer | null = null
    const save = (session?: ClientSession) =>
      teamMcpServers().findOneAndUpdate(
        {
          _id: server._id,
          teamId: server.teamId,
          updatedAt: server.updatedAt,
        },
        {
          $set: {
            ...rest,
            ...(nextHeaders !== undefined ? { headers: nextHeaders } : {}),
            ...(revision ? { mexericaQueryRevision: revision } : {}),
            ...(mintlifyRevision ? { mexericaMintlifyRevision: mintlifyRevision } : {}),
            updatedAt: new Date(Math.max(Date.now(), server.updatedAt.getTime() + 1)),
          },
        },
        { returnDocument: 'after', session },
      )

    try {
      if (leavesMintlify(server, rest.url ?? server.url)) {
        await ensureConnectionPolicyIndexes()
        await withTransaction(async (session) => {
          updated = await save(session)
          if (updated) await closeAfterMintlify(server, c.get('userId'), session)
        })
      } else updated = await save()
    } catch (err) {
      if (isDuplicateKeyError(err)) {
        throw new AppError(
          409,
          'mcp_server_name_taken',
          'An MCP server with this name already exists.',
        )
      }
      throw err
    }

    if (!updated)
      throw new AppError(409, 'mcp_server_changed', 'MCP server changed; reload and retry.')

    await forgetDeviceGrant({ teamId: server.teamId, serverId: server._id.toHexString() })
    invalidateMcpPromptsCache(server.teamId, server._id.toHexString())

    return c.json({ mcpServer: view(updated) })
  })

  routes.delete('/:id', async (c) => {
    const server = await findServer(c.get('teamId'), c.req.param('id'))

    await teamMcpServers().deleteOne({ _id: server._id, teamId: server.teamId })
    await forgetDeviceGrant({ teamId: server.teamId, serverId: server._id.toHexString() })
    invalidateMcpPromptsCache(server.teamId, server._id.toHexString())

    return c.json({ ok: true })
  })

  return routes
}

export const teamMcpServersRoutes = createTeamMcpServersRoutes()
