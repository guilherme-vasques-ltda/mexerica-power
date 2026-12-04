import { ObjectId } from 'mongodb'

import { composioRequest } from '@/lib/composio'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { catalogConnectionKey, classifyTool, toolSchema } from './composio-action-parts'
import { composioConnections } from './composio-connections'
import { authorizeConnectionDispatch, mongoConnectionPolicyStore } from './connection-policy-store'

import type { CatalogBot, CatalogTool } from './composio-action-parts'
import type { ComposioConnection, Request } from './composio-connections'
import type { ClassifiedAction, ConnectionEffect } from './connection-policy'
import type { ConnectionPolicyStore } from './connection-policy-store'

export {
  actionSlug,
  boundedResult,
  catalogConnectionKey,
  classifyTool,
  resolveCatalogBot,
} from './composio-action-parts'
export type { CatalogBot } from './composio-action-parts'

export const RATE_LIMIT_PER_MINUTE = 60

type ActionLog = {
  teamId: string
  connectionId: ObjectId
  ownerUserId: string
  botId: string
  toolkit: string
  action: string
  effects: ConnectionEffect[] | null
  outcome: 'succeeded' | 'failed'
  at: Date
}

const actionLog = () => db().collection<ActionLog>('mexerica_composio_action_log')
let logIndexes: Promise<unknown> | undefined

async function recordAction(entry: ActionLog) {
  logIndexes ??= Promise.all([
    actionLog().createIndex({ teamId: 1, connectionId: 1, at: -1 }),
    actionLog().createIndex({ at: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 }),
  ]).catch((error: unknown) => {
    logIndexes = undefined
    throw error
  })
  await logIndexes
  await actionLog().insertOne(entry)
}

export function createCatalogActions(
  deps: {
    request?: Request
    store?: ConnectionPolicyStore
    now?: () => number
  } = {},
) {
  const request: Request = deps.request ?? composioRequest
  const store = deps.store ?? mongoConnectionPolicyStore
  const now = deps.now ?? Date.now
  const windows = new Map<string, { start: number; count: number }>()

  function rateLimit(bot: CatalogBot) {
    const key = `${bot.teamId}:${bot.ownerUserId}`
    const at = now()
    const window = windows.get(key)

    if (!window || at - window.start >= 60_000) {
      if (windows.size > 10_000) windows.clear()
      windows.set(key, { start: at, count: 1 })

      return
    }
    if (++window.count > RATE_LIMIT_PER_MINUTE) {
      throw new AppError(
        429,
        'composio_catalog_rate_limited',
        'Too many catalog actions; wait a minute',
      )
    }
  }

  /** The member's own connection, when this bot holds a choice for it other than none. */
  async function reachable(bot: CatalogBot, id: string): Promise<ComposioConnection> {
    const connection = ObjectId.isValid(id)
      ? await composioConnections().findOne({
          _id: new ObjectId(id),
          teamId: bot.teamId,
          userId: bot.ownerUserId,
        })
      : null
    const policy = connection
      ? await store.read({
          teamId: bot.teamId,
          botId: bot.botId,
          connection: catalogConnectionKey(connection._id),
        })
      : null

    if (!connection || !policy || policy.mode === 'none') {
      throw new AppError(
        403,
        'connection_policy_denied',
        'This connection is not enabled for this bot',
      )
    }

    return connection
  }

  /** Every connection this bot may use now, optionally of one service. */
  async function granted(bot: CatalogBot, toolkit?: string) {
    const rows = await composioConnections()
      .find({
        teamId: bot.teamId,
        userId: bot.ownerUserId,
        ...(toolkit ? { toolkit } : {}),
      })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    const open = await Promise.all(
      rows.map(async (row) => {
        const policy = await store.read({
          teamId: bot.teamId,
          botId: bot.botId,
          connection: catalogConnectionKey(row._id),
        })

        return policy && policy.mode !== 'none' ? row : null
      }),
    )

    return open.filter((row) => row !== null)
  }

  async function tool(slug: string): Promise<CatalogTool> {
    const parsed = toolSchema.safeParse(
      await request<unknown>('GET', `/tools/${encodeURIComponent(slug)}`),
    )

    if (!parsed.success || parsed.data.slug !== slug) {
      throw new AppError(502, 'composio_request_failed', 'Composio returned an invalid action')
    }

    return parsed.data
  }

  async function activeAccount(connection: ComposioConnection) {
    const account = await request<{
      status?: string
      user_id?: string
      toolkit?: { slug?: string }
      auth_config?: { id?: string }
    }>('GET', `/connected_accounts/${encodeURIComponent(connection.composioAccountId)}`)

    return (
      account.status === 'ACTIVE' &&
      account.user_id === connection.composioUserId &&
      account.toolkit?.slug === connection.toolkit &&
      account.auth_config?.id === connection.authConfigId
    )
  }

  async function execute(
    bot: CatalogBot,
    args: { connection: string; action: string; arguments: Record<string, unknown> },
  ) {
    rateLimit(bot)
    const connection = await reachable(bot, args.connection)
    const action = await tool(args.action)

    if (action.toolkit.slug !== connection.toolkit) {
      throw new AppError(
        400,
        'composio_action_wrong_service',
        'This action belongs to another service than the connection',
      )
    }
    if (action.no_auth) {
      throw new AppError(
        400,
        'composio_action_not_allowed',
        'Actions without an account do not run here',
      )
    }
    if (connection.status !== 'active' || !(await activeAccount(connection))) {
      await composioConnections().updateOne(
        { _id: connection._id, composioAccountId: connection.composioAccountId },
        { $set: { status: 'needs_reconnect', updatedAt: new Date() } },
      )
      throw new AppError(
        409,
        'composio_reconnect_required',
        'This connection must be reconnected by its owner',
      )
    }
    const classified: ClassifiedAction = { effects: classifyTool(action.tags), verified: true }

    return authorizeConnectionDispatch(
      { teamId: bot.teamId, botId: bot.botId, connection: catalogConnectionKey(connection._id) },
      classified,
      async () => {
        let outcome: ActionLog['outcome'] = 'failed'

        try {
          const result = await request<{ successful?: boolean; data?: unknown; error?: unknown }>(
            'POST',
            `/tools/execute/${encodeURIComponent(action.slug)}`,
            {
              connected_account_id: connection.composioAccountId,
              user_id: connection.composioUserId,
              arguments: args.arguments,
              ...(action.version ? { version: action.version } : {}),
            },
          )

          outcome = result.successful ? 'succeeded' : 'failed'

          return { connection, action, effects: classified.effects, result }
        } finally {
          await recordAction({
            teamId: bot.teamId,
            connectionId: connection._id,
            ownerUserId: bot.ownerUserId,
            botId: bot.botId,
            toolkit: connection.toolkit,
            action: action.slug,
            effects: classified.effects,
            outcome,
            at: new Date(),
          }).catch(() => {})
        }
      },
      store,
    )
  }

  return { reachable, granted, tool, execute }
}

/** The result as the bot gets it, cut to a size its context can hold. */
