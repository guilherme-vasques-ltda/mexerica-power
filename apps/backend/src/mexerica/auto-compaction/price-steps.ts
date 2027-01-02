import { normalizeModel } from '../model-catalog/catalog'

/**
 * Where a maker starts charging more for each token of a long conversation, from its own
 * price page. Only checked steps go in; recheck `source` before changing one.
 */
export const PRICE_STEPS: readonly {
  maker: string
  models: readonly string[]
  above: number
  source: string
  checkedOn: string
}[] = [
  {
    maker: 'openai',
    models: [
      'gpt-6-3-astra',
      'gpt-6-2-astra',
      'gpt-6-2-sol',
      'gpt-6-1-terra',
      'gpt-6-astra',
      'gpt-6-sol',
      'gpt-6-luna',
      'gpt-5-6',
      'gpt-5-6-sol',
      'gpt-5-6-terra',
      'gpt-5-6-luna',
      'gpt-5-5',
      'gpt-5-4',
      'gpt-5-4-pro',
    ],
    above: 272_000,
    source: 'https://developers.openai.com/api/docs/models',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'anthropic',
    models: ['claude-haiku-5-5'],
    above: 100_000,
    source: 'https://platform.claude.com/docs/en/about-claude/pricing',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'google',
    models: ['gemini-3-1-pro-preview', 'gemini-3-1-pro-preview-customtools'],
    above: 200_000,
    source: 'https://ai.google.dev/gemini-api/docs/pricing',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'x-ai',
    models: ['grok-4-7', 'grok-4-6', 'grok-4-5', 'grok-4-3'],
    above: 200_000,
    source: 'https://docs.x.ai/developers/pricing',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'qwen',
    models: [
      'qwen3-7-plus',
      'qwen3-7-flash',
      'qwen3-6-plus',
      'qwen3-6-flash',
      'qwen3-5-plus',
      'qwen-plus',
    ],
    above: 256_000,
    source: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'qwen',
    models: ['qwen3-coder-flash'],
    above: 128_000,
    source: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing',
    checkedOn: '2027-01-02',
  },
]

const ROUTE_NAMES: Record<string, string> = { xai: 'x-ai', alibaba: 'qwen' }

export type PriceStep = { above: number; compactAt: number }

/** 90% of the step, rounded down to the team setting's 20K stops. */
const compactAtBefore = (above: number) => Math.floor((above * 0.9) / 20_000) * 20_000

export function priceStepOf(model: string): PriceStep | undefined {
  const parts = model.trim().toLowerCase().split('/')
  const name = normalizeModel(parts.pop() ?? '')
  const step = PRICE_STEPS.find(({ models }) => models.includes(name))

  if (!step) return
  // Only the maker's own route, or OpenRouter passing it on: other resellers set their own price.
  const route = parts[0] === 'openrouter' ? parts.slice(1) : parts
  const maker = route[0] && (ROUTE_NAMES[route[0]] ?? route[0])

  if (route.length > 1 || (maker && maker !== step.maker)) return

  return { above: step.above, compactAt: compactAtBefore(step.above) }
}
