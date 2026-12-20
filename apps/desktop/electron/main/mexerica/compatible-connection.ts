// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import { randomUUID } from 'node:crypto'
import { readFileSync } from 'node:fs'
import path from 'node:path'

import { BRAND_NAME } from '../../../src/mexerica/brand.ts'

import { isClaudeCodeSignIn } from './claude-credential.ts'
import { startCompatibleProviderBridge } from './compatible-provider-bridge.ts'

import type {
  CompatibleProtocol,
  CustomProviderSaved,
} from '../../../src/mexerica/compatible-provider-types.ts'

export type KeyStore = {
  get: (account: string) => Promise<string | null>
  set: (account: string, key: string) => Promise<void>
  delete: (account: string) => Promise<unknown>
}

export type CustomProviderAgent = 'claude-code' | 'codex' | 'opencode' | 'antigravity'
export type CustomProviderLaunch = {
  models: string[]
  env: Record<string, string>
  close?: () => void
}

export const typedKey = (value: unknown) => {
  const raw = (value as { apiKey?: unknown }).apiKey

  return typeof raw === 'string' ? raw.trim() : ''
}

export function typedCompatibleKey(value: unknown) {
  const key = typedKey(value)

  if (isClaudeCodeSignIn(key)) throw new Error('Enter the API key.')

  return key
}

export const keyFor = async (
  store: KeyStore,
  userDir: string,
  provider: CustomProviderAgent,
  value: unknown,
) => typedKey(value) || (await store.get(providerAccount(userDir, provider)).catch(() => null))

/**
 * The key's item, one per runtime, named after the directory the provider is saved in:
 * `users/<userId>` for this computer's own agent, `instances/<id>/users/<userId>` for an added one.
 */
export function providerAccount(userDir: string, provider: CustomProviderAgent): string {
  const userId = path.basename(userDir)
  const runtime = path.dirname(path.dirname(userDir))
  const added = path.basename(path.dirname(runtime)) === 'instances'

  return added ? `${userId}:${provider}:${path.basename(runtime)}` : `${userId}:${provider}`
}

const compatibleAccount = (legacyAccount: string) =>
  `compatible-v1.${Buffer.from(legacyAccount).toString('base64url')}`

export async function deleteProviderCredentials(
  store: KeyStore,
  dir: string,
  provider: CustomProviderAgent,
) {
  const account = providerAccount(dir, provider)

  if (provider === 'opencode') await store.delete(compatibleAccount(account))
  await store.delete(account)
}

export const PROVIDER_KEY_PATTERN = /^\S{1,4096}$/u
export const LOOPBACK_PROVIDER_HOSTS = new Set(['localhost', '127.0.0.1', '[::1]'])
export const isKeylessOpenCode = (provider: CustomProviderSaved) =>
  !provider.type && LOOPBACK_PROVIDER_HOSTS.has(new URL(provider.baseUrl).hostname)

export function requireOpenCodeBridge(
  provider: CustomProviderAgent,
  connection: CustomProviderSaved,
  key: string,
) {
  if (
    provider === 'opencode' &&
    !isCompatibleConnection(connection) &&
    (!isKeylessOpenCode(connection) || key)
  )
    throw new Error(
      'For an OpenCode API key, choose OpenAI Chat Completions or Anthropic Messages.',
    )
}

export const credentialRef = Symbol('compatible credential reference')
export type StoredCustomProvider = CustomProviderSaved & { [credentialRef]?: string }
type CompatibleConnection = StoredCustomProvider & { type: CompatibleProtocol }
type Binding = Pick<CompatibleConnection, 'type' | 'baseUrl'> & { key: string; ref: string }

export function withCredentialRef(provider: StoredCustomProvider, ref: unknown) {
  const next = { ...provider }

  if (typeof ref === 'string') Object.defineProperty(next, credentialRef, { value: ref })

  return next
}

export const isCompatibleProtocol = (type: unknown): type is CompatibleProtocol =>
  type === 'openai-chat' || type === 'anthropic-messages'

export const isCompatibleConnection = (
  connection: CustomProviderSaved | undefined,
): connection is CompatibleConnection => isCompatibleProtocol(connection?.type)

export async function storeProviderKey(store: KeyStore, account: string, key: string) {
  try {
    await store.set(account, key)
  } catch {
    throw new Error(
      `This computer has no secure credential store ${BRAND_NAME} can use, so the key was not saved.${
        process.platform === 'linux'
          ? '\n\nOn Linux, install and unlock a Secret Service keyring (GNOME Keyring or KWallet), then try again.'
          : ''
      }`,
    )
  }
}

export function compatibleCredentials(
  store: KeyStore,
  legacyAccount: string,
  savedConnection: () => StoredCustomProvider | undefined,
) {
  const account = compatibleAccount(legacyAccount)
  const bindings = async () => {
    const raw = await store.get(account)
    const parsed: unknown = JSON.parse(raw ?? '[]')

    return (Array.isArray(parsed) ? parsed : []) as Binding[]
  }
  const attached = (saved: StoredCustomProvider | undefined, items: Binding[]) =>
    saved?.[credentialRef]
      ? items.find(
          ({ type, baseUrl, ref }) =>
            type === saved.type && baseUrl === saved.baseUrl && ref === saved[credentialRef],
        )
      : undefined

  const read = async (expected: CompatibleConnection) => {
    try {
      const saved = savedConnection()

      if (saved?.type !== expected.type || saved.baseUrl !== expected.baseUrl) return null
      if (expected[credentialRef] && saved[credentialRef] !== expected[credentialRef]) return null
      const key = attached(saved, await bindings())?.key
      const current = savedConnection()

      if (
        current?.type !== saved.type ||
        current.baseUrl !== saved.baseUrl ||
        current[credentialRef] !== saved[credentialRef]
      )
        return null

      return typeof key === 'string' && PROVIDER_KEY_PATTERN.test(key) && !isClaudeCodeSignIn(key)
        ? key
        : null
    } catch {
      return null
    }
  }

  return {
    read,
    save: async (
      connection: CompatibleConnection,
      key: string,
      persist: (saved: StoredCustomProvider) => void,
    ) => {
      const saved = savedConnection()

      if (!key) {
        if (!(await read(connection))) throw new Error('Enter the API key.')
        persist(withCredentialRef(connection, saved?.[credentialRef]))

        return
      }
      if (isClaudeCodeSignIn(key)) throw new Error('Enter the API key.')
      const { type, baseUrl } = connection
      const ref = randomUUID()
      const previous = attached(saved, await bindings())
      const next = { type, baseUrl, key, ref }

      await storeProviderKey(store, account, JSON.stringify(previous ? [previous, next] : [next]))
      persist(withCredentialRef(connection, ref))
      await store.set(account, JSON.stringify([next])).catch(() => {})
    },
  }
}

export async function compatibleLaunch(
  saved: CompatibleConnection,
  models: string[],
  key: () => Promise<string | null>,
  run: boolean,
  home: string,
): Promise<CustomProviderLaunch> {
  if (!(await key())) throw new Error('The custom provider’s API key is missing. Enter it again.')
  if (!run) return { models, env: {} }
  let picked: unknown

  try {
    const file = path.join(home, '.config', 'opencode', 'opencode.json')

    picked = (JSON.parse(readFileSync(file, 'utf8')) as { model?: unknown }).model
  } catch {
    picked = null
  }
  const selected = models.find((model) => model === picked)
  const advertised = selected ? [selected, ...models.filter((model) => model !== selected)] : models
  const bridge = await startCompatibleProviderBridge({ ...saved, protocol: saved.type, key })

  return {
    models: advertised,
    env: {
      MEXERICA_COMPATIBLE_BRIDGE: JSON.stringify({
        origin: bridge.origin,
        control: bridge.control,
        protocol: saved.type,
        name: saved.name,
        models: saved.models,
        defaultModel: advertised[0],
      }),
    },
    close: bridge.close,
  }
}
