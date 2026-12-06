import { randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { pauseComposioTriggersForAccount } from '@/lib/agent/trigger-service/composio'
import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'
import { personalCredentials } from '@/models'

import { createComposioCatalog } from './composio-catalog'
import { composioRevoker } from './composio-connection-revoke'
import { adoptSlot, releaseSlot, reserveSlot } from './composio-connection-slots'
import {
  EXPIRED_SWEEP_BATCH,
  PENDING_TTL_MS,
  composioConnectionCallbackUrl,
  composioConnections,
  composioUserIdFor,
  connectLink,
  deleteComposioAccountWith,
  discardReservation,
  mintCompletionCode,
  ownedComposioConnection,
  pendingConnections,
  ready,
  sha256,
  validComposioAccountId,
  verifiedComposioAccount,
} from './composio-connections'
import { normalizeId } from './composio-departure-marks'
import {
  canCompleteGenericKey,
  genericKeyConfigFor,
  genericKeyToolkit,
  genericKeysEnabled,
  isGenericKeyPending,
} from './composio-generic-keys'
import { googleToolkitOpen } from './composio-google-toolkits'
import { reconnectComposioId } from './composio-reconnect'
import { teamReconnectWrite } from './composio-team-reconnect'
import { departureRevoker } from './composio-revocation-queue'
import { deleteSetupRequestsOf } from './composio-setup-requests'
import {
  canCompletePersonalKey,
  definitivePersonalKeyRefusal,
  personalKeyNeedsSetup,
  preparedPersonalKeyConfig,
  redactPersonalKeyError,
  requirePersonalKeyConfig,
} from './composio-personal-key'
import { isRestrictedCatalogToolkit } from './composio-project-tools'
import { leavingAmong } from './composio-team-connections'
import { closeAuthorizedBy } from './team-data/sign-in-erasure'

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
    genericKeys?: boolean
  } = {},
) {
  const request: Request = deps.request ?? composioRequest
  const catalog =
    deps.catalog ??
    createComposioCatalog(undefined, {
      genericKeys: () => deps.genericKeys ?? genericKeysEnabled(),
    })
  const authConfig = deps.authConfigId ?? composioAuthConfigId
  const keyConfigs = deps.personalKeyConfigs ?? config.byos.mexericaComposioPersonalKeyConfigs
  const genericKeys = () => deps.genericKeys ?? genericKeysEnabled()

  const deleteAccount = (accountId: string) =>
    deleteComposioAccountWith(request, accountId).catch((error: unknown) => {
      throw redactPersonalKeyError(error)
    })

  const { revokePending, retire, recordAccount, removeAll, removeTeam } = composioRevoker(
    deleteAccount,
    request,
  )

  async function start(args: {
    teamId: string
    userId: string
    toolkit: string
    reconnect?: string
    personalKey?: true
    projectCandidate?: true
    space?: 'team'
  }) {
    const callbackUrl = composioConnectionCallbackUrl()

    if (!callbackUrl) {
      throw new AppError(
        503,
        'composio_connections_not_configured',
        'Connecting catalog services is not configured on this server',
      )
    }
    const { teamId, userId, toolkit, personalKey, projectCandidate } = args
    const genericKey = Boolean(personalKey) && genericKeys() && genericKeyToolkit(toolkit)
    const prepared = personalKey && !genericKey && requirePersonalKeyConfig(keyConfigs, toolkit)

    if (!prepared && !projectCandidate && isRestrictedCatalogToolkit(toolkit)) {
      throw personalKeyNeedsSetup()
    }
    await ready()

    const reconnectOf = await reconnectComposioId(args)

    await revokePending({}, EXPIRED_SWEEP_BATCH)
    const service = await catalog.findService(toolkit)

    if (service.authState !== (personalKey ? 'personal_key' : 'composio_managed')) {
      throw personalKeyNeedsSetup()
    }
    const authConfigId = genericKey
      ? await preparedPersonalKeyConfig(
          request,
          toolkit,
          await genericKeyConfigFor(request, toolkit),
        )
      : prepared
        ? await preparedPersonalKeyConfig(request, prepared.toolkit, prepared.id)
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
      ...(projectCandidate ? { projectCandidate } : {}),
      ...(personalKey ? { personalKey, codeHash: '' } : {}),
      // An earlier build reads this as a key attempt it can never finish: its code hash is empty.
      ...(genericKey ? { genericKey: true as const, personalKeyCodeHash: '' } : {}),
      ...(personalKey || projectCandidate
        ? { personalKeyAlias: `mx-${randomBytes(16).toString('hex')}` }
        : {}),
      ...(reconnectOf ? { reconnectOf } : {}),
      // An earlier build never mints a code for it, so only a team completion adopts it.
      ...(args.space ? { space: args.space, codeHash: '' } : {}),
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
        ...(reserved.personalKeyAlias ? { alias: reserved.personalKeyAlias } : {}),
      },
    ).catch(async (error: unknown) => {
      if (!reserved.personalKeyAlias || definitivePersonalKeyRefusal(error))
        await discardReservation(state)
      throw reserved.personalKeyAlias ? redactPersonalKeyError(error) : error
    })
    const created = link?.connected_account_id
    let opened: ReturnType<typeof connectLink> | undefined
    let invalid: AppError | undefined

    try {
      opened = connectLink(link ?? {})
    } catch (error) {
      if (!(error instanceof AppError)) throw error
      invalid = error
    }
    const accountId = opened?.accountId ?? (validComposioAccountId(created) ? created : '')

    const slot = accountId ? await recordAccount(reserved, accountId) : null

    // The deletion request is saved without the member's lock: one saved while the link was
    // made sends the new account to be revoked. One saved after this check still leaves a row
    // no bot can use, which the hourly sweep closes and revokes.
    const leaving = Boolean(slot && args.space && (await leavingAmong([userId])).size)

    if (!opened || !slot || leaving) {
      if (slot) await retire(slot)
      if (leaving) throw new AppError(403, 'forbidden', 'This account is being deleted')
      if (!accountId && !reserved.personalKeyAlias) await discardReservation(state)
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
    space?: 'team'
  }): Promise<ComposioConnection> {
    await ready()
    await revokePending({}, EXPIRED_SWEEP_BATCH)
    // Claimed, not removed: the account stays referenced until it is a connection or revoked.
    const hash = sha256(args.code)
    const owner = `${normalizeId(args.teamId)}:${normalizeId(args.userId)}`
    const pending = await pendingConnections().findOneAndUpdate(
      {
        _id: args.state,
        $expr: { $eq: [{ $toLower: { $concat: ['$teamId', ':', '$userId'] } }, owner] },
        ...(args.space
          ? { space: args.space, teamCodeHash: hash }
          : {
              space: { $exists: false },
              $or: [
                { personalKey: { $ne: true }, codeHash: hash },
                { personalKey: true, genericKey: { $ne: true }, personalKeyCodeHash: hash },
                { genericKey: true, genericCodeHash: hash },
              ],
            }),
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
    if (!canCompletePersonalKey(keyConfigs, pending)) {
      await retire(pending)
      throw personalKeyNeedsSetup()
    }
    if (!(await canCompleteGenericKey(pending, genericKeys()))) {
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
    const team = pending.space === 'team'
    const previous =
      pending.reconnectOf && !args.asNew
        ? await composioConnections().findOne({
            _id: pending.reconnectOf,
            teamId: normalizeId(pending.teamId),
            userId: normalizeId(pending.userId),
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
      teamId: normalizeId(pending.teamId),
      // A team row has no owner: every read of a server without team connections names one,
      // so it never takes the row for someone's own. Who authorized it is kept apart.
      ...(team
        ? { authorizedBy: normalizeId(pending.userId), memberAllowList: [] }
        : { userId: normalizeId(pending.userId) }),
      space: team ? 'team' : 'personal',
      toolkit: pending.toolkit,
      serviceName: pending.serviceName,
      composioUserId: composioUserIdFor(pending.teamId, pending.userId),
      composioAccountId: pending.composioAccountId,
      authConfigId: pending.authConfigId,
      ...(isGenericKeyPending(pending)
        ? { genericKey: true as const }
        : pending.projectCandidate || pending.personalKey
          ? { projectCandidate: true as const }
          : {}),
      identity: verified.identity,
      status: isGenericKeyPending(pending) ? 'active_key' : 'active',
      createdAt: now,
      updatedAt: now,
    }
    // A personal reconnection never touches the record it replaces: only the member removes it.
    // A team one takes the place of the stopped row it names, unless asked for as a new one.
    const write = await teamReconnectWrite(pending, connection, args.asNew)
    const refused = await adoptSlot(pending, connection, write).catch(async (error: unknown) => {
      await releaseSlot(pending)
      throw error
    })

    if (refused) {
      await retire(pending)
      throw refused
    }
    // A deletion request saved while it was adopted: the row is closed and its account queued.
    // One saved after this check leaves a row no bot can use until the hourly sweep closes it.
    if (team && (await leavingAmong([pending.userId])).size) {
      await closeAuthorizedBy(pending.userId)
      throw new AppError(403, 'forbidden', 'This account is being deleted')
    }

    return connection
  }

  async function remove(teamId: string, userId: string, id: string) {
    const connection = await ownedComposioConnection(teamId, userId, id)

    // A moved Google row whose switch is off stays out of reach, so it is not removed here.
    if (!connection || (connection.migratedFrom && !googleToolkitOpen(connection.toolkit))) {
      throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
    }
    if (connection.migratedFrom) {
      // The older record watched the same account for triggers: they pause before it goes.
      await pauseComposioTriggersForAccount(
        connection.composioAccountId,
        'The account this Trigger watched was disconnected. The Trigger was paused.',
      ).catch((error: unknown) => {
        logError('composio_trigger.pause_on_disconnect_failed', error, {
          provider: connection.toolkit,
        })
      })
    }
    await deleteAccount(connection.composioAccountId)
    if (connection.migratedFrom) {
      await personalCredentials().deleteOne({
        _id: connection.migratedFrom.id,
        composioAccountId: connection.composioAccountId,
      })
    }
    await composioConnections().deleteOne({ _id: connection._id })
  }

  /** Sends the queued revocations of these accounts now; what fails waits for the sweep. */
  const revokeQueued = (accountIds: string[]) =>
    departureRevoker(deleteAccount).processRevocations(accountIds, accountIds.length)

  async function sweep() {
    await ready()
    await revokePending({}, EXPIRED_SWEEP_BATCH)
  }

  async function removeEverythingOf(userId: string) {
    const queued = await removeAll(userId)

    await deleteSetupRequestsOf(userId)
    // Already closed and queued: a provider that fails now leaves them to the queue.
    if (queued.length) await revokeQueued(queued).catch(() => undefined)
  }

  return {
    start,
    callback: mintCompletionCode,
    complete,
    remove,
    removeAll: removeEverythingOf,
    removeTeam,
    revokeQueued,
    sweep,
    catalog,
  }
}

let defaultStore: ReturnType<typeof createComposioConnectionStore> | undefined

export function deleteAllComposioConnections(userId: string) {
  defaultStore ??= createComposioConnectionStore()

  return defaultStore.removeAll(userId)
}

export function deleteTeamComposioConnections(teamId: string) {
  defaultStore ??= createComposioConnectionStore()

  return defaultStore.removeTeam(teamId)
}
