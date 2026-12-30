// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A model provider of the user's own (a gateway, a proxy, another vendor's compatible API) for
// this computer's Claude Code, Codex, OpenCode and Antigravity, wired the way each CLI already
// supports one.

import path from 'node:path'

import { credentialServices } from '../../../../../brand/credential-services.ts'
import {
  compatibleCredentials,
  compatibleLaunch,
  deleteProviderCredentials,
  isCompatibleConnection,
  isCompatibleProtocol,
  isKeylessOpenCode,
  keyFor,
  LOOPBACK_PROVIDER_HOSTS,
  PROVIDER_KEY_PATTERN,
  providerAccount,
  requireOpenCodeBridge,
  storeProviderKey,
  typedCompatibleKey,
  typedKey,
} from '../mexerica/compatible-connection.ts'
import { allowedGoogleCloud } from '../mexerica/antigravity-google-cloud.ts'
import { compatibleBaseUrl } from '../mexerica/compatible-provider-bridge.ts'
import { readProviderSettings, writeProviderSettings } from '../mexerica/provider-settings-file.ts'

import { googleCloudEnv } from './custom-provider-antigravity.ts'
import { CODEX_KEY_ENV, prepareCodexCatalog } from './custom-provider-codex.ts'
import { checkWithKey } from './custom-provider-probe.ts'

import type { GoogleCloud } from './custom-provider-antigravity.ts'
import type { CustomProviderCheck } from './custom-provider-probe.ts'
import type { LocalAgentProvider } from './providers.ts'
import type {
  CustomProviderAgent,
  CustomProviderLaunch,
  KeyStore,
  StoredCustomProvider,
} from '../mexerica/compatible-connection.ts'

export { providerAccount }
export type { CustomProviderAgent, KeyStore }
export type CustomProvider = StoredCustomProvider | GoogleCloud

const isGoogleCloud = (provider: CustomProvider): provider is GoogleCloud =>
  provider.type === 'google-cloud'

/** The credential store's service the keys are kept under, one item per account and agent. */
export const PROVIDER_KEYCHAIN_SERVICE = credentialServices.provider

/** Claude Code's gateway token, the variable Codex's config names, and agy's. */
export const PROVIDER_KEY_ENV = {
  'claude-code': 'ANTHROPIC_AUTH_TOKEN',
  codex: CODEX_KEY_ENV,
  antigravity: 'GEMINI_API_KEY',
}

/** OpenCode's provider of OpenAI's shape, which prefixes its model ids; Azure's is `azure`. */
export const OPENCODE_PROVIDER_ID = 'nuphos-custom'
export const opencodeModel = (provider: CustomProvider, id: string) =>
  `${provider.type === 'azure' ? 'azure' : OPENCODE_PROVIDER_ID}/${id}`

const MAX_MODELS = 50
const MODEL_ID = /^[\w.:/@[\]-]{1,200}$/u
// A pasted endpoint URL: each CLI appends its own. Matched in the path only, not a host or query.
const ENDPOINT = /^([^/]+\/\/[^/?#]+(?:\/[^/?#]*)*?)\/(?:chat\/completions|responses)\/*$/u
const AZURE = /^https:\/\/[a-z0-9][a-z0-9-]{1,62}\.openai\.azure\.com$/iu

export const isAgent = (provider: unknown): provider is CustomProviderAgent =>
  provider === 'claude-code' ||
  provider === 'codex' ||
  provider === 'opencode' ||
  provider === 'antigravity'

/** HTTPS, or plain HTTP to a gateway on this computer; never credentials in the URL. */
export function parseCustomProvider(
  value: unknown,
  provider?: CustomProviderAgent,
  checking = false,
): CustomProvider {
  const { baseUrl, models, type, name } = (value ?? {}) as Record<string, unknown>

  if (provider === 'antigravity' && type === 'google-cloud') return allowedGoogleCloud(value)
  const azure = (provider === 'codex' || provider === 'opencode') && type === 'azure'
  const compatible = provider === 'opencode' && isCompatibleProtocol(type)

  if (isCompatibleProtocol(type) && !compatible) throw new Error('Select an OpenCode runtime.')
  let url: URL

  try {
    url = new URL(typeof baseUrl === 'string' ? baseUrl.trim() : '')
  } catch {
    throw new Error('Enter the base URL, starting with https://.')
  }
  if (
    !(
      url.protocol === 'https:' ||
      (url.protocol === 'http:' && LOOPBACK_PROVIDER_HOSTS.has(url.hostname))
    ) ||
    url.username ||
    url.password
  )
    throw new Error('The base URL must use https://, or http:// to this computer.')
  if (azure && !AZURE.test(url.origin))
    throw new Error('Enter only the resource name, such as acme-openai, not the full URL.')
  const ids = [
    ...new Set(
      (Array.isArray(models) ? models : []).map((id) => (typeof id === 'string' ? id.trim() : '')),
    ),
  ].filter(Boolean)

  if (ids.length > MAX_MODELS || ids.some((id) => !MODEL_ID.test(id)))
    throw new Error('Enter up to 50 model IDs, one per line, without spaces.')
  // OpenCode has no model of its own to fall back on, and Azure runs only the deployments named.
  if ((provider === 'opencode' || azure) && ids.length === 0 && !(compatible && checking))
    throw new Error(azure ? 'Enter at least one deployment name.' : 'Enter at least one model ID.')

  if (compatible) {
    const label = typeof name === 'string' ? name.trim() : ''

    if (!label || label.length > 80) throw new Error('Enter a connection name.')

    return { baseUrl: compatibleBaseUrl(url.href), type, name: label, models: ids }
  }

  return azure
    ? { baseUrl: url.origin, models: ids, type: 'azure' }
    : { baseUrl: (baseUrl as string).trim().replace(ENDPOINT, '$1'), models: ids }
}

export const readCustomProviders = (userDir: string) =>
  readProviderSettings(userDir, (provider, value) =>
    isAgent(provider) ? parseCustomProvider(value, provider) : undefined,
  )

function writeCustomProvider(
  userDir: string,
  provider: CustomProviderAgent,
  value: CustomProvider | null,
): void {
  const { [provider]: _previous, ...others } = readCustomProviders(userDir)

  writeProviderSettings(userDir, value ? { ...others, [provider]: value } : others)
}

export const compatibleStore = (store: KeyStore, dir: string) =>
  compatibleCredentials(
    store,
    providerAccount(dir, 'opencode'),
    () => readCustomProviders(dir).opencode,
  )

/** A gateway of OpenAI's shape on this computer may need no key at all. */
const keyOptional = (provider: CustomProviderAgent, parsed: CustomProvider) =>
  provider === 'opencode' && isKeylessOpenCode(parsed)

/** Tests a provider before it is saved, with the typed key or else the stored one. */
export async function checkCustomProvider(
  store: KeyStore,
  userDir: string,
  provider: unknown,
  value: unknown,
): Promise<CustomProviderCheck> {
  if (!isAgent(provider)) throw new Error('Unknown runtime.')
  const parsed = parseCustomProvider(value, provider, true)

  if (isGoogleCloud(parsed)) throw new Error('A Google Cloud project has no key to test.')
  requireOpenCodeBridge(provider, parsed, typedKey(value))
  const key = isCompatibleConnection(parsed)
    ? typedCompatibleKey(value) || (await compatibleStore(store, userDir).read(parsed))
    : provider === 'opencode'
      ? ''
      : await keyFor(store, userDir, provider, value)

  if (!key && !keyOptional(provider, parsed)) throw new Error('Enter the API key.')
  if (key && !PROVIDER_KEY_PATTERN.test(key)) throw new Error('Paste the whole API key.')

  return checkWithKey(provider, parsed, key ?? '')
}

/**
 * Saves a provider, its key first: without a credential store to hold the key nothing is
 * saved, since a key is never kept in a file. An edit without a key keeps the stored one.
 * Null removes both, the key first: a key the store will not delete keeps the provider listed,
 * so it is never shown as removed while its key stays behind. A key already gone is no error.
 */
export async function saveCustomProvider(
  store: KeyStore,
  userDir: string,
  provider: unknown,
  value: unknown,
): Promise<void> {
  if (!isAgent(provider)) throw new Error('Unknown runtime.')
  if (value === null) {
    await deleteProviderCredentials(store, userDir, provider)
    writeCustomProvider(userDir, provider, null)

    return
  }
  const parsed = parseCustomProvider(value, provider)
  const key = typedKey(value)

  requireOpenCodeBridge(provider, parsed, key)
  if (key && !PROVIDER_KEY_PATTERN.test(key)) throw new Error('Paste the whole API key.')
  if (isCompatibleConnection(parsed)) {
    await compatibleStore(store, userDir).save(parsed, key, (saved) =>
      writeCustomProvider(userDir, provider, saved),
    )
    await store.delete(providerAccount(userDir, provider)).catch(() => {})

    return
  }
  if (provider === 'opencode') {
    writeCustomProvider(userDir, provider, parsed)
    await deleteProviderCredentials(store, userDir, provider).catch(() => {})

    return
  }
  // Only Codex needs a particular API of a gateway: Azure's serves it.
  const probeKey =
    provider === 'codex' && !parsed.type && (await keyFor(store, userDir, provider, value))

  // An unreachable one may be saved: the gateway may simply not be running yet.
  const check = probeKey && (await checkWithKey(provider, parsed, probeKey))

  if (check && 'failure' in check && check.failure?.reason === 'api')
    throw new Error(
      'Codex needs the OpenAI Responses API, which this URL doesn’t serve. Use the provider’s base URL, such as https://api.example.com/v1.',
    )

  if (isGoogleCloud(parsed)) {
    googleCloudEnv(parsed) // Signed in to gcloud, or this says how.
    await store.delete(providerAccount(userDir, provider)).catch(() => {}) // A Gemini API key's.
  } else if (key) {
    await storeProviderKey(store, providerAccount(userDir, provider), key)
  } else if (!readCustomProviders(userDir)[provider]) throw new Error('Enter the API key.')
  writeCustomProvider(userDir, provider, parsed)
}

/**
 * The saved provider of the agent with this home, and its key; undefined without a provider.
 * Rejects when the key cannot be read, so the agent never starts without it. Given the CLI
 * that will run, Codex's catalog of the provider's models is written first.
 */
export async function customProviderLaunch(
  store: KeyStore,
  provider: LocalAgentProvider,
  agentHome: string,
  run?: { cliPath: string; env: NodeJS.ProcessEnv },
): Promise<CustomProviderLaunch | undefined> {
  // A home sits in its account's directory, `users/<userId>`, beside the saved providers.
  const dir = path.dirname(agentHome)
  const saved = isAgent(provider) ? readCustomProviders(dir)[provider] : undefined

  if (!saved || !isAgent(provider)) return
  if (isGoogleCloud(saved)) return { models: [], env: googleCloudEnv(saved) }
  if (isCompatibleConnection(saved))
    return compatibleLaunch(
      saved,
      saved.models.map((id) => opencodeModel(saved, id)),
      () => compatibleStore(store, dir).read(saved),
      Boolean(run),
      agentHome,
    )
  const key = await store.get(providerAccount(dir, provider))

  requireOpenCodeBridge(provider, saved, key ?? '')
  if (!key && !keyOptional(provider, saved))
    throw new Error('The custom provider’s API key is missing. Enter it again.')
  if (run && provider === 'codex') await prepareCodexCatalog(agentHome, run.cliPath, run.env, saved)

  return {
    // OpenCode names a model by its provider too, as its config does (custom-provider-opencode.ts).
    models:
      provider === 'opencode' ? saved.models.map((id) => opencodeModel(saved, id)) : saved.models,
    env: {
      ...(key && provider !== 'opencode' ? { [PROVIDER_KEY_ENV[provider]]: key } : {}),
      ...(provider === 'antigravity' ? { GOOGLE_GEMINI_BASE_URL: saved.baseUrl } : {}),
    },
  }
}

/**
 * Claude Code's own gateway settings, whose `availableModels` lists exactly the given ids;
 * undefined without a provider. They replace an API-key sign-in's key, which would otherwise
 * go to the gateway as well.
 */
export function claudeProviderSettings(userDir: string) {
  const provider = readCustomProviders(userDir)['claude-code']

  if (!provider) return

  return {
    env: { ANTHROPIC_BASE_URL: provider.baseUrl },
    ...(provider.models.length > 0
      ? { availableModels: provider.models, model: provider.models[0] }
      : {}),
  }
}
