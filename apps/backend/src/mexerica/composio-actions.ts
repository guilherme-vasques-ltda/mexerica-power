import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import { catalogConnectionKey, classifyTool, recheck, toolSchema } from './composio-action-parts'
import { PERSONAL_ROWS, composioConnections, ownedComposioConnection } from './composio-connections'
import { diagnosedCatalogError } from './composio-diagnostics'
import { isLiveConnection, redactGenericKeyResult } from './composio-generic-keys'
import { liveCatalogRow, liveCatalogRows } from './composio-google-live'
import { assertCurrentConnection } from './composio-google-migrated'
import { allowedCatalogAction } from './composio-google-toolkits'
import { catalogOwner } from './composio-id-case'
import { redactPersonalKeyError } from './composio-personal-key'
import { executeProjectAction } from './composio-project-tools'
import {
  reachableCatalogConnection,
  restrictedCatalogAction,
  verifyCatalogAccount,
} from './composio-restricted-tools'
import {
  leavingAmong,
  listedTeamConnection,
  listedTeamConnections,
} from './composio-team-connections'
import { authorizeConnectionDispatch, mongoConnectionPolicyStore } from './connection-policy-store'

import type { CatalogBot, CatalogTool } from './composio-action-parts'
import type { ComposioConnection, Request } from './composio-connections'
import type { ClassifiedAction, ConnectionEffect } from './connection-policy'
import type { ConnectionPolicyStore } from './connection-policy-store'
import type { ObjectId } from 'mongodb'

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
  /** started: the call may have run, its outcome is unknown. */
  outcome: 'started' | 'denied' | 'succeeded' | 'failed'
  at: Date
}

const actionLog = () => db().collection<ActionLog>('mexerica_composio_action_log')
const actionRate = () =>
  db().collection<{ _id: string; count: number; expiresAt: Date }>('mexerica_composio_action_rate')
let logIndexes: Promise<unknown> | undefined

function logReady() {
  logIndexes ??= Promise.all([
    actionLog().createIndex({ teamId: 1, connectionId: 1, at: -1 }),
    actionRate().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    actionLog().createIndex({ at: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 }),
  ]).catch((error: unknown) => {
    logIndexes = undefined
    throw error
  })

  return logIndexes
}

export function createCatalogActions(
  deps: {
    request?: Request
    store?: ConnectionPolicyStore
    now?: () => number
    projectConnectors?: boolean
    braveQuery?: boolean
    genericKeys?: boolean
    migrated?: readonly string[]
  } = {},
) {
  const request: Request = deps.request ?? composioRequest
  const store = deps.store ?? mongoConnectionPolicyStore
  const now = deps.now ?? Date.now
  const projectConnectors = deps.projectConnectors ?? config.byos.mexericaComposioProjectConnectors
  const { braveQuery, genericKeys, migrated } = deps
  const reachableToolkit = (row: ComposioConnection) =>
    reachableCatalogConnection(row, projectConnectors, braveQuery, genericKeys, migrated)

  /**
   * Every attempt takes a slot first, refused ones too, in one atomic counter that every
   * server replica shares, before anything reaches Composio.
   */
  async function rateLimit(bot: CatalogBot) {
    await logReady()
    const minute = Math.floor(now() / 60_000)
    const slot = await actionRate().findOneAndUpdate(
      { _id: `${bot.teamId}:${bot.ownerUserId}:${String(minute)}` },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((minute + 2) * 60_000) } },
      { upsert: true, returnDocument: 'after' },
    )
    const recent = (slot?.count ?? 1) - 1

    if (recent >= RATE_LIMIT_PER_MINUTE) {
      throw new AppError(
        429,
        'composio_catalog_rate_limited',
        'Too many catalog actions; wait a minute',
      )
    }
  }

  /** A personal or listed team connection with this bot's current choice. */
  async function reachableWithPolicy(bot: CatalogBot, id: string) {
    const { teamId, userId, owns } = await catalogOwner(bot.teamId, bot.ownerUserId)
    const own = await liveCatalogRow(await ownedComposioConnection(teamId, userId, id))
    const connection = own
      ? owns(own)
        ? own
        : null
      : await listedTeamConnection(teamId, userId, id)
    const policy =
      connection && reachableToolkit(connection)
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

    return { connection, policy }
  }

  const reachable = async (bot: CatalogBot, id: string) =>
    (await reachableWithPolicy(bot, id)).connection

  /** Every connection this bot may use now, optionally of one service. */
  async function granted(bot: Omit<CatalogBot, 'stillAllowed'>, toolkit?: string) {
    const { teamId, userId, owns } = await catalogOwner(bot.teamId, bot.ownerUserId)
    const rows = await composioConnections()
      .find({ teamId, userId, ...PERSONAL_ROWS, ...(toolkit ? { toolkit } : {}) })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    const leaving = (await leavingAmong([userId])).size
    const usable = (row: ComposioConnection) => !leaving && owns(row) && reachableToolkit(row)
    const team = (await listedTeamConnections(teamId, userId, toolkit)).filter(reachableToolkit)
    const open = await Promise.all(
      [...(await liveCatalogRows(rows.filter(usable))), ...team].map(async (row) => {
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

  async function execute(
    bot: CatalogBot,
    args: {
      connection: string
      action: string
      arguments: Record<string, unknown>
      locale?: string
    },
  ) {
    await rateLimit(bot)
    const connection = await reachable(bot, args.connection)

    return await executeFor(bot, args, connection).catch((error: unknown) => {
      throw diagnosedCatalogError(error, connection, args.locale)
    })
  }

  async function executeFor(
    bot: CatalogBot,
    args: { action: string; arguments: Record<string, unknown> },
    connection: ComposioConnection,
  ) {
    allowedCatalogAction(connection, args.action)
    const restricted = restrictedCatalogAction(connection, args.action, args.arguments)
    const action: CatalogTool = restricted
      ? {
          slug: restricted.slug,
          version: restricted.version,
          toolkit: { slug: connection.toolkit },
        }
      : await tool(args.action)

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
    if (!isLiveConnection(connection) || !(await verifyCatalogAccount(request, connection))) {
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
    const classified: ClassifiedAction = {
      effects: restricted ? ['read'] : classifyTool(action.tags),
      verified: true,
    }

    const entry = await actionLog().insertOne({
      teamId: bot.teamId,
      connectionId: connection._id,
      ownerUserId: bot.ownerUserId,
      botId: bot.botId,
      toolkit: connection.toolkit,
      action: action.slug,
      effects: classified.effects,
      outcome: 'started',
      at: new Date(now()),
    })
    let outcome: ActionLog['outcome'] = 'denied'

    try {
      await recheck(bot, connection)
      await assertCurrentConnection(connection, bot.ownerUserId)

      return await authorizeConnectionDispatch(
        { teamId: bot.teamId, botId: bot.botId, connection: catalogConnectionKey(connection._id) },
        classified,
        async () => {
          await recheck(bot, connection, true)
          await assertCurrentConnection(connection, bot.ownerUserId)
          // Until Composio answers, whether the action ran is unknown.
          outcome = 'started'
          const call = () =>
            request<{ successful?: boolean; data?: unknown; error?: unknown }>(
              'POST',
              `/tools/execute/${encodeURIComponent(action.slug)}`,
              {
                connected_account_id: connection.composioAccountId,
                user_id: connection.composioUserId,
                arguments: args.arguments,
                ...(action.version ? { version: action.version } : {}),
              },
            )
          const raw: { successful?: boolean; data?: unknown; error?: unknown } = restricted
            ? await executeProjectAction(request, connection, restricted)
            : connection.genericKey
              ? await call().catch((error: unknown) => {
                  throw redactPersonalKeyError(error)
                })
              : await call()
          const result = connection.genericKey ? redactGenericKeyResult(raw) : raw

          // A cut or malformed answer does not say whether the action ran.
          if (typeof result.successful !== 'boolean') {
            throw new AppError(
              502,
              'composio_outcome_unknown',
              'The action may have run; check before running it again',
            )
          }
          outcome = result.successful ? 'succeeded' : 'failed'

          return { connection, action, effects: classified.effects, result }
        },
        store,
      )
    } finally {
      await actionLog()
        .updateOne({ _id: entry.insertedId }, { $set: { outcome } })
        .catch(() => {})
    }
  }

  return { rateLimit, reachableWithPolicy, reachable, granted, tool, execute }
}

/** The result as the bot gets it, cut to a size its context can hold. */
