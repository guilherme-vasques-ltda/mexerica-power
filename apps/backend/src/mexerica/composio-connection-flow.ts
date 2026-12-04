import { randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { createComposioCatalog } from './composio-catalog'
import { composioRevoker } from './composio-connection-revoke'
import {
  MAX_CONNECTIONS_PER_MEMBER,
  EXPIRED_SWEEP_BATCH,
  MAX_PENDING_PER_MEMBER,
  PENDING_TTL_MS,
  composioConnectionCallbackUrl,
  composioConnections,
  composioUserIdFor,
  connectLink,
  deleteComposioAccountWith,
  mintCompletionCode,
  pendingConnections,
  ready,
  sha256,
  verifiedComposioAccount,
} from './composio-connections'

import type {
  Catalog,
  ComposioConnection,
  PendingConnection,
  Request,
} from './composio-connections'

export function createComposioConnectionStore(
  deps: { request?: Request; catalog?: Catalog; authConfigId?: typeof composioAuthConfigId } = {},
) {
  const request: Request = deps.request ?? composioRequest
  const catalog = deps.catalog ?? createComposioCatalog()
  const authConfig = deps.authConfigId ?? composioAuthConfigId

  const deleteAccount = (accountId: string) => deleteComposioAccountWith(request, accountId)

  const { revokePending, revokeLater } = composioRevoker(deleteAccount)

  async function start(args: {
    teamId: string
    userId: string
    toolkit: string
    reconnect?: string
  }) {
    const callbackUrl = composioConnectionCallbackUrl()

    if (!callbackUrl) {
      throw new AppError(
        503,
        'composio_connections_not_configured',
        'Connecting catalog services is not configured on this server',
      )
    }
    await ready()
    const { teamId, userId, toolkit } = args
    let reconnectOf: ObjectId | undefined

    if (args.reconnect !== undefined) {
      const existing = ObjectId.isValid(args.reconnect)
        ? await composioConnections().findOne({
            _id: new ObjectId(args.reconnect),
            teamId,
            userId,
          })
        : null

      if (!existing || existing.toolkit !== toolkit) {
        throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
      }
      reconnectOf = existing._id
    } else if (
      (await composioConnections().countDocuments({ teamId, userId })) >= MAX_CONNECTIONS_PER_MEMBER
    ) {
      throw new AppError(409, 'composio_connection_limit', 'Too many catalog connections')
    }
    await revokePending({ expiresAt: { $lte: new Date() } }, EXPIRED_SWEEP_BATCH)
    const service = await catalog.findService(toolkit)

    if (service.authState !== 'composio_managed') {
      throw new AppError(
        409,
        'composio_service_needs_setup',
        'This service cannot be connected from the catalog yet',
      )
    }
    const authConfigId = await authConfig(toolkit)
    const state = randomBytes(32).toString('base64url')
    const expiresAt = new Date(Date.now() + PENDING_TTL_MS)

    // The slot is taken before Composio creates anything, then counted, so parallel
    // starts can never leave more than the limit in progress.
    await pendingConnections().insertOne({
      _id: state,
      teamId,
      userId,
      toolkit,
      serviceName: service.name,
      composioAccountId: '',
      authConfigId,
      ...(reconnectOf ? { reconnectOf } : {}),
      expiresAt,
    })
    if (
      (await pendingConnections().countDocuments({
        teamId,
        userId,
        expiresAt: { $gt: new Date() },
      })) > MAX_PENDING_PER_MEMBER
    ) {
      await pendingConnections().deleteOne({ _id: state })
      throw new AppError(
        429,
        'composio_connection_pending_limit',
        'Too many connections in progress',
      )
    }
    const link = await request<{ redirect_url?: unknown; connected_account_id?: unknown }>(
      'POST',
      '/connected_accounts/link',
      {
        auth_config_id: authConfigId,
        user_id: composioUserIdFor(teamId, userId),
        callback_url: `${callbackUrl}?state=${state}`,
      },
    ).catch(async (error: unknown) => {
      await pendingConnections().deleteOne({ _id: state })
      throw error
    })
    let accountId: string
    let authorizeUrl: string

    try {
      ;({ accountId, authorizeUrl } = connectLink(link))
    } catch (error) {
      const created = link.connected_account_id

      if (typeof created === 'string' && created) {
        await pendingConnections().updateOne(
          { _id: state },
          { $set: { composioAccountId: created, expiresAt: new Date() } },
        )
      } else {
        await pendingConnections().deleteOne({ _id: state })
      }
      throw error
    }

    await pendingConnections().updateOne({ _id: state }, { $set: { composioAccountId: accountId } })

    return { state, authorizeUrl, expiresAt: expiresAt.toISOString() }
  }

  async function complete(args: {
    teamId: string
    userId: string
    state: string
    code: string
    asNew?: boolean
  }): Promise<ComposioConnection> {
    await ready()
    await revokePending({ expiresAt: { $lte: new Date() } }, EXPIRED_SWEEP_BATCH)
    const pending = await pendingConnections().findOneAndDelete({
      _id: args.state,
      teamId: args.teamId,
      userId: args.userId,
      codeHash: sha256(args.code),
      expiresAt: { $gt: new Date() },
    })

    if (!pending) {
      throw new AppError(404, 'composio_connection_not_ready', 'No connection is waiting')
    }
    const verified = await verifiedComposioAccount(request, pending).catch(
      async (error: unknown) => {
        await pendingConnections().insertOne(pending)
        throw error
      },
    )

    if (!verified) {
      await revokeLater(pending)
      throw new AppError(400, 'composio_not_connected', 'The account was not connected')
    }
    const now = new Date()
    // A display name does not prove the same account, so a reconnection is always a new
    // record: no bot keeps a permission given to the account it replaces.
    const previous =
      pending.reconnectOf && !args.asNew
        ? await composioConnections().findOne({
            _id: pending.reconnectOf,
            teamId: pending.teamId,
            userId: pending.userId,
          })
        : null

    if (
      previous &&
      previous.identity !== null &&
      verified.identity !== null &&
      previous.identity !== verified.identity
    ) {
      await pendingConnections().insertOne(pending)
      throw new AppError(
        409,
        'composio_identity_mismatch',
        'Another account was connected; add it as a new connection instead',
      )
    }
    const connection: ComposioConnection = {
      _id: new ObjectId(),
      teamId: pending.teamId,
      userId: pending.userId,
      space: 'personal',
      toolkit: pending.toolkit,
      serviceName: pending.serviceName,
      composioUserId: composioUserIdFor(pending.teamId, pending.userId),
      composioAccountId: pending.composioAccountId,
      authConfigId: pending.authConfigId,
      identity: verified.identity,
      status: 'active',
      createdAt: now,
      updatedAt: now,
    }

    // Saved first, then counted: parallel completions can never stay above the limit.
    await composioConnections().insertOne(connection)
    if (
      (await composioConnections().countDocuments({
        teamId: pending.teamId,
        userId: pending.userId,
      })) > MAX_CONNECTIONS_PER_MEMBER
    ) {
      await composioConnections().deleteOne({ _id: connection._id })
      await revokeLater(pending)
      throw new AppError(409, 'composio_connection_limit', 'Too many catalog connections')
    }
    // The connection it replaces stays, with its account, until its owner deletes it:
    // a display name does not prove both are the same account.
    if (previous) {
      await composioConnections().updateOne(
        { _id: previous._id, composioAccountId: previous.composioAccountId },
        { $set: { status: 'needs_reconnect', updatedAt: now } },
      )
    }

    return connection
  }

  async function remove(teamId: string, userId: string, id: string) {
    const connection = ObjectId.isValid(id)
      ? await composioConnections().findOne({ _id: new ObjectId(id), teamId, userId })
      : null

    if (!connection) {
      throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
    }
    await deleteAccount(connection.composioAccountId)
    await composioConnections().deleteOne({ _id: connection._id })
  }

  async function removeAll(filter: { userId: string; teamId?: string }) {
    const rows = await composioConnections()
      .find(filter, { projection: { composioAccountId: 1 } })
      .toArray()

    for (const row of rows) {
      await deleteAccount(row.composioAccountId)
      await composioConnections().deleteOne({ _id: row._id })
    }
    await revokePending(filter)
  }

  return { start, callback: mintCompletionCode, complete, remove, removeAll }
}

let defaultStore: ReturnType<typeof createComposioConnectionStore> | undefined

/** Account deletion: every catalog connection of the member goes, here and at Composio. */
export function deleteAllComposioConnections(userId: string) {
  defaultStore ??= createComposioConnectionStore()

  return defaultStore.removeAll({ userId })
}
