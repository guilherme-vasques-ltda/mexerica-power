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

import type { ModelKinds } from './model-visibility.ts'
import type {
  CompatibleProtocol,
  CustomProviderSaved,
} from '../../../../src/mexerica/compatible-provider-types.ts'

type Result = {
  status: 'ok' | 'key' | 'restricted' | 'unreached' | 'api' | 'unverified'
  models?: string[]
  /** What a model makes when it is not text, as the provider lists it. */
  kinds?: ModelKinds
}

const refused = (response: Response) => response.status === 401 || response.status === 403

/**
 * A 403 from a provider whose keys carry permissions. Only the provider's own "missing scopes"
 * answer proves a real key with limited permissions; any other 403 stays a refused key.
 */
async function forbidden(response: Response): Promise<Result['status']> {
  const text = await response.text().catch(() => '')
  let error: { code?: unknown; message?: unknown } | undefined

  try {
    error = (JSON.parse(text.slice(0, 4096)) as { error?: typeof error }).error
  } catch {
    error = undefined
  }
  if (error?.code === 'unsupported_country_region_territory') return 'api'
  if (typeof error?.message === 'string' && /\bmissing scopes?\b/i.test(error.message))
    return 'restricted'

  return 'key'
}

async function catalog(
  action: 'list' | 'key',
  { url, format }: ReturnType<typeof providerModelList>,
  protocol: CompatibleProtocol,
  key: string,
  signal: AbortSignal,
  provider?: ReturnType<typeof connectAiProviderFor>,
): Promise<Result> {
  const headers: Record<string, string> =
    format === 'google' ? { 'x-goog-api-key': key } : compatibleHeaders(protocol, key)
  let response = await fetch(url, { headers, signal, redirect: 'manual' })

  if (response.status === 403 && action === 'list' && provider?.keyProofScoped) {
    void response.body?.cancel().catch(() => undefined)
    const anonymous = new Headers(headers)

    anonymous.delete('authorization')
    anonymous.delete('x-api-key')
    anonymous.delete('x-goog-api-key')
    response = await fetch(url, { headers: anonymous, signal, redirect: 'manual' })
  }
  if (response.status === 403 && provider?.keyPermissions)
    return { status: await forbidden(response) }
  if (response.status !== 200) {
    void response.body?.cancel().catch(() => undefined)

    return {
      status: refused(response) || (format === 'google' && response.status === 400) ? 'key' : 'api',
    }
  }
  const listed = await compatibleModels(response, key, format).catch(() => null)

  if (signal.aborted) return { status: 'unreached' }
  if (!listed) return { status: 'api' }
  if (action === 'list') {
    const models = [...listed.ids].slice(0, 1000)
    const kinds = Object.fromEntries(
      models.flatMap((id) => (listed.kinds[id] ? [[id, listed.kinds[id]]] : [])),
    )

    return { status: 'ok', models, ...(Object.keys(kinds).length ? { kinds } : {}) }
  }

  // An anonymous reader must be refused for a successful GET to prove the key.
  const anonymous = new Headers(headers)

  anonymous.delete('authorization')
  anonymous.delete('x-api-key')
  anonymous.delete('x-goog-api-key')
  const check = await fetch(url, { headers: anonymous, signal, redirect: 'manual' })

  void check.body?.cancel().catch(() => undefined)
  if (refused(check)) return { status: 'ok' }

  return { status: check.ok ? 'unverified' : 'api' }
}

export async function providerChecks(
  action: 'list' | 'key',
  input: { baseUrl: string; protocol: CompatibleProtocol; apiKey: string },
  signal: AbortSignal,
): Promise<Result> {
  const { protocol, apiKey } = input

  if (
    typeof apiKey !== 'string' ||
    !PROVIDER_KEY_PATTERN.test(apiKey) ||
    isClaudeCodeSignIn(apiKey)
  )
    return { status: 'key' }
  let baseUrl: string

  try {
    baseUrl = compatibleBaseUrl(input.baseUrl)
  } catch {
    return { status: 'api' }
  }
  const deadline = AbortSignal.any([signal, AbortSignal.timeout(10_000)])

  try {
    if (action === 'key' && keyProofRoute(baseUrl)) {
      const proof = await provedKeyFailure(baseUrl, protocol, apiKey, (url, init) =>
        fetch(url, { ...init, signal: deadline }),
      )

      if (!proof) return { status: 'ok' }

      return { status: proof.failure?.reason ?? 'unreached' }
    }

    const provider = connectAiProviderFor(baseUrl)
    const result = await catalog(
      action,
      providerModelList(baseUrl),
      protocol,
      apiKey,
      deadline,
      provider,
    )
    const fallback = provider?.fallbackModels

    return action === 'list' && result.status === 'api' && fallback
      ? { status: 'ok', models: [...fallback] }
      : result
  } catch {
    return { status: 'unreached' }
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
