import { randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'

import { createComposioCatalog } from './composio-catalog'
import { composioRevoker } from './composio-connection-revoke'
import { adoptSlot, markMemberRemoved, releaseSlot, reserveSlot } from './composio-connection-slots'
import {
  EXPIRED_SWEEP_BATCH,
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
import {
  configuredPersonalKeyId,
  personalKeyNeedsSetup,
  personalKeyToolkit,
  preparedPersonalKeyConfig,
  redactPersonalKeyError,
  waitsForRestrictedDispatch,
} from './composio-personal-key'

import type {
  Catalog,
  ComposioConnection,
  PendingConnection,
  Request,
} from './composio-connections'
import type { PersonalKeyConfigs } from './composio-personal-key'

export function createComposioConnectionStore(
  deps: {
    request?: Request
    catalog?: Catalog
    authConfigId?: typeof composioAuthConfigId
    personalKeyConfigs?: PersonalKeyConfigs
  } = {},
) {
  const request: Request = deps.request ?? composioRequest
  const catalog = deps.catalog ?? createComposioCatalog()
  const authConfig = deps.authConfigId ?? composioAuthConfigId
  const keyConfigs = deps.personalKeyConfigs ?? config.byos.mexericaComposioPersonalKeyConfigs

  const deleteAccount = (accountId: string) =>
    deleteComposioAccountWith(request, accountId).catch((error: unknown) => {
      throw redactPersonalKeyError(error)
    })

  const { revokePending, retire, recordAccount } = composioRevoker(deleteAccount)

  async function start(args: {
    teamId: string
    userId: string
    toolkit: string
    reconnect?: string
    personalKey?: true
  }) {
    const callbackUrl = composioConnectionCallbackUrl()

    if (!callbackUrl) {
      throw new AppError(
        503,
        'composio_connections_not_configured',
        'Connecting catalog services is not configured on this server',
      )
    }
    const { teamId, userId, toolkit, personalKey } = args
    const personalToolkit = personalKey && personalKeyToolkit(toolkit) ? toolkit : undefined
    const preparedId = personalToolkit && configuredPersonalKeyId(keyConfigs, personalToolkit)

    if (personalKey ? !preparedId : waitsForRestrictedDispatch(toolkit)) {
      throw personalKeyNeedsSetup()
    }
    await ready()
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
    }
    await revokePending({}, EXPIRED_SWEEP_BATCH)
    const service = await catalog.findService(toolkit)

    if (service.authState !== (personalKey ? 'personal_key' : 'composio_managed')) {
      throw personalKeyNeedsSetup()
    }
    const authConfigId =
      personalToolkit && preparedId
        ? await preparedPersonalKeyConfig(request, personalToolkit, preparedId)
        : await authConfig(toolkit)
    const state = randomBytes(32).toString('base64url')
    const openedAt = new Date()
    const expiresAt = new Date(openedAt.getTime() + PENDING_TTL_MS)

    const reserved: PendingConnection = {
      _id: state,
      teamId,
      userId,
      toolkit,
      serviceName: service.name,
      composioAccountId: '',
      authConfigId,
      ...(personalKey ? { personalKey } : {}),
      ...(reconnectOf ? { reconnectOf } : {}),
      openedAt,
      expiresAt,
    }

    await reserveSlot(reserved)
    const link = await request<{ redirect_url?: unknown; connected_account_id?: unknown }>(
      'POST',
      '/connected_accounts/link',
      {
        auth_config_id: authConfigId,
        user_id: composioUserIdFor(teamId, userId),
        callback_url: `${callbackUrl}?state=${state}`,
      },
    ).catch(async (error: unknown) => {
      if (personalKey) throw redactPersonalKeyError(error)
      await pendingConnections().deleteOne({ _id: state, composioAccountId: '' })
      throw error
    })
    const created = link.connected_account_id
    let opened: ReturnType<typeof connectLink> | undefined
    let invalid: AppError | undefined

    try {
      opened = connectLink(link)
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      invalid = error
    }
    const accountId = opened?.accountId ?? (typeof created === 'string' ? created : '')

    const slot = accountId ? await recordAccount(reserved, accountId) : null

    if (!opened || !slot) {
      if (slot) await retire(slot)
      if (!accountId) await pendingConnections().deleteOne({ _id: state, composioAccountId: '' })
      throw (
        invalid ?? new AppError(404, 'composio_connection_not_found', 'No connection is waiting')
      )
    }

    return { state, authorizeUrl: opened.authorizeUrl, expiresAt: expiresAt.toISOString() }
  }

  async function complete(args: {
    teamId: string
    userId: string
    state: string
    code: string
    asNew?: boolean
  }): Promise<ComposioConnection> {
    await ready()
    await revokePending({}, EXPIRED_SWEEP_BATCH)
    // Claimed, not removed: the account stays referenced until it is a connection or revoked.
    const pending = await pendingConnections().findOneAndUpdate(
      {
        _id: args.state,
        teamId: args.teamId,
        userId: args.userId,
        codeHash: sha256(args.code),
        composioAccountId: { $ne: '' },
        processing: { $ne: true },
        cancelled: { $ne: true },
        revokingAt: { $exists: false },
        expiresAt: { $gt: new Date() },
      },
      { $set: { processing: true } },
      { returnDocument: 'after' },
    )

    if (!pending) {
      throw new AppError(404, 'composio_connection_not_ready', 'No connection is waiting')
    }
    if (
      waitsForRestrictedDispatch(pending.toolkit) &&
      (!pending.personalKey ||
        !personalKeyToolkit(pending.toolkit) ||
        configuredPersonalKeyId(keyConfigs, pending.toolkit) !== pending.authConfigId)
    ) {
      await retire(pending)
      throw personalKeyNeedsSetup()
    }
    const verified = await verifiedComposioAccount(request, pending).catch(
      async (error: unknown) => {
        await releaseSlot(pending)
        throw pending.personalKey ? redactPersonalKeyError(error) : error
      },
    )

    if (!verified) {
      await retire(pending)
      throw new AppError(400, 'composio_not_connected', 'The account was not connected')
    }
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
      await releaseSlot(pending)
      throw new AppError(
        409,
        'composio_identity_mismatch',
        'Another account was connected; add it as a new connection instead',
      )
    }
    const now = new Date()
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
    // A reconnection never touches the record it replaces: only the member removes it.
    const refused = await adoptSlot(pending, connection).catch(async (error: unknown) => {
      await releaseSlot(pending)
      throw error
    })

    if (refused) {
      await retire(pending)
      throw refused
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

  async function removeAll(userId: string) {
    const filter = { userId }

    // The user is marked first, so no request still in flight takes a slot or adopts
    // one; then attempts are stopped, and a late account is revoked by its start.
    await markMemberRemoved(userId)
    for (const row of await pendingConnections()
      .find(filter, { projection: { _id: 1 } })
      .toArray()) {
      await pendingConnections().updateOne(
        { _id: row._id },
        { $set: { cancelled: true, expiresAt: new Date(0) } },
      )
    }
    const rows = await composioConnections()
      .find(filter, { projection: { composioAccountId: 1 } })
      .toArray()

    for (const row of rows) {
      await deleteAccount(row.composioAccountId)
      await composioConnections().deleteOne({ _id: row._id })
    }
    await revokePending(filter)
  }

  /** Revokes attempts that expired or were stopped; runs on a timer and on each request. */
  async function sweep() {
    await ready()
    await revokePending({}, EXPIRED_SWEEP_BATCH)
  }

  return { start, callback: mintCompletionCode, complete, remove, removeAll, sweep }
}

let defaultStore: ReturnType<typeof createComposioConnectionStore> | undefined

/** Account deletion: every catalog connection of the member goes, here and at Composio. */
export function deleteAllComposioConnections(userId: string) {
  defaultStore ??= createComposioConnectionStore()

  return defaultStore.removeAll(userId)
}
