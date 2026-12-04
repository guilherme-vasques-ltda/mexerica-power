// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// A model provider of the user's own (a gateway, a proxy, another vendor's compatible API) for
// this computer's Claude Code, Codex and OpenCode, wired the way each CLI already supports one.

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import path from 'node:path'

import { credentialServices } from '../../../../../brand/credential-services.ts'
import {
  compatibleCredentials,
  compatibleLaunch,
  deleteProviderCredentials,
  isCompatibleConnection,
  isCompatibleProtocol,
  PROVIDER_KEY_PATTERN,
  providerAccount,
  storeProviderKey,
} from '../mexerica/compatible-connection.ts'
import { compatibleBaseUrl } from '../mexerica/compatible-provider-bridge.ts'

import { CODEX_KEY_ENV, prepareCodexCatalog } from './custom-provider-codex.ts'
import { checkWithKey } from './custom-provider-probe.ts'

import type { CustomProviderCheck } from './custom-provider-probe.ts'
import type { LocalAgentProvider } from './providers.ts'
import type { CustomProviderSaved } from '../../../src/mexerica/compatible-provider-types.ts'
import type {
  CustomProviderAgent,
  CustomProviderLaunch,
  KeyStore,
} from '../mexerica/compatible-connection.ts'

export { providerAccount }
export type { CustomProviderAgent, KeyStore }
export type CustomProvider = CustomProviderSaved

/** The credential store's service the keys are kept under, one item per account and agent. */
export const PROVIDER_KEYCHAIN_SERVICE = credentialServices.provider

/** Claude Code's gateway token, and the variables Codex's and OpenCode's configs name. */
export const PROVIDER_KEY_ENV: Record<CustomProviderAgent, string> = {
  'claude-code': 'ANTHROPIC_AUTH_TOKEN',
  codex: CODEX_KEY_ENV,
  opencode: 'NUPHOS_OPENCODE_PROVIDER_KEY',
}

/** OpenCode's provider of OpenAI's shape, which prefixes its model ids; Azure's is `azure`. */
export const OPENCODE_PROVIDER_ID = 'nuphos-custom'
export const opencodeModel = (provider: CustomProvider, id: string) =>
  `${provider.type === 'azure' ? 'azure' : OPENCODE_PROVIDER_ID}/${id}`

const FILE = 'custom-providers.json'
const MAX_MODELS = 50
const MODEL_ID = /^[\w.:/@[\]-]{1,200}$/u
const AZURE = /^https:\/\/[a-z0-9][a-z0-9-]{1,62}\.openai\.azure\.com$/iu
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

export const isAgent = (provider: unknown): provider is CustomProviderAgent =>
  provider === 'claude-code' || provider === 'codex' || provider === 'opencode'

/** HTTPS, or plain HTTP to a gateway on this computer; never credentials in the URL. */
export function parseCustomProvider(
  value: unknown,
  provider?: CustomProviderAgent,
  checking = false,
): CustomProvider {
  const { baseUrl, models, type, name } = (value ?? {}) as Record<string, unknown>
  const azure = provider !== 'claude-code' && type === 'azure'
  const compatible = provider === 'opencode' && isCompatibleProtocol(type)

  if (isCompatibleProtocol(type) && !compatible) throw new Error('Select an OpenCode runtime.')
  let url: URL

  try {
    url = new URL(typeof baseUrl === 'string' ? baseUrl.trim() : '')
  } catch {
    throw new Error('Enter the base URL, starting with https://.')
  }
  if (
    !(url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname))) ||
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
    : { baseUrl: (baseUrl as string).trim(), models: ids }
}

export function readCustomProviders(
  userDir: string,
): Partial<Record<CustomProviderAgent, CustomProvider>> {
  try {
    const saved = JSON.parse(readFileSync(path.join(userDir, FILE), 'utf8')) as Record<
      string,
      unknown
    >

    return Object.fromEntries(
      Object.entries(saved).flatMap(([provider, value]) => {
        try {
          return isAgent(provider) ? [[provider, parseCustomProvider(value, provider)]] : []
        } catch {
          return []
        }
      }),
    )
  } catch {
    return {}
  }
}

function writeCustomProvider(
  userDir: string,
  provider: CustomProviderAgent,
  value: CustomProvider | null,
): void {
  const { [provider]: _previous, ...others } = readCustomProviders(userDir)
  const saved = value ? { ...others, [provider]: value } : others

  mkdirSync(userDir, { recursive: true, mode: 0o700 })
  writeFileSync(path.join(userDir, FILE), `${JSON.stringify(saved, null, 2)}\n`, { mode: 0o600 })
}

const typedKey = (value: unknown) => {
  const raw = (value as { apiKey?: unknown }).apiKey

  return typeof raw === 'string' ? raw.trim() : ''
}

const compatibleStore = (store: KeyStore, dir: string) =>
  compatibleCredentials(
    store,
    providerAccount(dir, 'opencode'),
    () => readCustomProviders(dir).opencode,
  )

/** The typed key, or else the stored one. */
const keyFor = async (
  store: KeyStore,
  userDir: string,
  provider: CustomProviderAgent,
  value: unknown,
) => typedKey(value) || (await store.get(providerAccount(userDir, provider)).catch(() => null))

/** A gateway of OpenAI's shape on this computer may need no key at all. */
const keyOptional = (provider: CustomProviderAgent, parsed: CustomProvider) =>
  provider === 'opencode' && !parsed.type && LOOPBACK.has(new URL(parsed.baseUrl).hostname)

/** Tests a provider before it is saved, with the typed key or else the stored one. */
export async function checkCustomProvider(
  store: KeyStore,
  userDir: string,
  provider: unknown,
  value: unknown,
): Promise<CustomProviderCheck> {
  if (!isAgent(provider)) throw new Error('Unknown runtime.')
  const parsed = parseCustomProvider(value, provider, true)
  const key = isCompatibleConnection(parsed)
    ? typedKey(value) || (await compatibleStore(store, userDir).read(parsed))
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
  const wasCompatible =
    provider === 'opencode' && isCompatibleConnection(readCustomProviders(userDir).opencode)

  if (value === null) {
    await deleteProviderCredentials(store, userDir, provider)
    writeCustomProvider(userDir, provider, null)

    return
  }
  const parsed = parseCustomProvider(value, provider)
  const key = typedKey(value)

  if (key && !PROVIDER_KEY_PATTERN.test(key)) throw new Error('Paste the whole API key.')
  if (isCompatibleConnection(parsed)) {
    await compatibleStore(store, userDir).save(parsed, key)
    writeCustomProvider(userDir, provider, parsed)

    return
  }
  if (wasCompatible) {
    if (!key && !keyOptional(provider, parsed)) throw new Error('Enter the API key.')
    await compatibleStore(store, userDir).remove()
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

  if (key) {
    await storeProviderKey(store, providerAccount(userDir, provider), key)
  } else if (!readCustomProviders(userDir)[provider] && !keyOptional(provider, parsed))
    throw new Error('Enter the API key.')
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
  if (isCompatibleConnection(saved))
    return compatibleLaunch(
      saved,
      saved.models.map((id) => opencodeModel(saved, id)),
      () => compatibleStore(store, dir).read(saved),
      Boolean(run),
    )
  const key = await store.get(providerAccount(dir, provider))

  if (!key && !keyOptional(provider, saved))
    throw new Error('The custom provider’s API key is missing. Enter it again.')
  if (run && provider === 'codex') await prepareCodexCatalog(agentHome, run.cliPath, run.env, saved)

  return {
    // OpenCode names a model by its provider too, as its config does (custom-provider-opencode.ts).
    models:
      provider === 'opencode' ? saved.models.map((id) => opencodeModel(saved, id)) : saved.models,
    env: key ? { [PROVIDER_KEY_ENV[provider]]: key } : {},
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
