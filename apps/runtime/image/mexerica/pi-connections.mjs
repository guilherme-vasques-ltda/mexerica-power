// Mexerica: every AI a person connects with a key is a provider of its own in Pi. The address and
// the models go to Pi's models.json and the key to its auth.json, both under an id no other
// connection has, so two connections to one service never share or replace a key. Pi copies both
// files to each conversation (pi-session.mjs). Desktop writes them with this module too.
import { randomBytes } from 'node:crypto'
import { lstatSync, mkdirSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'

import { literal, MODEL_SETTINGS, writeJson } from '../pi-session.mjs'

const PREFIX = 'key-'
const LOOPBACK = new Set(['127.0.0.1', 'localhost', '[::1]'])
const MODEL_ID = /^[\w.:/@[\]-]{1,200}$/u
const KEY = /^\S{1,4096}$/u
const MAX_LIST = 4 * 1024 * 1024
export const MAX_MODELS = 1000

/** Services Pi speaks to in their own format, which keeps what the compatible one drops. */
const NATIVE = {
  'api.openai.com': { api: 'openai-responses' },
  'api.mistral.ai': { api: 'mistral-conversations', baseUrl: 'https://api.mistral.ai' },
  'generativelanguage.googleapis.com': {
    api: 'google-generative-ai',
    baseUrl: 'https://generativelanguage.googleapis.com/v1beta',
  },
}
const APIS = {
  'openai-chat': 'openai-completions',
  'anthropic-messages': 'anthropic-messages',
  google: 'google-generative-ai',
}

// OpenAI lists every model it has under one address, most of which hold no conversation.
const NOT_CHAT =
  /embedding|whisper|tts|dall-e|moderation|transcribe|realtime|image|audio|sora|babbage|davinci/u
const converses = (host, id) => host !== 'api.openai.com' || !NOT_CHAT.test(id)

export const isKeyConnection = (id) => id.startsWith(PREFIX)
export const piAgentRoot = (home) => join(home, '.pi', 'agent')

/** An https address, or http on this computer, without the slashes a pasted one may carry. */
export function connectionAddress(text) {
  let url
  try {
    url = new URL(String(text).trim())
  } catch {
    throw new Error('Not an address')
  }
  if (
    !(url.protocol === 'https:' || (url.protocol === 'http:' && LOOPBACK.has(url.hostname))) ||
    url.username ||
    url.password ||
    url.search ||
    url.hash
  )
    throw new Error('Not an address')
  return url.href.replace(/\/+$/u, '')
}

/** How Pi reaches an address of the given format. */
export function piRoute(protocol, address) {
  if (!Object.hasOwn(APIS, protocol)) throw new Error('Unknown format')
  const baseUrl = connectionAddress(address)
  const { hostname } = new URL(baseUrl)
  if (Object.hasOwn(NATIVE, hostname)) return { baseUrl, ...NATIVE[hostname] }
  // Pi's Anthropic client adds /v1/messages itself.
  if (protocol === 'anthropic-messages')
    return { api: APIS[protocol], baseUrl: baseUrl.replace(/\/v1$/u, '') }
  if (protocol === 'openai-chat' && !hostname.endsWith('.azure.com'))
    // Pi takes an address it does not know for OpenAI's own, whose newer fields others refuse.
    return {
      api: APIS[protocol],
      baseUrl,
      compat: { supportsStore: false, maxTokensField: 'max_tokens' },
    }
  return { api: APIS[protocol], baseUrl }
}

/** A file Pi keeps: empty when missing, and an error when unreadable, so it is never overwritten. */
function read(file) {
  let text
  try {
    text = readFileSync(file, 'utf8')
  } catch (error) {
    if (error.code === 'ENOENT') return {}
    throw new Error('Pi’s settings could not be read')
  }
  try {
    const value = JSON.parse(text)
    if (value && typeof value === 'object' && !Array.isArray(value)) return value
  } catch {
    // Reported below: a parse error can quote the file.
  }
  throw new Error('Pi’s settings could not be read')
}

const files = (dir) => ({
  auth: join(dir, 'auth.json'),
  models: join(dir, 'models.json'),
  settings: join(dir, 'settings.json'),
})

/** An empty login is no login: Desktop and the runtime take the file for one. */
const writeOrRemove = (file, value) =>
  Object.keys(value).length ? writeJson(file, value) : rmSync(file, { force: true })

function newId(name, taken) {
  const slug =
    name
      .normalize('NFD')
      .toLowerCase()
      .replace(/[^a-z0-9]+/gu, '-')
      .replace(/^-|-$/gu, '')
      .slice(0, 24) || 'ai'
  for (;;) {
    // Never a number: a removed connection's id must not come back with another account's key.
    const id = `${PREFIX}${slug}-${randomBytes(3).toString('hex')}`
    if (!Object.hasOwn(taken, id)) return id
  }
}

const positive = (value) => Number.isSafeInteger(value) && value > 0

function modelEntry(model, connection) {
  const { id, contextWindow, maxTokens, reasoning, input } =
    typeof model === 'string' ? { id: model } : model
  return {
    id,
    // Pi lists a model by its provider's id; the connection's name tells two accounts apart.
    name: `${id} · ${connection}`,
    ...(positive(contextWindow) ? { contextWindow } : {}),
    ...(positive(maxTokens) ? { maxTokens } : {}),
    ...(reasoning === true ? { reasoning } : {}),
    ...(input?.includes('image') ? { input: ['text', 'image'] } : {}),
  }
}

function checkedName(name, key) {
  const label = typeof name === 'string' ? name.trim() : ''
  if (!label || label.length > 100 || /[\r\n]/u.test(label) || (key && label.includes(key)))
    throw new Error('Enter a connection name.')
  return label
}

const savedKey = (entry) =>
  typeof entry?.key === 'string' ? entry.key.replace(/\$([$!])/gu, '$1') : ''

/** Keeps what was declared for a connection beside it, where google-files.mjs reads it. */
export function saveGoogleAccess(dir, id, change) {
  const { models } = files(dir)
  const config = read(models)
  const entry = isKeyConnection(id) ? config.providers?.[id] : undefined
  if (!entry) throw new Error('Unknown connection')
  const googleAccess = { ...entry.googleAccess, ...change }
  writeJson(models, {
    ...config,
    providers: { ...config.providers, [id]: { ...entry, googleAccess } },
  })
}

/** The connections in this agent directory, never with a key. */
export function listConnections(dir) {
  const { auth, models } = files(dir)
  const keys = read(auth)
  return Object.entries(read(models).providers ?? {})
    .filter(([id]) => isKeyConnection(id))
    .map(([id, entry]) => ({
      id,
      name: entry.name ?? id,
      baseUrl: entry.baseUrl,
      protocol: entry.api === 'anthropic-messages' ? 'anthropic-messages' : 'openai-chat',
      models: (entry.models ?? []).map((model) => model.id),
      ready: Boolean(savedKey(keys[id])),
    }))
}

/** The id of the connection that already has this key at this address, never another account's. */
export function findConnection(dir, { protocol, baseUrl, key }) {
  const { auth, models } = files(dir)
  const route = piRoute(protocol, baseUrl)
  const keys = read(auth)
  return Object.entries(read(models).providers ?? {}).find(
    ([id, entry]) =>
      isKeyConnection(id) &&
      entry.api === route.api &&
      entry.baseUrl === route.baseUrl &&
      savedKey(keys[id]) === key,
  )?.[0]
}

/** Lists more models on one connection, after the ones it has; its key stays as it is. */
export function addModels(dir, id, models) {
  const { models: file } = files(dir)
  const config = read(file)
  const entry = isKeyConnection(id) ? config.providers?.[id] : undefined
  if (!entry) throw new Error('Unknown connection')
  const listed = new Set(entry.models.map((model) => model.id))
  const more = models.filter((model) => !listed.has(model.id))
  if (listed.size + more.length > MAX_MODELS || more.some(({ id: model }) => !MODEL_ID.test(model)))
    throw new Error('Enter at least one model ID.')
  const next = [...entry.models, ...more.map((model) => modelEntry(model, entry.name))]
  writeJson(file, {
    ...config,
    providers: { ...config.providers, [id]: { ...entry, models: next } },
  })
}

/** Adds a connection, or with `id` gives that one a new key and its current models. */
export function saveConnection(dir, { id, name, protocol, baseUrl, models, key, start = false }) {
  if (typeof key !== 'string' || !KEY.test(key)) throw new Error('Paste the whole API key.')
  const file = files(dir)
  const config = read(file.models)
  const keys = read(file.auth)
  const settings = read(file.settings)
  const providers = config.providers ?? {}
  if (id !== undefined && !(isKeyConnection(id) && Object.hasOwn(providers, id)))
    throw new Error('Unknown connection')
  const label = checkedName(id ? providers[id].name : name, key)
  const list = new Map(
    models
      .map((model) => (typeof model === 'string' ? { id: model } : model))
      .map((m) => [m.id, m]),
  )
  if (
    !list.size ||
    list.size > MAX_MODELS ||
    [...list.keys()].some((model) => !MODEL_ID.test(model) || model.includes(key))
  )
    throw new Error('Enter at least one model ID.')
  const route = id
    ? (({ api, baseUrl: url, compat }) => ({ api, baseUrl: url, ...(compat && { compat }) }))(
        providers[id],
      )
    : piRoute(protocol, baseUrl)
  if (route.baseUrl.includes(key)) throw new Error('Not an address')
  const target = id ?? newId(label, { ...providers, ...keys })
  const { hostname } = new URL(route.baseUrl)
  const entries = [...list.values()]
    .filter((model, index) => index === 0 || converses(hostname, model.id))
    .map((model) => modelEntry(model, label))

  mkdirSync(dir, { recursive: true, mode: 0o700 })
  writeJson(file.models, {
    ...config,
    providers: { ...providers, [target]: { name: label, ...route, models: entries } },
  })
  try {
    // Pi would read `$NAME` as a variable and a leading `!` as a command to run.
    writeJson(file.auth, { ...keys, [target]: { type: 'api_key', key: literal(key) } })
  } catch (error) {
    writeOrRemove(file.models, config)
    throw error
  }
  const [provider, model] = MODEL_SETTINGS
  if (start || !settings[model])
    writeJson(file.settings, { ...settings, [provider]: target, [model]: entries[0].id })
  return target
}

export function renameConnection(dir, id, name) {
  const { models, auth } = files(dir)
  const config = read(models)
  const entry = isKeyConnection(id) ? config.providers?.[id] : undefined
  if (!entry) throw new Error('Unknown connection')
  const label = checkedName(name, savedKey(read(auth)[id]))
  writeJson(models, {
    ...config,
    providers: {
      ...config.providers,
      [id]: {
        ...entry,
        name: label,
        models: entry.models.map((model) => modelEntry(model, label)),
      },
    },
  })
}

function forget(dir, id) {
  const { auth, models } = files(dir)
  // The key first: whatever fails after it leaves a connection that is listed and cannot answer.
  for (const [file, pick] of [
    [auth, (value) => value],
    [models, (value) => value.providers],
  ]) {
    if (!lstatSync(file, { throwIfNoEntry: false })?.isFile()) continue
    const value = read(file)
    const entries = pick(value)
    if (!entries || !Object.hasOwn(entries, id)) continue
    delete entries[id]
    writeOrRemove(file, value)
  }
}

/** Removes a connection and its key, also from the copies conversations keep in `homesRoot`. */
export function removeConnection(dir, id, homesRoot) {
  if (!isKeyConnection(id)) throw new Error('Unknown connection')
  forget(dir, id)
  const file = files(dir).settings
  const settings = read(file)
  const [provider, model] = MODEL_SETTINGS
  if (settings[provider] === id) {
    const next = listConnections(dir).find(({ ready }) => ready)
    delete settings[provider]
    delete settings[model]
    writeOrRemove(
      file,
      next ? { ...settings, [provider]: next.id, [model]: next.models[0] } : settings,
    )
  }
  if (!homesRoot) return
  let homes = []
  try {
    homes = readdirSync(homesRoot, { withFileTypes: true }).filter((home) => home.isDirectory())
  } catch (error) {
    if (error.code !== 'ENOENT') throw error
  }
  for (const home of homes) forget(piAgentRoot(join(homesRoot, home.name)), id)
}

/** The address that lists models, and the headers its format takes the key in. */
function listRequest({ api, baseUrl }, key) {
  if (api === 'anthropic-messages')
    return {
      url: `${baseUrl}/v1/models?limit=1000`,
      headers: { 'x-api-key': key, 'anthropic-version': '2023-06-01' },
    }
  if (api === 'google-generative-ai')
    return { url: `${baseUrl}/models?pageSize=1000`, headers: { 'x-goog-api-key': key } }
  return {
    url: `${baseUrl}${api === 'mistral-conversations' ? '/v1' : ''}/models`,
    headers: { authorization: `Bearer ${key}` },
  }
}

const listedModel = (row) => ({
  id: String(row?.id ?? row?.name ?? '').replace(/^models\//u, ''),
  contextWindow: row?.context_length ?? row?.max_input_tokens ?? row?.inputTokenLimit,
  maxTokens: row?.max_tokens ?? row?.outputTokenLimit ?? row?.top_provider?.max_completion_tokens,
  input:
    row?.architecture?.input_modalities ??
    (row?.capabilities?.image_input?.supported ? ['text', 'image'] : undefined),
})

/**
 * What an address answers to a key: `refused`, the models it lists, or nothing when it cannot
 * tell. No model runs, so nothing is charged.
 */
export async function connectionModels(protocol, address, key, fetchImpl = fetch) {
  const route = piRoute(protocol, address)
  const { url, headers } = listRequest(route, key)
  const response = await fetchImpl(url, {
    headers,
    redirect: 'manual',
    signal: AbortSignal.timeout(10_000),
  }).catch(() => undefined)
  if (!response) return {}
  const google = route.api === 'google-generative-ai'
  if (!response.ok) {
    void response.body?.cancel().catch(() => {})
    // Gemini answers a wrong key with 400.
    return [401, 403].includes(response.status) || (google && response.status === 400)
      ? { refused: true }
      : {}
  }
  const text = await response.text().catch(() => '')
  if (text.length > MAX_LIST) return {}
  let body
  try {
    body = JSON.parse(text)
  } catch {
    return {}
  }
  const rows = google ? body?.models : body?.data
  const models = (Array.isArray(rows) ? rows : [])
    .filter((row) => !google || row?.supportedGenerationMethods?.includes('generateContent'))
    .map(listedModel)
    .filter(({ id }) => MODEL_ID.test(id) && !id.includes(key))
    .slice(0, MAX_MODELS)
  return models.length ? { models } : {}
}

/** One connection's key, for the process of this computer that calls its service. */
export function connectionKey(dir, id) {
  return (isKeyConnection(id) && savedKey(read(files(dir).auth)[id])) || null
}
