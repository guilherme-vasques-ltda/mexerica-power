// The AIs connected with a key on this computer, as Pi keeps them (pi-connections.mjs): each a
// provider of its own in the agent's home, so any number can share one service. A key goes from the
// form to Pi's file and is never read back to a window, a log or the server.
import path from 'node:path'

import {
  addModels,
  findConnection,
  listConnections,
  MAX_MODELS,
  piAgentRoot,
  removeConnection,
  renameConnection,
  saveConnection,
} from '../../../../runtime/image/mexerica/pi-connections.mjs'
import { modelLimit } from '../../../shared/mexerica/model-limits.ts'
import { sessionHomesRoot } from '../local-runtime/config.ts'

import { PROVIDER_KEY_PATTERN, LOOPBACK_PROVIDER_HOSTS } from './compatible-connection.ts'
import { providerChecks, verifiedCard } from './engine/provider-checks.ts'
import { connectAiProviderFor } from './provider-key-proof.ts'

import type { PiConnection, PiModel } from '../../../../runtime/image/mexerica/pi-connections.mjs'
import type { PiConnectionRow } from '../../../shared/mexerica/pi-connections.ts'
import type { CopyableConnection, OwnKey } from './engine/catalog-pi.ts'
import type { ModelDiscovery } from './engine/provider-discovery.ts'

type EngineSetup = Parameters<typeof verifiedCard>[0]
type Checked = NonNullable<EngineSetup['value']> & { apiKey: string }

/** Where the computer's own Pi lives for one account. */
export const piHome = (dataDir: string, userId: string) =>
  path.join(dataDir, 'users', userId, 'pi-home')

/** The connection Pi has with this key at this address: the same account pays on both sides. */
export const pairedWith = (dataDir: string) => (userId: string, key: OwnKey) =>
  findConnection(piAgentRoot(piHome(dataDir, userId)), key)

const refused = () => new Error('The service did not accept this key.')

/** The address as the cards know it, from the one Pi's own client starts from. */
function cardAddress({ baseUrl, protocol }: PiConnection) {
  if (protocol === 'anthropic-messages' || baseUrl === 'https://api.mistral.ai')
    return `${baseUrl}/v1`

  return baseUrl === 'https://generativelanguage.googleapis.com/v1beta'
    ? `${baseUrl}/openai`
    : baseUrl
}

const chats = (id: string, { details, kinds }: ModelDiscovery) => {
  const detail = details?.[id]

  return (
    !kinds?.[id] &&
    detail?.supportsGenerateContent !== false &&
    (!detail?.operations?.length || detail.operations.includes('chat'))
  )
}

const sized = (id: string, { details }: ModelDiscovery): PiModel => {
  const { limits, inputs } = details?.[id] ?? {}

  return {
    id,
    contextWindow: limits?.contextTokens ?? limits?.inputTokens,
    maxTokens: limits?.outputTokens,
    input: inputs,
  }
}

/** The chosen model first, then every other chat model the service lists for this key. */
async function currentModels(value: Checked, signal: AbortSignal): Promise<PiModel[]> {
  const route = { baseUrl: value.baseUrl, protocol: value.type as PiConnection['protocol'] }
  const found = await providerChecks('discover', { ...route, apiKey: value.apiKey }, signal)
  const listed = (found.models ?? []).filter(
    (id) => chats(id, found) && modelLimit(route, id, Date.now()) !== 'retired',
  )

  return [...new Set([...value.models, ...listed])]
    .slice(0, MAX_MODELS)
    .map((id) => sized(id, found))
}

/** A server on this computer may answer any key, which nothing can prove. */
async function provedHere(value: Checked, signal: AbortSignal) {
  if (!LOOPBACK_PROVIDER_HOSTS.has(URL.parse(value.baseUrl)?.hostname ?? '')) return false
  const { status } = await providerChecks(
    'key',
    {
      baseUrl: value.baseUrl,
      protocol: value.type as PiConnection['protocol'],
      apiKey: value.apiKey,
    },
    signal,
  )

  return status === 'unverified'
}

const numbered = (label: string, taken: ReadonlySet<string>) => {
  if (!taken.has(label)) return label
  let number = 2

  while (taken.has(`${label} ${number}`)) number++

  return `${label} ${number}`
}

/** The connections in one agent home. Every change ends with the agent started again. */
export function piConnections(home: string, restart: () => Promise<unknown>) {
  const dir = piAgentRoot(home)
  const one = (id: string) => {
    const connection = listConnections(dir).find((row) => row.id === id)

    if (!connection) throw new Error('This connection is no longer on this computer.')

    return connection
  }

  return {
    list: (): PiConnectionRow[] =>
      listConnections(dir).map((row) => ({
        id: row.id,
        name: row.name,
        card: connectAiProviderFor(cardAddress(row))?.id ?? 'other',
        host: new URL(row.baseUrl).host,
        models: row.models.length,
        ready: row.ready,
      })),
    async connect({ card, label, value }: EngineSetup, signal: AbortSignal): Promise<string> {
      const checked = value as Checked

      if (!(card === 'other' && (await provedHere(checked, signal))))
        await verifiedCard({ card, label, value }, signal)
      const models = await currentModels(checked, signal)

      signal.throwIfAborted()
      const names = new Set(listConnections(dir).map(({ name }) => name))
      const id = saveConnection(dir, {
        name: numbered(label, names),
        protocol: checked.type as PiConnection['protocol'],
        baseUrl: checked.baseUrl,
        models,
        key: checked.apiKey,
      })

      await restart()

      return id
    },
    /**
     * The built-in AI's connection, for Pi too: the same key, address, name and models, without the
     * ones its owner hid that no Agent uses. Copied again, it is still one. True once it changed.
     */
    async copy(source: CopyableConnection, used: string[], signal: AbortSignal) {
      const { label, protocol, baseUrl, key } = source
      const kept = used.filter((id) => source.available.includes(id))
      const wanted = [...new Set([...source.models, ...kept])].slice(0, MAX_MODELS)
      const id = findConnection(dir, source)
      const missing = id ? wanted.filter((model) => !one(id).models.includes(model)) : wanted

      if (id && !missing.length) return false
      const found = await providerChecks('discover', { baseUrl, protocol, apiKey: key }, signal)
      const models = missing.map((model) => sized(model, found))

      signal.throwIfAborted()
      if (id) addModels(dir, id, models)
      else {
        const names = new Set(listConnections(dir).map(({ name }) => name))

        saveConnection(dir, { name: numbered(label, names), protocol, baseUrl, models, key })
      }
      await restart()

      return true
    },
    /** A new key for one connection, proved at the address that connection already has. */
    async replaceKey(id: string, typed: unknown, signal: AbortSignal) {
      const key = typeof typed === 'string' ? typed.trim() : ''
      const saved = one(id)

      if (!PROVIDER_KEY_PATTERN.test(key)) throw refused()
      const value: Checked = {
        baseUrl: cardAddress(saved),
        type: saved.protocol,
        models: saved.models.slice(0, 1),
        apiKey: key,
      }
      const card = connectAiProviderFor(value.baseUrl)?.id ?? 'other'

      if (!(await provedHere(value, signal)))
        await verifiedCard({ card, label: saved.name, value }, signal).catch(() => {
          throw refused()
        })
      const models = await currentModels(value, signal)

      signal.throwIfAborted()
      saveConnection(dir, { id, key, models: models.length > 1 ? models : saved.models })
      await restart()
    },
    async rename(id: string, name: unknown) {
      renameConnection(dir, one(id).id, String(name))
      await restart()
    },
    async remove(id: string) {
      removeConnection(dir, one(id).id, sessionHomesRoot(home))
      await restart()
    },
  }
}
