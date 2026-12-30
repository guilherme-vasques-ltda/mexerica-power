// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { actionLog, actionRate, logReady } from './composio-action-log'
import {
  assertPackOpen,
  catalogConnectionKey,
  classifyTool,
  fetchCatalogTool,
  handleCatalogDispatchError,
  recheck,
} from './composio-action-parts'
import { PERSONAL_ROWS, composioConnections, ownedComposioConnection } from './composio-connections'
import { catalogOutcomeUnknown, diagnosedCatalogError } from './composio-diagnostics'
import { isLiveConnection, redactGenericKeyResult } from './composio-generic-keys'
import { liveCatalogRow, liveCatalogRows } from './composio-google-live'
import { assertCurrentConnection } from './composio-google-migrated'
import { allowedCatalogAction } from './composio-google-toolkits'
import { catalogOwner } from './composio-id-case'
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
import { enforceCatalogActionProvenance } from './connector-provenance-catalog'
import { composioThreadReader } from './gmail-reply-source'

import type { ActionLog } from './composio-action-log'
import type { CatalogBot, CatalogTool } from './composio-action-parts'
import type { ComposioConnection, Request } from './composio-connections'
import type { ClassifiedAction } from './connection-policy'
import type { ConnectionPolicyStore } from './connection-policy-store'

export {
  actionSlug,
  boundedResult,
  catalogConnectionKey,
  classifyTool,
  resolveCatalogBot,
  routineAllowsConnection,
} from './composio-action-parts'
export type { CatalogBot } from './composio-action-parts'

export const RATE_LIMIT_PER_MINUTE = 60

async function resolveVisibleConnection(
  teamId: string,
  userId: string,
  owns: (row: ComposioConnection) => boolean,
  id: string,
) {
  const own = await liveCatalogRow(await ownedComposioConnection(teamId, userId, id))

  if (own) return owns(own) ? own : null

  return listedTeamConnection(teamId, userId, id)
}

async function runAuthorizedCatalogAction(params: {
  request: Request
  store: ConnectionPolicyStore
  now: () => number
  bot: CatalogBot
  args: { action: string; arguments: Record<string, unknown> }
  connection: ComposioConnection
}) {
  const { request, store, now, bot, args, connection } = params

  allowedCatalogAction(connection, args.action)
  const restricted = restrictedCatalogAction(connection, args.action, args.arguments)
  const action: CatalogTool = restricted
    ? { slug: restricted.slug, version: restricted.version, toolkit: { slug: connection.toolkit } }
    : await fetchCatalogTool(request, args.action)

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
        const dispatchArgs = await enforceCatalogActionProvenance({
          bot,
          toolkit: connection.toolkit,
          action,
          effects: classified.effects,
          arguments: args.arguments,
          readThread: composioThreadReader(request, connection),
        })

        await assertPackOpen(bot, connection)
        // Until Composio answers, whether the action ran is unknown.
        outcome = 'started'
        const call = () =>
          request<{ successful?: boolean; data?: unknown; error?: unknown }>(
            'POST',
            `/tools/execute/${encodeURIComponent(action.slug)}`,
            {
              connected_account_id: connection.composioAccountId,
              user_id: connection.composioUserId,
              arguments: dispatchArgs,
              ...(action.version ? { version: action.version } : {}),
            },
          )
        const raw: { successful?: boolean; data?: unknown; error?: unknown } = await (
          restricted ? executeProjectAction(request, connection, restricted) : call()
        ).catch((error: unknown) =>
          handleCatalogDispatchError(error, classified, connection, action.slug),
        )
        const result = connection.genericKey ? redactGenericKeyResult(raw) : raw

        // A cut or malformed answer does not say whether the action ran.
        if (typeof result.successful !== 'boolean') throw catalogOutcomeUnknown(null)
        outcome = result.successful ? 'succeeded' : 'failed'

        return { connection, action, effects: classified.effects, result }
      },
      store,
    )
  } finally {
    await actionLog()
      .updateOne({ _id: entry.insertedId }, { $set: { outcome } })
      .catch(() => {
        /* best effort */
      })
  }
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

  async function rateLimit(bot: CatalogBot) {
    await logReady()
    const minute = Math.floor(now() / 60_000)
    const slot = await actionRate().findOneAndUpdate(
      { _id: `${bot.teamId}:${bot.ownerUserId}:${String(minute)}` },
      { $inc: { count: 1 }, $setOnInsert: { expiresAt: new Date((minute + 2) * 60_000) } },
      { upsert: true, returnDocument: 'after' },
    )

    if ((slot?.count ?? 1) - 1 >= RATE_LIMIT_PER_MINUTE) {
      throw new AppError(
        429,
        'composio_catalog_rate_limited',
        'Too many catalog actions; wait a minute',
      )
    }
  }

  async function reachableWithPolicy(bot: CatalogBot, id: string) {
    const { teamId, userId, owns } = await catalogOwner(bot.teamId, bot.ownerUserId)
    const connection = await resolveVisibleConnection(teamId, userId, owns, id)
    const policy =
      connection && reachableToolkit(connection) && routineAllowsConnection(bot, connection.toolkit)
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
    await assertPackOpen(bot, connection)

    return { connection, policy }
  }

  const reachable = async (bot: CatalogBot, id: string) =>
    (await reachableWithPolicy(bot, id)).connection

  /** The connections this member's bots could use, each with whether this one was given it. */
  async function offered(bot: Omit<CatalogBot, 'stillAllowed'>, toolkit?: string) {
    const { teamId, userId, owns } = await catalogOwner(bot.teamId, bot.ownerUserId)
    const rows = await composioConnections()
      .find({ teamId, userId, ...PERSONAL_ROWS, ...(toolkit ? { toolkit } : {}) })
      .sort({ createdAt: 1, _id: 1 })
      .toArray()
    const leaving = (await leavingAmong([userId])).size
    const usable = (row: ComposioConnection) => !leaving && owns(row) && reachableToolkit(row)
    const team = (await listedTeamConnections(teamId, userId, toolkit)).filter(reachableToolkit)

    return await Promise.all(
      [...(await liveCatalogRows(rows.filter(usable))), ...team].map(async (row) => {
        const connection = catalogConnectionKey(row._id)
        const policy = await store.read({ teamId: bot.teamId, botId: bot.botId, connection })

        return { row, given: Boolean(policy && policy.mode !== 'none') }
      }),
    )
  }

  async function granted(bot: Omit<CatalogBot, 'stillAllowed'>, toolkit?: string) {
    const open = await offered(bot, toolkit)
    const enabled = open.flatMap(({ row, given }) =>
      given && routineAllowsConnection(bot, row.toolkit) ? [row] : [],
    )
    const allowed = await bot.packGate?.()

    return allowed ? enabled.filter((row) => allowed(row._id.toHexString())) : enabled
  }

  const tool = (slug: string) => fetchCatalogTool(request, slug)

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

    return await runAuthorizedCatalogAction({ request, store, now, bot, args, connection }).catch(
      (error: unknown) => {
        throw diagnosedCatalogError(error, connection, args.locale)
      },
    )
  }

  return { rateLimit, reachableWithPolicy, reachable, offered, granted, tool, execute }
}

/** The result as the bot gets it, cut to a size its context can hold. */
