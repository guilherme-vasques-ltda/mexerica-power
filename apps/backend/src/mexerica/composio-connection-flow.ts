import { randomBytes } from 'node:crypto'

import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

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
  reconnectComposioId,
  sha256,
  validComposioAccountId,
  verifiedComposioAccount,
} from './composio-connections'
import {
  canCompleteGenericKey,
  genericKeyConfigFor,
  genericKeyToolkit,
  genericKeysEnabled,
  isGenericKeyPending,
} from './composio-generic-keys'
import { deleteSetupRequests, deleteSetupRequestsOf } from './composio-setup-requests'
import {
  canCompletePersonalKey,
  definitivePersonalKeyRefusal,
  personalKeyNeedsSetup,
  preparedPersonalKeyConfig,
  redactPersonalKeyError,
  requirePersonalKeyConfig,
} from './composio-personal-key'
import { isRestrictedCatalogToolkit } from './composio-project-tools'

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
  const catalog = deps.catalog ?? createComposioCatalog()
  const authConfig = deps.authConfigId ?? composioAuthConfigId
  const keyConfigs = deps.personalKeyConfigs ?? config.byos.mexericaComposioPersonalKeyConfigs
  const genericKeys = () => deps.genericKeys ?? genericKeysEnabled()

  const deleteAccount = (accountId: string) =>
    deleteComposioAccountWith(request, accountId).catch((error: unknown) => {
      throw redactPersonalKeyError(error)
    })

  const { revokePending, retire, recordAccount, removeAll, removeMatching } = composioRevoker(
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

    if (!opened || !slot) {
      if (slot) await retire(slot)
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
  }): Promise<ComposioConnection> {
    await ready()
    await revokePending({}, EXPIRED_SWEEP_BATCH)
    // Claimed, not removed: the account stays referenced until it is a connection or revoked.
    const hash = sha256(args.code)
    const pending = await pendingConnections().findOneAndUpdate(
      {
        _id: args.state,
        teamId: args.teamId,
        userId: args.userId,
        $or: [
          { personalKey: { $ne: true }, codeHash: hash },
          { personalKey: true, genericKey: { $ne: true }, personalKeyCodeHash: hash },
          { genericKey: true, genericCodeHash: hash },
        ],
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
    const connection = await ownedComposioConnection(teamId, userId, id)

    if (!connection) {
      throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
    }
    await deleteAccount(connection.composioAccountId)
    await composioConnections().deleteOne({ _id: connection._id })
  }

  async function sweep() {
    await ready()
    await revokePending({}, EXPIRED_SWEEP_BATCH)
  }

  async function removeEverythingOf(userId: string) {
    await removeAll(userId)
    await deleteSetupRequestsOf(userId)
  }

  async function removeFromTeam(teamId: string, userId: string) {
    await removeMatching({ teamId, userId })
    await deleteSetupRequests({ teamId, userId })
  }

  async function removeTeam(teamId: string) {
    await removeMatching({ teamId })
    await deleteSetupRequests({ teamId })
  }

  return {
    start,
    callback: mintCompletionCode,
    complete,
    remove,
    removeAll: removeEverythingOf,
    removeFromTeam,
    removeTeam,
    sweep,
    catalog,
  }
}

let defaultStore: ReturnType<typeof createComposioConnectionStore> | undefined

export function deleteAllComposioConnections(userId: string) {
  defaultStore ??= createComposioConnectionStore()

  return defaultStore.removeAll(userId)
}

/** A provider outage never blocks leaving or deleting a team: it is logged, and the sweep retries what it can. */
async function quietly(event: string, teamId: string, removal: () => Promise<void>) {
  try {
    await removal()
  } catch (error) {
    logError(event, error, { teamId }, 'warn')
  }
}

export function deleteComposioConnectionsOfMember(teamId: string, userId: string) {
  defaultStore ??= createComposioConnectionStore()
  const store = defaultStore

  return quietly('composio.connections.member_departure_failed', teamId, () =>
    store.removeFromTeam(teamId, userId),
  )
}

export function deleteComposioConnectionsOfTeam(teamId: string) {
  defaultStore ??= createComposioConnectionStore()
  const store = defaultStore

  return quietly('composio.connections.team_deletion_failed', teamId, () =>
    store.removeTeam(teamId),
  )
}
