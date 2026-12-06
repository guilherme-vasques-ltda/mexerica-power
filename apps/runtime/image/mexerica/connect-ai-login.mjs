// Mexerica: the "Connect your AI" cards in OpenCode's sign-in (opencode-login.mjs). Each card
// brings its provider, so the person picks the AI and pastes only the key. A card OpenCode
// already knows is that provider; Maritaca and "Other compatible AI" are a provider written in
// OpenCode's config here, with only the address and the models. The key goes only to
// OpenCode's own credential store, through the save the caller passes; it is never written to
// the config, never part of a frame, and never in an error.
import { createHash } from 'node:crypto'
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises'
import { dirname } from 'node:path'

const PREFIX = 'mexerica-card:'
const OPENAI_COMPATIBLE = '@ai-sdk/openai-compatible'
const ATTEMPTS = 3
// Another AI's provider id names its address, so a saved key never follows a new address.
const OTHER = 'mexerica-other'

/** The cards, in the order they are offered. `provider` is OpenCode's own id for that AI. */
export const CONNECT_AI_CARDS = [
  {
    id: 'maritaca',
    label: 'Maritaca AI',
    provider: 'mexerica-maritaca',
    baseURL: 'https://chat.maritaca.ai/api',
    models: ['S5', 'S5-br-sp'],
  },
  {
    id: 'fireworks',
    label: 'Fireworks',
    provider: 'fireworks-ai',
    baseURL: 'https://api.fireworks.ai/inference/v1',
  },
  { id: 'kimi', label: 'Kimi', provider: 'moonshotai', baseURL: 'https://api.moonshot.ai/v1' },
  { id: 'glm', label: 'GLM', provider: 'zai', baseURL: 'https://api.z.ai/api/paas/v4' },
  // OpenRouter lists its models to anyone, so only /key proves a key.
  {
    id: 'openrouter',
    label: 'OpenRouter',
    provider: 'openrouter',
    baseURL: 'https://openrouter.ai/api/v1',
    proof: '/key',
  },
  { id: 'other', label: 'Other compatible AI', provider: OTHER },
]

const written = (card) => card.id === 'maritaca' || card.id === 'other'
const isOther = (id) => id.startsWith(`${OTHER}-`)

/** The provider id a card's key is saved under: another AI's is bound to its address. */
export function cardProvider(card, baseURL) {
  if (card.provider !== OTHER) return card.provider
  return `${OTHER}-${createHash('sha256').update(baseURL).digest('hex').slice(0, 16)}`
}

/**
 * The cards OpenCode can take here, first in the provider list. A card OpenCode does not know
 * is left out; with `config` false (OpenCode 2.x keeps its own store), so are the ones written
 * in the config.
 */
export function connectAiOptions({ all, connected = [], config = true }) {
  const known = new Set(all.map(({ id }) => id))
  return CONNECT_AI_CARDS.filter((card) => (written(card) ? config : known.has(card.provider))).map(
    (card) => ({
      value: PREFIX + card.id,
      label: card.label,
      ...(connected.some((id) => id === card.provider || (card.provider === OTHER && isOther(id)))
        ? { hint: 'Connected' }
        : {}),
    }),
  )
}

export const isConnectAiCard = (value) => value.startsWith(PREFIX)

/** An https address without the trailing slashes a pasted one may carry. */
export function httpsAddress(text) {
  try {
    const url = new URL(text.trim())
    if (url.protocol !== 'https:' || url.username || url.password || url.search || url.hash)
      return undefined
    return url.href.replace(/\/+$/u, '')
  } catch {
    return undefined
  }
}

/**
 * One request with the key: \`refused\` on 401 or 403, the model ids when the route lists
 * them, and nothing when it cannot tell, such as when the address does not answer.
 */
export async function proveKey(baseURL, route, key, fetchImpl = fetch) {
  const response = await fetchImpl(baseURL + route, {
    headers: { authorization: `Bearer ${key}` },
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined)
  if (!response) return {}
  if (response.status === 401 || response.status === 403) {
    void response.body?.cancel().catch(() => {})
    return { refused: true }
  }
  if (!response.ok || route !== '/models') {
    void response.body?.cancel().catch(() => {})
    return {}
  }
  const body = await response.json().catch(() => undefined)
  const ids = Array.isArray(body?.data)
    ? body.data.map((model) => model?.id).filter((id) => typeof id === 'string' && id)
    : []
  return ids.length ? { models: ids } : {}
}

/** Writes the card's provider in OpenCode's config, keeping everything else in it. */
export async function writeCardProvider(file, provider, { name, baseURL, models }) {
  let config = {}
  try {
    config = JSON.parse(await readFile(file, 'utf8'))
  } catch (error) {
    if (error.code !== 'ENOENT') throw new Error('OpenCode config is not plain JSON')
  }
  if (typeof config !== 'object' || config === null || Array.isArray(config))
    throw new Error('OpenCode config is not plain JSON')
  config.provider = {
    ...config.provider,
    [provider]: {
      npm: OPENAI_COMPATIBLE,
      name,
      options: { baseURL },
      models: Object.fromEntries(models.map((id) => [id, { name: id }])),
    },
  }
  await mkdir(dirname(file), { recursive: true, mode: 0o700 })
  const temporary = `${file}.${String(process.pid)}.tmp`
  await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, file)
}

/** Takes every other address's provider out of the config, keeping \`kept\`; returns their ids. */
export async function forgetOtherProviders(file, kept) {
  const config = JSON.parse(await readFile(file, 'utf8'))
  const gone = Object.keys(config.provider ?? {}).filter((id) => isOther(id) && id !== kept)
  if (!gone.length) return gone
  for (const id of gone) delete config.provider[id]
  const temporary = `${file}.${String(process.pid)}.tmp`
  await writeFile(temporary, `${JSON.stringify(config, null, 2)}\n`, { mode: 0o600 })
  await rename(temporary, file)
  return gone
}

/**
 * Signs OpenCode in with the card the person chose: the key, proved before it is saved, and
 * for a written provider its address and models first. `saveKey(provider, key)` stores it and
 * `removeKey(provider)` drops the key of an address another AI no longer uses.
 */
export async function connectAiCard(
  value,
  { choose, input, saveKey, removeKey, configFile, fetchImpl = fetch },
) {
  const card = CONNECT_AI_CARDS.find(({ id }) => PREFIX + id === value)
  if (!card) throw new Error('Unknown card')
  let baseURL = card.baseURL
  if (!baseURL) {
    baseURL = httpsAddress(
      await input({ message: 'API address', placeholder: 'https://api.example.com/v1' }),
    )
    if (!baseURL) throw new Error('Not an https address')
  }
  let message = `${card.label} API key`
  for (let attempt = 1; ; attempt++) {
    const key = await input({ message, secret: true })
    const proof = await proveKey(baseURL, card.proof ?? '/models', key, fetchImpl)
    if (proof.refused) {
      if (attempt === ATTEMPTS) throw new Error('Key refused')
      message = `${card.label} refused this key. Paste the API key again.`
      continue
    }
    const provider = cardProvider(card, baseURL)
    if (written(card)) {
      const models = await cardModels(card, proof.models, { choose, input })
      await writeCardProvider(configFile, provider, { name: card.label, baseURL, models })
    }
    await saveKey(provider, key)
    // The previous address keeps its own key until the new one is saved; then both go.
    if (card.provider === OTHER)
      for (const id of await forgetOtherProviders(configFile, provider).catch(() => []))
        if (removeKey) await removeKey(id).catch(() => {})
    return
  }
}

/** Maritaca keeps its models, the ones it lists first; another AI's model is picked or typed. */
async function cardModels(card, listed, { choose, input }) {
  if (card.models) {
    if (!listed?.length) return [...card.models]
    const kept = card.models.filter((id) => listed.includes(id))
    return kept.length ? kept : listed
  }
  if (listed?.length)
    return [
      await choose(
        'Choose a model',
        listed.slice(0, 100).map((id) => ({ value: id, label: id })),
      ),
    ]
  return [await input({ message: 'Model name' })]
}
