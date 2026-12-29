import { t } from '../../i18n'

/**
 * The service each well-known key opens, by the key's exact name. The list is ours alone: a Bot
 * only names the key it asks for, so it can never say that key belongs to someone else. A service
 * that takes more than one kind of key is left out, since its name would not tell which.
 */
const KEYS: Record<string, readonly string[]> = {
  Airtable: ['AIRTABLE_API_KEY'],
  Anthropic: ['ANTHROPIC_API_KEY'],
  Cerebras: ['CEREBRAS_API_KEY'],
  Cloudflare: ['CLOUDFLARE_API_TOKEN'],
  Deepgram: ['DEEPGRAM_API_KEY'],
  DeepSeek: ['DEEPSEEK_API_KEY'],
  ElevenLabs: ['ELEVENLABS_API_KEY'],
  Exa: ['EXA_API_KEY'],
  'fal.ai': ['FAL_KEY', 'FAL_API_KEY'],
  Firecrawl: ['FIRECRAWL_API_KEY'],
  GitHub: ['GITHUB_TOKEN', 'GH_TOKEN'],
  GitLab: ['GITLAB_TOKEN'],
  'Google Gemini': ['GEMINI_API_KEY'],
  Groq: ['GROQ_API_KEY'],
  'Hugging Face': ['HF_TOKEN', 'HUGGINGFACE_TOKEN'],
  Linear: ['LINEAR_API_KEY'],
  Mistral: ['MISTRAL_API_KEY'],
  'Moonshot AI': ['MOONSHOT_API_KEY'],
  Notion: ['NOTION_API_KEY', 'NOTION_TOKEN'],
  NVIDIA: ['NVIDIA_API_KEY'],
  OpenAI: ['OPENAI_API_KEY'],
  OpenRouter: ['OPENROUTER_API_KEY'],
  Perplexity: ['PERPLEXITY_API_KEY'],
  Replicate: ['REPLICATE_API_TOKEN'],
  Resend: ['RESEND_API_KEY'],
  Tavily: ['TAVILY_API_KEY'],
  'Together AI': ['TOGETHER_API_KEY'],
  Vercel: ['VERCEL_TOKEN'],
  xAI: ['XAI_API_KEY'],
}
const SERVICES = new Map(
  Object.entries(KEYS).flatMap(([service, keys]) => keys.map((key) => [key, service] as const)),
)
/** Portuguese says "do GitHub" but "da OpenAI". */
const MASCULINE = new Set([
  'Airtable',
  'Firecrawl',
  'GitHub',
  'GitLab',
  'Google Gemini',
  'Linear',
  'Notion',
  'OpenRouter',
  'Replicate',
  'Resend',
  'Tavily',
])

/** The service a key opens, when it is one of ours. */
export const keyService = (key: string) => SERVICES.get(key.toUpperCase())

/** Who needs which key, in one sentence. */
export function secretTitle(key: string, name?: string): string {
  const service = keyService(key)

  if (!service)
    return name
      ? t('{name} needs a key or password: {key}', { name, key })
      : t('A key or password is needed: {key}', { key })
  if (MASCULINE.has(service))
    return name
      ? t('{name} needs your {service} key|masculine', { name, service })
      : t('Your {service} key is needed|masculine', { service })

  return name
    ? t('{name} needs your {service} key', { name, service })
    : t('Your {service} key is needed', { service })
}
