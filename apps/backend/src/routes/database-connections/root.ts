// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import {
  databaseConnectionCreateSchema,
  databaseConnectionTestSchema,
} from '@/lib/api/database-connections'
import { encryptDatabaseCredential } from '@/lib/database-credentials'
import { probeDatabaseConnection } from '@/lib/database-health'
import { assertDatabaseNetworkConfiguration, resolveDatabaseNetwork } from '@/lib/database-network'
import { parseObjectId } from '@/lib/objectid'
import { zv } from '@/lib/validate'
import { canRequestUseBinding, requireTeamRole } from '@/middleware/auth'
import { databaseConnections } from '@/models'
import {
  assertHealthyConnection,
  assertSupportedNetworkEngine,
  canUseConnection,
  conversationDatabaseAllowed,
  conversationPeopleMayUse,
  DATABASE_LIST_REASON,
  databaseAccess,
  mapDuplicateName,
  parseSubmittedConnection,
  publicView,
  tailscaleSelection,
} from '@/routes/database-connections/shared'

import type { TeamAuthVariables } from '@/middleware/auth'
import type { DatabaseConnection } from '@/models'
import type { Context } from 'hono'
import type { z } from 'zod'

export const databaseConnectionRootRoutes = new Hono<{ Variables: TeamAuthVariables }>()

databaseConnectionRootRoutes.get('/', async (c) => {
  const teamId = parseObjectId(c.get('teamId'), 'teamId')
  const all = await databaseConnections().find({ teamId }).sort({ updatedAt: -1 }).toArray()
  const usable = all.filter((connection) =>
    canUseConnection(connection, c.get('userId'), c.get('teamRole')),
  )
  const visible = usable.filter((connection) =>
    conversationDatabaseAllowed(c, connection, 'metadata'),
  )
  const someLeftOut = usable.some((connection) => !conversationPeopleMayUse(c, connection))

  c.header('Cache-Control', 'no-store')

  return c.json({
    connections: visible.map((connection) =>
      publicView(connection, c.get('userId'), c.get('teamRole')),
    ),
    ...(someLeftOut ? { notice: DATABASE_LIST_REASON } : {}),
  })
})

/** Parses and probes the direct connection an administrator submitted. */
async function probeSubmittedConnection(
  c: Context,
  teamId: ObjectId,
  input: z.infer<typeof databaseConnectionTestSchema>,
) {
  const tailscale = tailscaleSelection(input)

  assertDatabaseNetworkConfiguration(input.networkMode, tailscale)
  assertSupportedNetworkEngine(input.engine, input.networkMode)
  const parsed = parseSubmittedConnection(input.engine, input.connectionUri)
  const network = await resolveDatabaseNetwork(teamId, input.networkMode, tailscale, (access) =>
    canRequestUseBinding(c, access),
  )
  const health = await probeDatabaseConnection(parsed, undefined, network.mongoOptions)

  return { parsed, tailscale, health }
}

databaseConnectionRootRoutes.post(
  '/test',
  requireTeamRole('ADMINISTRATOR'),
  zv('json', databaseConnectionTestSchema),
  async (c) => {
    const input = c.req.valid('json')
    const teamId = parseObjectId(c.get('teamId'), 'teamId')
    const { parsed, health } = await probeSubmittedConnection(c, teamId, input)

    c.header('Cache-Control', 'no-store')

    return c.json({
      endpoint: parsed.endpoint,
      databaseName: parsed.databaseName,
      tls: parsed.tls,
      health,
    })
  },
)

databaseConnectionRootRoutes.post(
  '/',
  requireTeamRole('ADMINISTRATOR'),
  zv('json', databaseConnectionCreateSchema),
  async (c) => {
    const input = c.req.valid('json')
    const teamId = parseObjectId(c.get('teamId'), 'teamId')
    const { parsed, tailscale, health } = await probeSubmittedConnection(c, teamId, input)

    assertHealthyConnection(health)
    const now = new Date()
    const connection: DatabaseConnection = {
      _id: new ObjectId(),
      teamId,
      name: input.name,
      engine: input.engine,
      environment: input.environment,
      tags: [...new Set(input.tags)],
      endpoint: parsed.endpoint,
      databaseName: health.databaseName ?? parsed.databaseName,
      tls: parsed.tls,
      networkMode: input.networkMode,
      tailscale,
      encryptedCredential: encryptDatabaseCredential(parsed.connectionUri),
      // A database connection is always created as a team resource. Member
      // visibility may be narrowed later by an administrator, so a submitted
      // member list is overridden here.
      access: databaseAccess({ ...input.access, memberAllowList: ['*'] }, c.get('userId'), now),
      changeApprovalPolicy: {
        minimumApprovals: 0,
        version: 1,
        updatedAt: now,
        updatedBy: c.get('userId'),
      },
      relations: input.relations,
      health,
      createdAt: now,
      createdBy: c.get('userId'),
      updatedAt: now,
      updatedBy: c.get('userId'),
    }

    await databaseConnections().insertOne(connection).catch(mapDuplicateName)
    c.header('Cache-Control', 'no-store')

    return c.json(publicView(connection, c.get('userId'), c.get('teamRole')), 201)
  },
)
