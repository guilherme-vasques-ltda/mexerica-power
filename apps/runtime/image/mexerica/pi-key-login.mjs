// Mexerica: Pi's sign-in (pi-login.mjs) for an AI that takes a key and is not one of the providers
// Pi knows by itself, or is a second account of one of them. Each becomes a connection of its own
// (pi-connections.mjs). The questions are the ones every app already words for other sign-ins.
import { join } from 'node:path'

import { readJson } from '../pi-session.mjs'
import {
  connectionAddress,
  connectionModels,
  isKeyConnection,
  listConnections,
  removeConnection,
  saveConnection,
} from './pi-connections.mjs'

const NEW = 'mexerica-new:'
const AGAIN = 'mexerica-again:'
const ATTEMPTS = 3

const FORMATS = [
  { protocol: 'openai-chat', label: 'Other compatible AI (OpenAI)' },
  { protocol: 'anthropic-messages', label: 'Other compatible AI (Anthropic)' },
  { protocol: 'google', label: 'Other compatible AI (Gemini)' },
]

/** Where a second account of a provider Pi knows is reached, and in which format. */
const ADDRESSES = {
  anthropic: ['https://api.anthropic.com/v1', 'anthropic-messages'],
  openai: ['https://api.openai.com/v1'],
  google: ['https://generativelanguage.googleapis.com/v1beta', 'google'],
  openrouter: ['https://openrouter.ai/api/v1'],
  deepseek: ['https://api.deepseek.com'],
  xai: ['https://api.x.ai/v1'],
  mistral: ['https://api.mistral.ai/v1'],
  groq: ['https://api.groq.com/openai/v1'],
  cerebras: ['https://api.cerebras.ai/v1'],
  fireworks: ['https://api.fireworks.ai/inference/v1'],
  together: ['https://api.together.ai/v1'],
  moonshotai: ['https://api.moonshot.ai/v1'],
  minimax: ['https://api.minimax.io/v1'],
  zai: ['https://api.z.ai/api/coding/paas/v4'],
  'kimi-coding': ['https://api.kimi.com/coding/v1'],
  'vercel-ai-gateway': ['https://ai-gateway.vercel.sh/v1'],
  huggingface: ['https://router.huggingface.co/v1'],
  nvidia: ['https://integrate.api.nvidia.com/v1'],
}

const connections = (dir) => {
  try {
    return listConnections(dir)
  } catch {
    // Unreadable settings are reported when something would be written to them.
    return []
  }
}

const numbered = (label, taken) => {
  let number = 2
  while (taken.has(`${label} ${number}`)) number++
  return `${label} ${number}`
}

/** After Pi's own providers: another account of each, the connections made here, and new ones. */
export function keyConnectionOptions(dir, providers) {
  const saved = connections(dir)
  const names = new Set(saved.map(({ name }) => name))
  const signedIn = readJson(join(dir, 'auth.json'))
  return [
    ...providers
      .filter(({ value }) => Object.hasOwn(ADDRESSES, value) && Object.hasOwn(signedIn, value))
      .map(({ value, label }) => ({ value: AGAIN + value, label: numbered(label, names) })),
    ...saved.map(({ id, name }) => ({ value: id, label: name })),
    ...FORMATS.map(({ protocol, label }) => ({ value: NEW + protocol, label })),
  ].map((option) => ({ ...option, hint: 'API key' }))
}

/** Asks for a key until the address takes it, and returns it with the models it lists. */
async function provedKey(label, protocol, baseUrl, input) {
  let message = `${label} API key`
  for (let attempt = 1; ; attempt++) {
    const key = await input({ message, secret: true })
    const { refused, models } = await connectionModels(protocol, baseUrl, key)
    if (!refused) return { key, models }
    if (attempt === ATTEMPTS) throw new Error('Key refused')
    message = `${label} refused this key. Paste the API key again.`
  }
}

/** Handles a choice this module offered; false for any other. */
export async function signInKeyConnection(choice, { agentDir, providers, choose, input, run }) {
  const saved = connections(agentDir)
  const names = new Set(saved.map(({ name }) => name))
  const existing = isKeyConnection(choice) && saved.find(({ id }) => id === choice)

  if (existing) {
    const { id, name, protocol, baseUrl, models } = existing
    const proved = await provedKey(name, protocol, baseUrl, input)
    saveConnection(agentDir, { id, models: proved.models ?? models, key: proved.key })
    return true
  }
  if (choice.startsWith(AGAIN)) {
    const provider = providers.find(({ value }) => value === choice.slice(AGAIN.length))
    const [baseUrl, protocol = 'openai-chat'] = ADDRESSES[provider.value]
    const name = numbered(provider.label, names)
    const { key, models } = await provedKey(name, protocol, baseUrl, input)
    const first = provider.model
    const list = models ?? (first ? [{ id: first }] : [])
    const ordered = [
      ...list.filter(({ id }) => id === first),
      ...list.filter(({ id }) => id !== first),
    ]
    await checked(agentDir, run, { name, protocol, baseUrl, models: ordered, key })
    return true
  }
  if (!choice.startsWith(NEW)) return false
  const protocol = choice.slice(NEW.length)
  const baseUrl = connectionAddress(
    await input({ message: 'API address', placeholder: 'https://api.example.com/v1' }),
  )
  const host = new URL(baseUrl).host
  const name = names.has(host) ? numbered(host, names) : host
  const { key, models } = await provedKey(name, protocol, baseUrl, input)
  const first = models
    ? await choose(
        'Choose a model',
        models.slice(0, 100).map(({ id }) => ({ value: id, label: id })),
      )
    : await input({ message: 'Model name' })
  const list = [
    models?.find(({ id }) => id === first) ?? { id: first },
    ...(models ?? []).filter(({ id }) => id !== first),
  ]
  await checked(agentDir, run, { name, protocol, baseUrl, models: list, key, start: true })
  return true
}

/** Saves the connection and keeps it only once Pi itself finds it ready. */
async function checked(agentDir, run, connection) {
  const id = saveConnection(agentDir, connection)
  try {
    const check = JSON.parse(await run(['auth', 'check', '--provider', id, '--json'], agentDir))
    if (check.status !== 'ready') throw new Error('Not ready')
  } catch (error) {
    removeConnection(agentDir, id)
    throw error
  }
}
