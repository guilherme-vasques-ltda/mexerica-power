/* eslint-disable max-lines -- the file was at the limit; keeping the person's accounts from a project's Bot adds its lines */
import { Hono } from 'hono'
import { createMiddleware } from 'hono/factory'
import { z } from 'zod'

import { config } from '@/config'
import { agentConversations, getConversation } from '@/lib/agent/db'
import { isLiveBotOf } from '@/lib/agent/db/read-state'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'
import { teamMcpServers } from '@/lib/mcp/team-servers'
import { zv } from '@/lib/validate'
import { requireAuth } from '@/middleware/auth/core'
import { personalCredentials } from '@/models'

import { chatConnectAvailable } from './chat-connect'
import { answerChatConnect, chatAnswerBody, defaultChatAnswerDeps } from './chat-connect-answer'
import { chatConnectPublisher } from './chat-connect-publisher'
import { catalogConnectionKey } from './composio-action-parts'
import { createBotAccessRoutes } from './connection-bot-access-routes'
import { catalogRowsOf, namedViews } from './composio-connection-views'
import { visibleCatalogRows } from './composio-google-migration'
import { reachableCatalogConnection } from './composio-restricted-tools'
import {
  applicableEffects,
  connectionPolicyWrite,
  connectionRef,
  policyFromWrite,
} from './connection-policy'
import { botScreenStore } from './connection-policy-scope'
import { gmailDisplayNames, gmailGenericEnabled } from './gmail-generic'
import { migrateGmailBotOf } from './gmail-migration'
import { calendarPolicyConnections } from './google-calendar/policy-connections'
import { queryServerBoundary } from './mcp-query-profile'

import type { ChatAnswerRouteDeps } from './chat-connect-answer'
import type { ConnectionReach, PolicyView } from './connection-policy'
import type { ConnectionPolicyStore } from './connection-policy-store'
import type { AuthVariables } from '@/middleware/auth'

/** A connection the signed-in member manages in this team, by stable id. */
export type ManagedConnection = {
  connection: string
  source: 'personal' | 'mcp' | 'composio'
  service: string
  name: string
  account: string | null
  reach: ConnectionReach
  /** Whether the server classifies this connection's actions, so categories apply. */
  classified?: boolean
  readOnly?: boolean
  /** False while a catalog connection waits to be reconnected. */
  active?: boolean
  /** A team connection that lists the member (MEP-96); only an app that asks gets these. */
  space?: 'team'
}

export type ConnectionPolicyDeps = {
  store: ConnectionPolicyStore
  /** The member's role in the team, or null when they are not a member. */
  role(userId: string, teamId: string): Promise<string | null>
  /** Whether `botId` is a live bot of this member in this team. */
  ownBot(userId: string, teamId: string, botId: string): Promise<boolean>
  /** Whether `botId` is a project's own Bot, which gets none of the person's connections. */
  projectBot?(teamId: string, botId: string): Promise<boolean>
  managedConnections: typeof managedConnections
  /** Brings older per bot choices over before this bot's permissions are read or saved. */
  prepareBot?(userId: string, teamId: string, botId: string): Promise<void>
  /** How a Mexerica Plugins card's answer reads the conversation and answers it; none, no answers. */
  chatAnswer?: ChatAnswerRouteDeps
  chatConnect?: () => boolean
}

const objectId = z.string().regex(/^[0-9a-f]{24}$/u)

/** The member manages their own personal connections; an administrator manages the team's MCP servers. */
export async function managedConnections(
  userId: string,
  teamId: string,
  role: string,
  options: { team?: boolean } = {},
): Promise<ManagedConnection[]> {
  const personal = await personalCredentials()
    .find(
      { userId, provider: { $in: ['gmail', 'google-drive', 'google-calendar'] }, teamId },
      { projection: { provider: 1, login: 1, mexericaGmailName: 1, composioAccountId: 1 } },
    )
    .toArray()
  const catalog = config.byos.mexericaComposioCatalog
    ? await namedViews(
        userId,
        await catalogRowsOf(teamId, userId, options.team),
        config.byos.mexericaConnectionNames,
        role,
      )
    : []
  const gmailNames = gmailGenericEnabled()
    ? await gmailDisplayNames(userId)
    : new Map<string, string>()
  const servers = role === 'ADMINISTRATOR' ? await teamMcpServers().find({ teamId }).toArray() : []

  return [
    ...personal.map((doc): ManagedConnection => ({
      connection: `personal:${doc._id.toHexString()}`,
      source: 'personal',
      service: doc.provider,
      name:
        gmailNames.get(doc._id.toHexString()) || doc.mexericaGmailName || doc.login || doc.provider,
      account: doc.login || null,
      reach: doc.composioAccountId ? 'dispatch' : 'handout',
    })),
    ...(await calendarPolicyConnections(userId, teamId)),
    ...catalog.map((row): ManagedConnection => ({
      connection: catalogConnectionKey(row.id),
      source: 'composio',
      service: row.toolkit,
      name: row.displayName,
      account: row.identity,
      reach: 'dispatch',
      classified: true,
      active: row.status === 'active',
      ...(row.space === 'team' ? { space: 'team' as const } : {}),
    })),
    ...servers.flatMap((server): ManagedConnection[] => {
      const boundary = queryServerBoundary(server)

      if (boundary.kind === 'blocked') return []

      return [
        {
          connection:
            boundary.kind === 'query' ? boundary.connection : `mcp:${server._id.toHexString()}`,
          source: 'mcp',
          service: boundary.kind === 'query' ? boundary.profile : 'mcp',
          name: server.name,
          account: null,
          reach: 'dispatch',
          ...(boundary.kind === 'query' ? { classified: true, readOnly: true } : {}),
        },
      ]
    }),
  ]
}

/** The person's own account, as opposed to what the team shares. */
const ofThePerson = ({ source, space }: ManagedConnection) => source !== 'mcp' && space !== 'team'

export const defaultConnectionPolicyDeps: ConnectionPolicyDeps = {
  store: botScreenStore,
  role: async (userId, teamId) => (await getTeamMembership(userId, teamId))?.role ?? null,
  ownBot: async (userId, teamId, botId) =>
    isLiveBotOf(await getConversation(botId, userId, teamId), userId, teamId),
  projectBot: async (teamId, botId) =>
    (await agentConversations().countDocuments(
      { sessionId: botId, teamId, projectBotOf: { $exists: true } },
      { limit: 1 },
    )) > 0,
  managedConnections,
  prepareBot: migrateGmailBotOf,
  chatAnswer: {
    ...defaultChatAnswerDeps,
    publish: async (args) => {
      const publish = chatConnectPublisher()

      if (!publish)
        throw new AppError(
          404,
          'chat_connect_disabled',
          'Connecting from the chat is not available',
        )
      await publish(args)
    },
  },
}

/**
 * Per bot and connection permissions. Only a signed-in app session reaches these:
 * a CLI token or an agent's run token is refused, so a bot can never enable itself.
 */
export function createConnectionPolicyRoutes(
  deps: ConnectionPolicyDeps = defaultConnectionPolicyDeps,
) {
  const app = new Hono<{ Variables: AuthVariables & { teamRole: string } }>()
  const roleOf = (userId: string, teamId: string) => deps.role(userId, teamId)

  const requireSession = createMiddleware<{ Variables: AuthVariables }>(async (c, next) => {
    if (!c.get('sessionId') || c.get('cliToken') || c.get('agentRun')) {
      throw new AppError(403, 'session_required', 'Sign in to the app to manage bot permissions')
    }
    await next()
  })

  app.use('*', async (c, next) => {
    c.header('Cache-Control', 'no-store')
    await next()
  })
  app.use('*', requireAuth, requireSession)

  app.get('/capabilities', (c) => c.json({ connectionPolicies: 1 }))

  // The answer the app sends to a Mexerica Plugins card once it connected, named and enabled it.
  app.post('/:teamId/chat-answer', zv('json', chatAnswerBody), async (c) => {
    const chatAnswer = deps.chatAnswer

    if (!chatAnswer || !(deps.chatConnect ?? chatConnectAvailable)()) {
      throw new AppError(404, 'chat_connect_disabled', 'Connecting from the chat is not available')
    }
    const teamId = c.req.param('teamId')
    const userId = c.get('userId')
    const role = objectId.safeParse(teamId).success ? await deps.role(userId, teamId) : null

    if (!role) throw new AppError(404, 'not_found', 'Conversation not found')

    return c.json(
      await answerChatConnect(
        { ...c.req.valid('json'), userId, teamId, role },
        {
          ...chatAnswer,
          managedConnections: (user, team, teamRole) =>
            deps.managedConnections(user, team, teamRole),
          ownBot: (user, team, bot) => deps.ownBot(user, team, bot),
          store: deps.store,
        },
      ),
    )
  })

  app.use('/:teamId/bots/:botId/*', async (c, next) => {
    const { teamId, botId } = c.req.param()
    const userId = c.get('userId')
    const role = objectId.safeParse(teamId).success ? await deps.role(userId, teamId) : null

    if (!role || !(await deps.ownBot(userId, teamId, botId))) {
      throw new AppError(404, 'not_found', 'Bot not found')
    }
    await deps.prepareBot?.(userId, teamId, botId)
    c.set('teamRole', role)
    await next()
  })

  app.route('/', createBotAccessRoutes(roleOf))

  const view = async (teamId: string, botId: string, connection: ManagedConnection) => {
    const policy = await deps.store.read({ teamId, botId, connection: connection.connection })
    const current: PolicyView = policy ?? { mode: 'unset', effects: [], revision: 0 }

    return {
      ...connection,
      applicableEffects: applicableEffects(connection),
      policy: current,
    }
  }

  app.get('/:teamId/bots/:botId/connections', async (c) => {
    const { teamId, botId } = c.req.param()
    const connections = await deps.managedConnections(c.get('userId'), teamId, c.get('teamRole'), {
      team: c.req.query('spaces') === 'team',
    })
    const project = await deps.projectBot?.(teamId, botId)

    return c.json({
      version: 1,
      connections: await Promise.all(
        connections
          .filter((each) => !project || !ofThePerson(each))
          .map((each) => view(teamId, botId, each)),
      ),
    })
  })

  app.put(
    '/:teamId/bots/:botId/connections/:connection',
    zv('json', connectionPolicyWrite),
    async (c) => {
      const { teamId, botId } = c.req.param()
      const userId = c.get('userId')
      const ref = connectionRef.safeParse(c.req.param('connection'))
      const connection =
        ref.success &&
        (await deps.managedConnections(userId, teamId, c.get('teamRole'), { team: true })).find(
          (each) => each.connection === ref.data.key,
        )

      if (!connection) throw new AppError(404, 'not_found', 'Connection not found')
      const write = c.req.valid('json')

      if (
        write.mode !== 'none' &&
        ofThePerson(connection) &&
        (await deps.projectBot?.(teamId, botId))
      )
        throw new AppError(404, 'not_found', 'Connection not found')
      const policy = policyFromWrite(write, applicableEffects(connection))

      if ('unsupported' in policy) {
        throw new AppError(
          400,
          'connection_policy_effect_unsupported',
          'This connection cannot tell these actions apart',
          { effects: policy.unsupported },
        )
      }
      const saved = await deps.store.save(
        { teamId, botId, connection: connection.connection },
        policy,
        write.revision,
        userId,
      )

      if (!saved) {
        throw new AppError(
          409,
          'connection_policy_changed',
          'These permissions changed; reload them and try again',
        )
      }

      return c.json({ policy: saved })
    },
  )

  return app
}
