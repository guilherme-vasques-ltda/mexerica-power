import { AppError } from '@/lib/errors'

import type { PendingConnection, Request } from './composio-connections'

const toolkits = ['posthog', 'brave_search'] as const

export type PersonalKeyToolkit = (typeof toolkits)[number]
export type PersonalKeyConfigs = Partial<Record<PersonalKeyToolkit, string | undefined>>

export const personalKeyToolkit = (value: string): value is PersonalKeyToolkit =>
  toolkits.some((toolkit) => toolkit === value)

export const waitsForRestrictedDispatch = (toolkit: string) =>
  personalKeyToolkit(toolkit) || toolkit === 'posthog_mcp'

export function configuredPersonalKeyId(configs: PersonalKeyConfigs, toolkit: PersonalKeyToolkit) {
  const id = configs[toolkit]?.trim()

  return id && /^ac_[A-Za-z0-9_-]{1,128}$/u.test(id) ? id : undefined
}

export const configuredPersonalKeyToolkits = (configs: PersonalKeyConfigs = {}) =>
  toolkits.filter((toolkit) => configuredPersonalKeyId(configs, toolkit) !== undefined)

export const personalKeyNeedsSetup = () =>
  new AppError(409, 'composio_service_needs_setup', 'This service needs setup before connecting')

const upstreamStatusOf = (error: unknown) =>
  error instanceof AppError
    ? (error.details as { upstreamStatus?: number } | undefined)?.upstreamStatus
    : undefined

export function definitivePersonalKeyRefusal(error: unknown) {
  const status = upstreamStatusOf(error)

  return status !== undefined && [400, 401, 403, 404, 422, 429].includes(status)
}

export function redactPersonalKeyError(error: unknown) {
  if (error instanceof AppError && error.code === 'composio_service_needs_setup') {
    return personalKeyNeedsSetup()
  }
  const upstreamStatus = upstreamStatusOf(error)

  return new AppError(
    upstreamStatus === 429 ? 429 : 502,
    upstreamStatus === 429 ? 'composio_rate_limited' : 'composio_request_failed',
    'Could not complete the request to Composio',
    typeof upstreamStatus === 'number' ? { upstreamStatus } : undefined,
  )
}

export async function requirePersonalKeyMasking(request: Request) {
  const settings = await request<{ mask_secret_keys_in_connected_account?: unknown }>(
    'GET',
    '/org/project/config',
  ).catch((error: unknown) => {
    throw redactPersonalKeyError(error)
  })

  if (settings?.mask_secret_keys_in_connected_account !== true) {
    throw personalKeyNeedsSetup()
  }
}

export async function findPersonalKeyAttemptAccount(
  request: Request,
  pending: PendingConnection,
  userId: string,
) {
  if (!pending.personalKeyAlias) return undefined
  await requirePersonalKeyMasking(request)
  const query = new URLSearchParams({
    user_ids: userId,
    toolkit_slugs: pending.toolkit,
    auth_config_ids: pending.authConfigId,
    account_type: 'PRIVATE',
    limit: '100',
  })
  let candidate: string | undefined
  const cursors = new Set<string>()

  for (let page = 0; page < 5; page++) {
    const result = await request<{
      next_cursor?: unknown
      items?: {
        id?: string
        alias?: string
        user_id?: string
        toolkit?: { slug?: string }
        auth_config?: { id?: string }
      }[]
    }>('GET', `/connected_accounts?${query.toString()}`).catch((error: unknown) => {
      throw redactPersonalKeyError(error)
    })

    if (!Array.isArray(result?.items)) return
    for (const account of result.items) {
      if (account?.alias !== pending.personalKeyAlias) continue
      if (
        candidate ||
        account.user_id !== userId ||
        account.toolkit?.slug !== pending.toolkit ||
        account.auth_config?.id !== pending.authConfigId ||
        typeof account.id !== 'string' ||
        !/^ca_[A-Za-z0-9_-]{1,128}$/u.test(account.id)
      )
        return
      candidate = account.id
    }
    const cursor = result.next_cursor

    if (cursor == null) return candidate
    if (typeof cursor !== 'string' || !cursor || cursor.length > 512 || cursors.has(cursor)) return
    cursors.add(cursor)
    query.set('cursor', cursor)
    await requirePersonalKeyMasking(request)
  }
}

export async function permitsAttemptRevocation(
  request: Request,
  pending: PendingConnection,
  userId: string,
) {
  if (!pending.personalKey && !pending.projectCandidate) return true
  if (!pending.personalKeyAlias) return false
  await requirePersonalKeyMasking(request)
  const absent = Symbol('Composio account not found')
  const account = await request<{
    id?: unknown
    alias?: unknown
    user_id?: unknown
    toolkit?: { slug?: unknown }
    auth_config?: { id?: unknown }
  }>('GET', `/connected_accounts/${encodeURIComponent(pending.composioAccountId)}`).catch(
    (error: unknown): typeof absent => {
      if (upstreamStatusOf(error) === 404) return absent
      throw redactPersonalKeyError(error)
    },
  )

  if (account === absent) return 'absent' as const

  return (
    account?.id === pending.composioAccountId &&
    account.user_id === userId &&
    account.toolkit?.slug === pending.toolkit &&
    account.auth_config?.id === pending.authConfigId &&
    account.alias === pending.personalKeyAlias
  )
}

export async function preparedPersonalKeyConfig(
  request: Request,
  toolkit: PersonalKeyToolkit,
  id: string,
) {
  await requirePersonalKeyMasking(request)
  const result = await request<{
    id?: string
    auth_scheme?: string
    toolkit?: { slug?: string }
    status?: string
    is_composio_managed?: boolean
  }>('GET', `/auth_configs/${encodeURIComponent(id)}`).catch((error: unknown) => {
    if (upstreamStatusOf(error) === 404) throw personalKeyNeedsSetup()
    throw redactPersonalKeyError(error)
  })

  if (
    result?.id !== id ||
    result.auth_scheme !== 'API_KEY' ||
    result.toolkit?.slug !== toolkit ||
    result.status !== 'ENABLED' ||
    result.is_composio_managed !== false
  ) {
    throw personalKeyNeedsSetup()
  }

  return id
}

export function requirePersonalKeyConfig(configs: PersonalKeyConfigs, toolkit: string) {
  if (!personalKeyToolkit(toolkit)) throw personalKeyNeedsSetup()
  const id = configuredPersonalKeyId(configs, toolkit)

  if (!id) throw personalKeyNeedsSetup()

  return { toolkit, id }
}

export function canCompletePersonalKey(configs: PersonalKeyConfigs, pending: PendingConnection) {
  return (
    !waitsForRestrictedDispatch(pending.toolkit) ||
    (pending.personalKey === true &&
      personalKeyToolkit(pending.toolkit) &&
      configuredPersonalKeyId(configs, pending.toolkit) === pending.authConfigId)
  )
}
