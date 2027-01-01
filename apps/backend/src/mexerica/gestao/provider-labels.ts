export function modelInfo(api: string, model: string | null) {
  const prefix = model?.includes('/') ? model.split('/')[0]!.toLowerCase() : api
  const named = new Map([
    ['anthropic', 'Anthropic'],
    ['openai', 'OpenAI'],
    ['google', 'Google'],
    ['meta-llama', 'Meta'],
    ['deepseek', 'DeepSeek'],
    ['mistralai', 'Mistral'],
    ['qwen', 'Qwen'],
  ])
  const family = model?.split('/').at(-1)?.toLowerCase() ?? ''
  const vendor =
    named.get(prefix) ??
    (family.startsWith('claude-')
      ? 'Anthropic'
      : family.startsWith('gpt-')
        ? 'OpenAI'
        : family.startsWith('gemini-')
          ? 'Google'
          : null)
  // Only named local integrations are explicit. A private key or a custom address proves neither.
  const hosting = ['ollama-local', 'lmstudio-local'].includes(api)
    ? 'self'
    : ['openrouter', 'deepgram', 'elevenlabs'].includes(api)
      ? 'cloud'
      : null

  return { vendor, hosting }
}

// Only public identifiers. A user-supplied label, a URL or a key must not leave the server.
const services = new Set([
  'ollama-local',
  'lmstudio-local',
  'openai',
  'anthropic',
  'meta-llama',
  'google',
  'deepseek',
  'mistralai',
  'qwen',
  'x-ai',
  'amazon',
  'cohere',
  'azure',
  'mistral',
  'openrouter',
  'cloudflare-ai-gateway',
  'deepgram',
  'elevenlabs',
  'vercel-ai-gateway',
  'groq',
  'recall',
  'gemini',
  'cerebras',
  'xai',
  'ollama',
  'lmstudio',
  'together',
  'fireworks',
])
const families = [
  /^gpt-[3456](?:\.\d+)?[a-z]?$/u,
  /^(?:gpt-(?:oss|image|realtime|audio)|o[134])$/u,
  /^claude-(?:opus|sonnet|haiku)(?:-\d+){1,3}$/u,
  /^claude-\d+(?:-\d+)?-(?:opus|sonnet|haiku)$/u,
  /^gemini-\d+(?:\.\d+)?(?:-pro|-flash|-flash-lite|-ultra)?$/u,
  /^llama-?[234](?:\.\d+)?$/u,
  /^deepseek-(?:chat|reasoner|r1|v[34])$/u,
  /^(?:whisper-1|nova-[23])$/u,
]
const knownModel = (value: string): boolean => {
  let name = value

  for (let i = 0; i < 5; i++) {
    if (families.some((pattern) => pattern.test(name))) return true
    const shorter = name
      .replace(/-20\d{2}-?\d{2}-?\d{2}$/u, '')
      .replace(
        /-(?:mini|nano|pro|preview|turbo|instruct|audio|chat|lite|fast|codex|latest|\d{1,3}b)$/u,
        '',
      )

    if (shorter === name) break
    name = shorter
  }

  return false
}

export function publicModel(value: unknown) {
  if (typeof value !== 'string' || value.length > 96) return null
  const parts = value.toLowerCase().split('/')

  if (parts.length > 2 || (parts.length === 2 && !services.has(parts[0]!))) return null
  const family = parts.at(-1)!

  if (parts.length === 1 && services.has(family)) return family

  return knownModel(family) ? value : null
}
