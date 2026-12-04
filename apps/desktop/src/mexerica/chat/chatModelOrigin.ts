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
const MEXERICA_PROVIDERS = new Set(['ia do mexerica', 'mexerica-ai'])

export function chatModelOrigin(provider: string, value: string, customHost?: string) {
  if (MEXERICA_PROVIDERS.has(provider.toLowerCase())) return
  const aggregator = !customHost && aggregators.get(provider.toLowerCase())

  if (!aggregator) return
  const path = value.split('/')

  if (path[0] === aggregator) path.shift()

  return path.length === 2 && path[1] ? (origins.get(path[0]) ?? null) : null
}
