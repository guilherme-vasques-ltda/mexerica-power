import { randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { createComposioCatalog } from './composio-catalog'
import {
  MAX_CONNECTIONS_PER_MEMBER,
  EXPIRED_SWEEP_BATCH,
  MAX_PENDING_PER_MEMBER,
  PENDING_TTL_MS,
  composioConnectionCallbackUrl,
  composioConnections,
  composioUserIdFor,
  connectLink,
  displayIdentity,
  deleteComposioAccountWith,
  mintCompletionCode,
  pendingConnections,
  ready,
  sha256,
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

  async function revokePending(filter: Record<string, unknown>, limit = 0) {
    const rows = await pendingConnections()
      .find(filter, { projection: { composioAccountId: 1 } })
      .sort({ expiresAt: 1 })
      .limit(limit)
      .toArray()

    for (const row of rows) {
      try {
        await deleteAccount(row.composioAccountId)
        await pendingConnections().deleteOne({ _id: row._id })
      } catch {
        // Kept until Composio confirms; the next sweep tries again.
      }
    }
  }

  /** Revokes an account no record holds; when Composio fails, a sweep retries it later. */
  async function revokeLater(pending: PendingConnection) {
    try {
      await deleteAccount(pending.composioAccountId)
    } catch {
      const { codeHash: _, ...rest } = pending

      await pendingConnections().replaceOne(
        { _id: pending._id },
        { ...rest, expiresAt: new Date() },
        { upsert: true },
      )
    }
  }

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
    if (
      (await pendingConnections().countDocuments({
        teamId,
        userId,
        expiresAt: { $gt: new Date() },
      })) >= MAX_PENDING_PER_MEMBER
    ) {
      throw new AppError(
        429,
        'composio_connection_pending_limit',
        'Too many connections in progress',
      )
    }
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
    const { accountId, authorizeUrl } = connectLink(
      await request<{ redirect_url?: unknown; connected_account_id?: unknown }>(
        'POST',
        '/connected_accounts/link',
        {
          auth_config_id: authConfigId,
          user_id: composioUserIdFor(teamId, userId),
          callback_url: `${callbackUrl}?state=${state}`,
        },
      ),
    )
    const expiresAt = new Date(Date.now() + PENDING_TTL_MS)

    await pendingConnections().insertOne({
      _id: state,
      teamId,
      userId,
      toolkit,
      serviceName: service.name,
      composioAccountId: accountId,
      authConfigId,
      ...(reconnectOf ? { reconnectOf } : {}),
      expiresAt,
    })

    return { state, authorizeUrl, expiresAt: expiresAt.toISOString() }
  }

  async function verifiedAccount(pending: PendingConnection) {
    const account = await request<{
      status?: string
      user_id?: string
      toolkit?: { slug?: string }
      auth_config?: { id?: string }
      state?: { val?: { displayName?: unknown } }
    }>('GET', `/connected_accounts/${encodeURIComponent(pending.composioAccountId)}`)

    if (
      account.status !== 'ACTIVE' ||
      account.user_id !== composioUserIdFor(pending.teamId, pending.userId) ||
      account.toolkit?.slug !== pending.toolkit ||
      account.auth_config?.id !== pending.authConfigId
    ) {
      return null
    }

    return { identity: displayIdentity(account) }
  }

  async function complete(args: {
    teamId: string
    userId: string
    state: string
    code: string
    asNew?: boolean
  }): Promise<ComposioConnection> {
    await ready()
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
    const verified = await verifiedAccount(pending).catch(async (error: unknown) => {
      await pendingConnections().insertOne(pending)
      throw error
    })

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

    const sameAccount =
      previous !== null && previous.identity !== null && previous.identity === verified.identity

    if (previous && previous.identity !== null && verified.identity !== null && !sameAccount) {
      await pendingConnections().insertOne(pending)
      throw new AppError(
        409,
        'composio_identity_mismatch',
        'Another account was connected; add it as a new connection instead',
      )
    }
    const id = new ObjectId()
    const claimed =
      sameAccount && previous
        ? await composioConnections().findOneAndUpdate(
            {
              _id: previous._id,
              composioAccountId: previous.composioAccountId,
              replacedBy: { $exists: false },
            },
            { $set: { replacedBy: id } },
          )
        : null

    if (sameAccount && !claimed) {
      await revokeLater(pending)
      throw new AppError(409, 'composio_connection_changed', 'The connection changed; try again')
    }
    if (
      (await composioConnections().countDocuments({
        teamId: pending.teamId,
        userId: pending.userId,
        ...(claimed ? { _id: { $ne: claimed._id } } : {}),
      })) >= MAX_CONNECTIONS_PER_MEMBER
    ) {
      if (claimed) {
        await composioConnections().updateOne(
          { _id: claimed._id, replacedBy: id },
          { $unset: { replacedBy: '' } },
        )
      }
      await revokeLater(pending)
      throw new AppError(409, 'composio_connection_limit', 'Too many catalog connections')
    }
    const connection: ComposioConnection = {
      _id: id,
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

    await composioConnections().insertOne(connection)
    if (claimed) {
      try {
        await deleteAccount(claimed.composioAccountId)
        await composioConnections().deleteOne({ _id: claimed._id, replacedBy: id })
      } catch {
        // The old record stays, to be reconnected or deleted, until Composio confirms.
        await composioConnections().updateOne(
          { _id: claimed._id, replacedBy: id },
          { $set: { status: 'needs_reconnect', updatedAt: now }, $unset: { replacedBy: '' } },
        )
      }
    } else if (previous) {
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
