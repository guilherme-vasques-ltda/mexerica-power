// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
const aggregators = new Map([
  ['openrouter', 'openrouter'],
  ['vercel ai gateway', 'vercel-ai-gateway'],
  ['vercel-ai-gateway', 'vercel-ai-gateway'],
  ['together ai', 'together'],
  ['together', 'together'],
  ['hugging face', 'huggingface'],
  ['huggingface', 'huggingface'],
  ['groq', 'groq'],
  ['opencode zen', 'opencode'],
  ['opencode', 'opencode'],
  ['fireworks', 'fireworks'],
])

const origins = new Map([
  ['anthropic', 'Anthropic'],
  ['openai', 'OpenAI'],
  ['moonshotai', 'Kimi'],
  ['google', 'Google'],
  ['deepseek', 'DeepSeek'],
  ['x-ai', 'xAI'],
  ['xai', 'xAI'],
  ['mistralai', 'Mistral'],
  ['mistral', 'Mistral'],
  ['qwen', 'Qwen'],
  ['z-ai', 'Z.ai'],
  ['zai', 'Z.ai'],
  ['minimax', 'MiniMax'],
  ['meta-llama', 'Meta'],
  ['nvidia', 'NVIDIA'],
])

/** Ours: one group, never split by the model behind a route, which the person must not see. */
const MEXERICA_AI_PROVIDER_ID = 'mexerica-ai'
const MEXERICA_AI_PROVIDER_NAME = 'IA do Mexerica'
const MEXERICA_PROVIDERS = new Set(['ia do mexerica', MEXERICA_AI_PROVIDER_ID])

/** A connection made with a key lists `<its id>/<model>` as "<model> · <its name>" (pi-connections.mjs). */
const KEY_CONNECTION = /^(key-[^/]+)\//u

/** The connection made with a key that a model choice runs on. */
export const keyConnectionId = (value: string) => KEY_CONNECTION.exec(value)?.[1]

/** The model's own id, without the connection made with a key it is listed under. */
export const withoutKeyConnection = (value: string) => value.replace(KEY_CONNECTION, '')

/** A second connection to the same provider is called "Groq 2". */
export const withoutNumber = (provider: string) => provider.replace(/ \d+$/u, '')

const aggregatorOf = (provider: string) => aggregators.get(withoutNumber(provider.toLowerCase()))

/**
 * The provider a model choice is listed under. Beside a custom provider the probe names every
 * model by its id, so ours keeps its public name by its id instead of taking the custom one.
 */
export function chatModelProvider(name: string, value: string, customHost?: string) {
  if (customHost && value.startsWith(`${MEXERICA_AI_PROVIDER_ID}/`))
    return MEXERICA_AI_PROVIDER_NAME

  if (keyConnectionId(value)) return name.split(' · ').slice(1).join(' · ')

  const slash = name.indexOf('/')

  return customHost ?? (slash > 0 ? name.slice(0, slash) : '')
}

export function chatModelOrigin(provider: string, value: string, customHost?: string) {
  if (MEXERICA_PROVIDERS.has(provider.toLowerCase())) return
  const aggregator = !customHost && aggregatorOf(provider)

  if (!aggregator) return
  const path = withoutKeyConnection(value).split('/')

  if (path[0] === aggregator) path.shift()

  return path.length === 2 && path[1] ? (origins.get(path[0]) ?? null) : null
}

/** The provider the Vercel AI Gateway card lists its models under. */
export function isVercelAiGateway(provider: string) {
  return aggregatorOf(provider) === 'vercel-ai-gateway'
}
