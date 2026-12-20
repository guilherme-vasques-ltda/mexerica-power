import {
  CONNECT_AI_PROVIDERS,
  connectAiProviderFor,
  keyProofRoute,
  providerEndpoint,
  providerModelList,
  validModel,
} from '../../../../src/mexerica/connect-ai/catalog.ts'
import { compatibleModels } from '../../local-runtime/custom-provider-probe.ts'
import { isClaudeCodeSignIn } from '../claude-credential.ts'
import { PROVIDER_KEY_PATTERN } from '../compatible-connection.ts'
import { compatibleBaseUrl, compatibleHeaders } from '../compatible-provider-bridge.ts'
import { containsProviderKey } from '../compatible-provider-response.ts'
import { provedKeyFailure } from '../provider-key-proof.ts'

import { unavailable } from './bindings.ts'
import {
  cancelBody,
  catalogFailure,
  discoverModels,
  MAX_CATALOG_MODELS,
  refused,
} from './provider-discovery.ts'

import type {
  CompatibleProtocol,
  CustomProviderSaved,
} from '../../../../src/mexerica/compatible-provider-types.ts'
import type { ModelKinds } from './model-visibility.ts'
import type { ModelDiscovery, ProviderCheckStatus } from './provider-discovery.ts'

export type { ModelCatalogDetail } from '../../local-runtime/compatible-model-list.ts'
export type { ModelDiscovery } from './provider-discovery.ts'

type Result = {
  status: ProviderCheckStatus
  models?: string[]
  /** What a model makes when it is not text, as the provider lists it. */
  kinds?: ModelKinds
}

const catalogHeaders = (
  { format }: ReturnType<typeof providerModelList>,
  protocol: CompatibleProtocol,
  key: string,
) => (format === 'google' ? { 'x-goog-api-key': key } : compatibleHeaders(protocol, key))

async function catalog(
  action: 'list' | 'key',
  { url, format }: ReturnType<typeof providerModelList>,
  { headers, key, signal }: { headers: Record<string, string>; key: string; signal: AbortSignal },
  provider: ReturnType<typeof connectAiProviderFor>,
): Promise<Result> {
  let response = await fetch(url, { headers, signal, redirect: 'manual' })

  if (response.status === 403 && action === 'list' && provider?.keyProofScoped) {
    cancelBody(response)
    const anonymous = new Headers(headers)

    anonymous.delete('authorization')
    anonymous.delete('x-api-key')
    anonymous.delete('x-goog-api-key')
    response = await fetch(url, { headers: anonymous, signal, redirect: 'manual' })
  }
  if (response.status !== 200)
    return { status: await catalogFailure(response, format, provider?.keyPermissions === true) }
  const listed = await compatibleModels(response, key, format).catch(() => null)

  if (signal.aborted) return { status: 'unreached' }
  if (!listed) return { status: 'api' }
  if (action === 'list') {
    const models = [...listed.ids].slice(0, MAX_CATALOG_MODELS)
    const returned = new Set(models)
    const kinds = Object.fromEntries(
      Object.entries(listed.kinds).filter(([id]) => returned.has(id)),
    )

    return { status: 'ok', models, ...(Object.keys(kinds).length ? { kinds } : {}) }
  }

  // An anonymous reader must be refused for a successful GET to prove the key.
  const anonymous = new Headers(headers)

  anonymous.delete('authorization')
  anonymous.delete('x-api-key')
  anonymous.delete('x-goog-api-key')
  const check = await fetch(url, { headers: anonymous, signal, redirect: 'manual' })

  cancelBody(check)
  if (refused(check)) return { status: 'ok' }

  return { status: check.ok ? 'unverified' : 'api' }
}

type CheckInput = { baseUrl: string; protocol: CompatibleProtocol; apiKey: string }

export function providerChecks(
  action: 'discover',
  input: CheckInput,
  signal: AbortSignal,
): Promise<ModelDiscovery>
export function providerChecks(
  action: 'list' | 'key',
  input: CheckInput,
  signal: AbortSignal,
): Promise<Result>
export async function providerChecks(
  action: 'list' | 'key' | 'discover',
  input: CheckInput,
  signal: AbortSignal,
): Promise<Result | ModelDiscovery> {
  const { protocol, apiKey } = input
  const failed = (status: Result['status']) =>
    action === 'discover' ? { status, completeness: 'unknown' as const } : { status }

  if (
    typeof apiKey !== 'string' ||
    !PROVIDER_KEY_PATTERN.test(apiKey) ||
    isClaudeCodeSignIn(apiKey)
  )
    return failed('key')
  let baseUrl: string

  try {
    baseUrl = compatibleBaseUrl(input.baseUrl)
  } catch {
    return failed('api')
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(10_000)])

  try {
    deadline.throwIfAborted()
    if (action === 'key' && keyProofRoute(baseUrl)) {
      const proof = await provedKeyFailure(baseUrl, protocol, apiKey, (url, init) =>
        fetch(url, { ...init, signal: deadline }),
      )

      if (!proof) return { status: 'ok' }

      return { status: proof.failure?.reason ?? 'unreached' }
    }

    const provider = connectAiProviderFor(baseUrl)
    const list = providerModelList(baseUrl)
    const headers = catalogHeaders(list, protocol, apiKey)

    if (action === 'discover') {
      const discovery = await discoverModels(list, provider, headers, apiKey, deadline)

      signal.throwIfAborted()

      return discovery
    }
    const result = await catalog(action, list, { headers, key: apiKey, signal: deadline }, provider)
    const fallback = provider?.fallbackModels

    return action === 'list' && result.status === 'api' && fallback
      ? { status: 'ok', models: [...fallback] }
      : result
  } catch {
    return failed('unreached')
  }
}

export async function verifiedCard(
  {
    card,
    label,
    value,
  }: { card: string; label: string; value?: CustomProviderSaved & { apiKey?: string } },
  signal: AbortSignal,
) {
  const provider = CONNECT_AI_PROVIDERS.find((row) => row.id === card)
  const key = value?.apiKey

  if (
    (!provider && card !== 'other') ||
    !value ||
    typeof key !== 'string' ||
    isClaudeCodeSignIn(key) ||
    typeof label !== 'string' ||
    typeof value.baseUrl !== 'string' ||
    (value.type !== 'openai-chat' && value.type !== 'anthropic-messages') ||
    (provider &&
      (providerEndpoint(provider, value.baseUrl) !== value.baseUrl ||
        value.type !== provider.protocol)) ||
    containsProviderKey(value.baseUrl, key) ||
    containsProviderKey(label, key) ||
    !Array.isArray(value.models) ||
    !value.models.length ||
    value.models.length > 50 ||
    value.models.some((model) => !validModel(model) || containsProviderKey(model, key))
  )
    throw unavailable()
  const result = await providerChecks(
    'key',
    { baseUrl: value.baseUrl, protocol: value.type, apiKey: key },
    signal,
  )

  if (result.status !== 'ok' && result.status !== 'restricted') throw unavailable()

  return value.models[0]
}
