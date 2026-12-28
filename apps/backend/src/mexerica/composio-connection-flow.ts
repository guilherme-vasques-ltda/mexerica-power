import { randomBytes } from 'node:crypto'

import { config } from '@/config'
import { pauseComposioTriggersForAccount } from '@/lib/agent/trigger-service/composio'
import { composioAuthConfigId, composioRequest } from '@/lib/composio'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

import { createComposioCatalog } from './composio-catalog'
import { composioRevoker } from './composio-connection-revoke'
import { reserveSlot, withMemberRow } from './composio-connection-slots'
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
  ready,
  sameRowAsRead,
  validComposioAccountId,
} from './composio-connections'
import { completeConnection } from './composio-connection-complete'
import { genericKeyConfigFor, genericKeyToolkit, genericKeysEnabled } from './composio-generic-keys'
import { retireOrigins } from './composio-google-migrated'
import { googleToolkitOpen } from './composio-google-toolkits'
import { reconnectComposioTarget } from './composio-reconnect'
import { departureRevoker, queueRevocation } from './composio-revocation-queue'
import { deleteSetupRequestsOf } from './composio-setup-requests'
import {
  definitivePersonalKeyRefusal,
  personalKeyNeedsSetup,
  preparedPersonalKeyConfig,
  redactPersonalKeyError,
  requirePersonalKeyConfig,
} from './composio-personal-key'
import {
  customAuthConfigId,
  forgetCustomAuthConfig,
  isCustomSlug,
} from './composio-custom-toolkits'
import { isRestrictedCatalogToolkit } from './composio-project-tools'
import { leavingAmong } from './composio-team-connections'
import { closeRemovedCatalogPolicies } from './composio-removed-policies'
import { confirmNewAccountBots } from './connection-bot-access'

import type { Catalog, PendingConnection, Request } from './composio-connections'
import type { PersonalKeyConfigs } from './composio-personal-key'
import type { BotAccessChoice } from './connection-bot-access'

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
    botAccess?: BotAccessChoice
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
    const bots = await confirmNewAccountBots(args)

    await ready()

    const reconnectTarget = await reconnectComposioTarget(args)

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
        : isCustomSlug(toolkit)
          ? await customAuthConfigId(toolkit, request)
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
      ...reconnectTarget,
      // An earlier build never mints a code for it, so only a team completion adopts it.
      ...(args.space ? { space: args.space, codeHash: '' } : {}),
      ...bots,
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
      if (isCustomSlug(toolkit)) forgetCustomAuthConfig(toolkit)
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

  async function remove(teamId: string, userId: string, id: string) {
    const connection = await ownedComposioConnection(teamId, userId, id)

    // A moved Google row whose switch is off stays out of reach, so it is not removed here.
    if (!connection || (connection.migratedFrom && !googleToolkitOpen(connection.toolkit))) {
      throw new AppError(404, 'composio_connection_not_found', 'Connection not found')
    }
    let removed = false

    // Under its owner's lock, the lock sharing takes, and only the row as it was read: one
    // shared, taken back or reconnected meanwhile is not this one, and keeps its account.
    await withMemberRow(userId, async (session) => {
      removed = false
      const { deletedCount } = await composioConnections().deleteOne(sameRowAsRead(connection), {
        session,
      })

      if (!deletedCount) return
      await queueRevocation(
        connection.composioAccountId,
        { teamId: connection.teamId, userId },
        'connection_removed',
        session,
      )
      await retireOrigins([connection], session)
      await closeRemovedCatalogPolicies([connection], userId, session)
      removed = true
    })
    if (!removed) {
      throw new AppError(
        409,
        'composio_connection_changed',
        'This connection changed meanwhile. Try again.',
      )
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
    // Already queued: a provider that fails now leaves it to the sweep.
    await revokeQueued([connection.composioAccountId]).catch(() => undefined)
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
    complete: (args: Parameters<typeof completeConnection>[1]) =>
      completeConnection({ request, keyConfigs, genericKeys, revokePending, retire }, args),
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
