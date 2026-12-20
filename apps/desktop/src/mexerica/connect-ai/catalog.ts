// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The AIs the "Connect your AI" cards offer to the embedded engine. Each card brings its
// address, its API shape and the request that proves a key, so the person pastes only the key.

import { ADDITIONAL_API_PROVIDERS } from './apiProviders.ts'

import type { AdditionalProviderId } from './apiProviders.ts'
import type { CompatibleProtocol } from '../compatible-provider-types.ts'

export type ConnectAiProvider = {
  id: 'maritaca' | 'fireworks' | 'kimi' | 'glm' | 'openrouter' | AdditionalProviderId
  name: string
  baseUrl: string
  protocol: CompatibleProtocol
  /** Where the person creates a key, when the provider has a page for it. */
  keysUrl?: string
  /** Preferred models, kept first when the provider lists them. */
  models: readonly string[]
  /**
   * A route that refuses a wrong key, when the model list does not: OpenRouter lists its
   * models to anyone, so only `/key` proves the key.
   */
  keyProof?: string
  listPath?: string
  rootProof?: true
  /** The proof route names nothing, so an accepted key answers 404 and no key 401. */
  keyProofMissing?: true
  /** A key may be restricted to a subset, so the proof route answers 403 to it. */
  keyProofScoped?: true
  keyProofOrigin?: string
  /** Keys carry permissions: a valid key without the one to list models gets 403, not 401. */
  keyPermissions?: true
  modelFormat?: 'opencode' | 'google' | 'bedrock' | 'impossibl' | 'concentrate'
  /** A gateway that forwards the conversation to other companies' models. */
  gateway?: true
  /** Offered when the provider's model list cannot be read. */
  fallbackModels?: readonly string[]
  endpoint?: 'azure' | 'bedrock' | 'workers'
  aliases?: string
}

export const CONNECT_AI_PROVIDERS: readonly ConnectAiProvider[] = [
  {
    id: 'maritaca',
    name: 'Maritaca AI',
    baseUrl: 'https://chat.maritaca.ai/api',
    protocol: 'openai-chat',
    keysUrl: 'https://plataforma.maritaca.ai/chaves-de-api',
    models: ['S5', 'S5-br-sp'],
  },
  {
    id: 'fireworks',
    name: 'Fireworks',
    baseUrl: 'https://api.fireworks.ai/inference/v1',
    protocol: 'openai-chat',
    keysUrl: 'https://app.fireworks.ai/settings/users/api-keys',
    models: [],
  },
  {
    id: 'kimi',
    name: 'Kimi',
    baseUrl: 'https://api.moonshot.ai/v1',
    protocol: 'openai-chat',
    keysUrl: 'https://platform.moonshot.ai/console/api-keys',
    models: [],
    aliases: 'Moonshot Global',
  },
  {
    id: 'glm',
    name: 'GLM',
    baseUrl: 'https://api.z.ai/api/paas/v4',
    protocol: 'openai-chat',
    keysUrl: 'https://z.ai/manage-apikey/apikey-list',
    models: [],
  },
  {
    id: 'openrouter',
    name: 'OpenRouter',
    baseUrl: 'https://openrouter.ai/api/v1',
    protocol: 'openai-chat',
    keysUrl: 'https://openrouter.ai/settings/keys',
    models: [],
    keyProof: '/key',
  },
  ...ADDITIONAL_API_PROVIDERS,
]

export const validModel = (model: unknown): model is string =>
  typeof model === 'string' && /^[\w.:/@[\]-]{1,200}$/u.test(model)

/** The address without the trailing slashes a pasted one may carry. */
export function withoutTrailingSlash(baseUrl: string) {
  let end = baseUrl.length

  while (end > 0 && baseUrl[end - 1] === '/') end--

  return baseUrl.slice(0, end)
}

const normalized = (baseUrl: string) => withoutTrailingSlash(baseUrl.trim())

/** The card a saved or typed address belongs to, if any. */
const endpointRules: Record<NonNullable<ConnectAiProvider['endpoint']>, RegExp> = {
  azure: /^https:\/\/[a-z0-9][a-z0-9-]*\.openai\.azure\.com\/openai\/v1$/u,
  bedrock: /^https:\/\/bedrock-mantle\.[a-z]{2}(?:-[a-z0-9]+)+-\d\.api\.aws\/v1$/u,
  workers: /^https:\/\/api\.cloudflare\.com\/client\/v4\/accounts\/[a-f0-9]{32}\/ai\/v1$/u,
}

export function providerEndpoint(provider: ConnectAiProvider, input: string) {
  if (!provider.endpoint) return provider.baseUrl
  const canonical = normalized(input)

  return endpointRules[provider.endpoint].test(canonical) ? canonical : undefined
}

export const connectAiProviderFor = (baseUrl: string) =>
  CONNECT_AI_PROVIDERS.find(
    (provider) => providerEndpoint(provider, baseUrl) === normalized(baseUrl),
  )

/** The route that proves a key at this address, for the cards whose model list does not. */
export const keyProofRoute = (baseUrl: string) => connectAiProviderFor(baseUrl)?.keyProof

export function keyProofUrl(baseUrl: string) {
  const provider = connectAiProviderFor(baseUrl)

  if (!provider?.keyProof) return
  if (provider.keyProofOrigin) return provider.keyProofOrigin + provider.keyProof

  return provider.rootProof
    ? new URL(baseUrl).origin + provider.keyProof
    : normalized(baseUrl) + provider.keyProof
}

export function providerModelList(baseUrl: string) {
  const provider = connectAiProviderFor(baseUrl)

  if (provider?.endpoint === 'workers')
    return { url: baseUrl.replace(/\/v1$/u, '/models/search'), format: 'workers' as const }

  return {
    url: provider?.listPath ? new URL(baseUrl).origin + provider.listPath : baseUrl + '/models',
    format: provider?.modelFormat,
  }
}

/** The models to save: the preferred ones the provider lists, else what it lists, else ours. */
export function chosenModels(preferred: readonly string[], listed: readonly string[] | undefined) {
  if (!listed?.length) return [...preferred]
  const kept = preferred.filter((id) => listed.includes(id))

  return kept.length ? kept : [...listed]
}
