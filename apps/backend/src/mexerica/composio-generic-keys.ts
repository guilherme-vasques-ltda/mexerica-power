import { config } from '@/config'
import { db } from '@/lib/db'
import { logEvent } from '@/lib/observability'

import { activeComposioAccount } from './composio-connections'
import {
  personalKeyNeedsSetup,
  redactPersonalKeyError,
  requirePersonalKeyMasking,
  upstreamStatusOf,
} from './composio-personal-key'
import { isRestrictedCatalogToolkit } from './composio-project-tools'

import type { ComposioConnection, PendingConnection, Request } from './composio-connections'

/**
 * Key services of the catalog: the member types their own key on the hosted page and this
 * server never receives it. Off unless MEXERICA_COMPOSIO_GENERIC_KEYS is on.
 */
export const genericKeysEnabled = (
  flags: { mexericaComposioGenericKeys?: boolean } = config.byos,
) => flags.mexericaComposioGenericKeys === true

/** Services with a restricted dispatch of their own keep their own flow and never come here. */
export const genericKeyToolkit = (toolkit: string) => !isRestrictedCatalogToolkit(toolkit)

export const isGenericKeyPending = (
  pending: Pick<PendingConnection, 'genericKey' | 'personalKey' | 'toolkit'>,
) =>
  pending.genericKey === true && pending.personalKey === true && genericKeyToolkit(pending.toolkit)

export const CONFIG_NAME_PREFIX = 'Mexerica Plugins key · '
const AUTH_CONFIG_ID = /^ac_[A-Za-z0-9_-]{1,128}$/u

/**
 * The single place that writes the body of `POST /auth_configs` for a key service.
 *
 * NOT proven against a real account: the public reference shows `authScheme` in the raw HTTP
 * example and `auth_scheme` in the SDK example. The answer is validated field by field and the
 * created config is read back and checked before any link is opened, so a wrong shape refuses
 * the connection instead of weakening it. See docs/mexerica/composio-generic-keys.md.
 */
export function genericKeyAuthConfigBody(toolkit: string) {
  return {
    toolkit: { slug: toolkit },
    auth_config: {
      type: 'use_custom_auth',
      authScheme: 'API_KEY',
      name: `${CONFIG_NAME_PREFIX}${toolkit}`,
      credentials: {},
    },
  }
}

type StoredConfig = { _id: string; authConfigId: string; createdAt: Date }

export const genericKeyConfigs = () =>
  db().collection<StoredConfig>('mexerica_composio_generic_key_configs')

export async function storedGenericKeyConfigId(toolkit: string) {
  return (await genericKeyConfigs().findOne({ _id: toolkit }))?.authConfigId
}

const isDuplicateKey = (error: unknown) => (error as { code?: unknown } | null)?.code === 11000

async function createGenericKeyConfig(request: Request, toolkit: string) {
  const created = await request<{
    toolkit?: { slug?: unknown }
    auth_config?: { id?: unknown; auth_scheme?: unknown; is_composio_managed?: unknown }
  }>('POST', '/auth_configs', genericKeyAuthConfigBody(toolkit)).catch((error: unknown) => {
    const status = upstreamStatusOf(error)

    if (status === 400 || status === 404 || status === 422) throw personalKeyNeedsSetup()
    throw redactPersonalKeyError(error)
  })
  const id = created?.auth_config?.id

  if (typeof id !== 'string' || !AUTH_CONFIG_ID.test(id)) throw personalKeyNeedsSetup()
  if (
    created.toolkit?.slug !== toolkit ||
    created.auth_config?.auth_scheme !== 'API_KEY' ||
    created.auth_config.is_composio_managed === true
  ) {
    // The answer does not prove the created resource is ours, so nothing is deleted from it.
    logEvent('warn', 'composio.generic_key.unexpected_auth_config', { toolkit, authConfigId: id })
    throw personalKeyNeedsSetup()
  }

  return id
}

/**
 * The one key-type auth config this server uses for a service: the stored one, or a new one
 * that wins the unique slot. A concurrent loser uses the winner's and leaves its own copy for a manual cleanup.
 */
export async function genericKeyConfigFor(request: Request, toolkit: string) {
  const existing = await storedGenericKeyConfigId(toolkit)

  if (existing) return existing
  const id = await createGenericKeyConfig(request, toolkit)

  try {
    await genericKeyConfigs().insertOne({ _id: toolkit, authConfigId: id, createdAt: new Date() })

    return id
  } catch (error) {
    // Nothing is ever deleted automatically: a config that may be left over is only logged.
    const orphan = (certain: boolean) =>
      logEvent('warn', 'composio.generic_key.orphan_config', { toolkit, authConfigId: id, certain })

    if (!isDuplicateKey(error)) {
      orphan(false)
      throw error
    }
    const winner = await storedGenericKeyConfigId(toolkit).catch(() => undefined)

    if (!winner) {
      orphan(false)
      throw personalKeyNeedsSetup()
    }
    if (winner !== id) orphan(true)

    return winner
  }
}

/** A key attempt may only become a connection while the flag is on and its config is still the stored one. */
export async function canCompleteGenericKey(
  pending: PendingConnection,
  enabled = genericKeysEnabled(),
) {
  // An attempt started by a build that did not know this flow is refused, never run as a plain one.
  if (pending.personalKey === true && genericKeyToolkit(pending.toolkit) && !pending.genericKey) {
    return false
  }
  if (!isGenericKeyPending(pending)) return true

  return enabled && (await storedGenericKeyConfigId(pending.toolkit)) === pending.authConfigId
}

/** A key connection is live only under its own status; earlier builds read that status as not active. */
export const isLiveConnection = (connection: Pick<ComposioConnection, 'genericKey' | 'status'>) =>
  connection.genericKey === true
    ? connection.status === 'active_key'
    : connection.status === 'active'

export const liveStatusOf = (connection: Pick<ComposioConnection, 'genericKey'>) =>
  connection.genericKey === true ? ('active_key' as const) : ('active' as const)

export const canDispatchGenericKey = (
  connection: Pick<ComposioConnection, 'toolkit' | 'genericKey'>,
  enabled: boolean,
) => connection.genericKey === true && enabled && genericKeyToolkit(connection.toolkit)

/**
 * Before every use of the account: keys are masked in what Composio returns, the config is
 * still the one this server stores, and the account is active, theirs and for this service.
 */
export async function verifyGenericKeyAccount(request: Request, connection: ComposioConnection) {
  await requirePersonalKeyMasking(request)
  if ((await storedGenericKeyConfigId(connection.toolkit)) !== connection.authConfigId) {
    return false
  }

  return activeComposioAccount(request, connection).catch((error: unknown) => {
    throw redactPersonalKeyError(error)
  })
}

export const GENERIC_KEY_FAILURE = 'The service did not accept the request'

/** What the bot gets back from a key service: a failure carries neither its text nor its data. */
export function redactGenericKeyResult<
  T extends { successful?: boolean; data?: unknown; error?: unknown },
>(result: T): T {
  const failed =
    result.successful === false || (result.error !== undefined && result.error !== null)

  return failed ? { ...result, successful: false, data: null, error: GENERIC_KEY_FAILURE } : result
}
