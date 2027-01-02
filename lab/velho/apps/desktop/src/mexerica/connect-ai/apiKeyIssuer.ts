// Which company issued a pasted API key, read only from prefixes that company alone uses, so a
// key pasted into another provider's field is caught before it is sent there. A bare "sk-" is
// shared by many providers and stays unknown; gateways and compatible addresses take any key.

import { CONNECT_AI_PROVIDERS, connectAiProviderFor } from './catalog.ts'

import type { ConnectAiProvider } from './catalog.ts'

type ProviderId = ConnectAiProvider['id']

const PREFIXES: readonly (readonly [ProviderId, readonly string[]])[] = [
  ['anthropic', ['sk-ant-']],
  ['openrouter', ['sk-or-']],
  ['openai', ['sk-proj-', 'sk-svcacct-', 'sk-admin-']],
  ['google', ['AIza']],
  ['groq', ['gsk_']],
  ['xai', ['xai-']],
  ['huggingface', ['hf_']],
]

/** Providers that forward to other companies or may accept their keys: never blocked. */
const OPEN = new Set<string>([
  'openrouter',
  'vercel-ai-gateway',
  'opencode',
  'opencode-go',
  'verboo',
  'huggingface',
])

export function detectIssuer(key: string): ProviderId | null {
  const value = key.trim()

  return PREFIXES.find(([, prefixes]) => prefixes.some((p) => value.startsWith(p)))?.[0] ?? null
}

/** The issuer, when the key surely belongs to another company than the provider's field. */
export function keyIssuerConflict(providerId: string, key: string): { issuer: ProviderId } | null {
  const provider = CONNECT_AI_PROVIDERS.find((item) => item.id === providerId)

  if (!provider || provider.gateway || OPEN.has(provider.id)) return null
  const issuer = detectIssuer(key)

  return issuer && issuer !== provider.id ? { issuer } : null
}

/** The same check for a request headed to a provider's address, as the app's main process sees it. */
export function keyConflictAt(baseUrl: string, key: string): { issuer: ProviderId } | null {
  const provider = connectAiProviderFor(baseUrl)

  return provider ? keyIssuerConflict(provider.id, key) : null
}

export const issuerName = (issuer: ProviderId) =>
  CONNECT_AI_PROVIDERS.find((item) => item.id === issuer)?.name ?? issuer
