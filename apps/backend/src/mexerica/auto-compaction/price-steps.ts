import { normalizeModel } from '../model-catalog/catalog'

/**
 * Where a maker starts charging more for each token of a long conversation, from its own
 * price page. Only checked steps go in; recheck `source` before changing one.
 */
export const PRICE_STEPS: readonly {
  maker: string
  models: readonly string[]
  above: number
  /** The smallest window the step applies to, when it is not just past `above`. */
  minWindow?: number
  /** Every name starting with this has the step. */
  family?: string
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
  // Claude Code's alias is Haiku 5.5 (1M window) on Anthropic's API, and Haiku 4.5
  // (200K, one price) elsewhere: only the window tells them apart.
  {
    maker: 'anthropic',
    models: ['haiku'],
    above: 100_000,
    minWindow: 200_001,
    source: 'https://code.claude.com/docs/en/model-config',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'google',
    // The last two names now point to 3.1 Pro (https://ai.google.dev/gemini-api/docs/changelog).
    models: [
      'gemini-3-1-pro-preview',
      'gemini-3-1-pro-preview-customtools',
      'gemini-3-pro-preview',
      'gemini-pro-latest',
    ],
    above: 200_000,
    source: 'https://ai.google.dev/gemini-api/docs/pricing',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'x-ai',
    models: [
      ...['grok-4-7', 'grok-4-6', 'grok-4-5', 'grok-4-3'].flatMap((name) => [
        name,
        `${name}-latest`,
      ]),
      'grok-build-latest',
      // Retired names xAI serves and bills as Grok 4.3:
      // https://docs.x.ai/developers/migration/may-15-retirement
      'grok-4-1-fast-reasoning',
      'grok-4-1-fast-non-reasoning',
      'grok-4-fast-reasoning',
      'grok-4-fast-non-reasoning',
      'grok-4-0709',
      'grok-3',
    ],
    // Grok 4.20's three models and every alias of theirs.
    family: 'grok-4-20',
    above: 200_000,
    minWindow: 200_000,
    source: 'https://docs.x.ai/developers/models',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'qwen',
    // Alibaba prices each snapshot on its own (older qwen-plus ones have one price): exact names.
    models: [
      'qwen3-7-plus',
      'qwen3-7-plus-2026-05-26',
      'qwen3-7-flash',
      'qwen3-7-flash-2026-07-15',
      'qwen3-6-plus',
      'qwen3-6-plus-2026-04-02',
      'qwen3-6-flash',
      'qwen3-6-flash-2026-04-16',
      'qwen3-5-plus',
      'qwen3-5-plus-2026-04-20',
      'qwen3-5-plus-2026-02-15',
      'qwen-plus',
      'qwen-plus-latest',
      'qwen-plus-2025-12-01',
    ],
    above: 256_000,
    source: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing',
    checkedOn: '2027-01-02',
  },
  {
    maker: 'qwen',
    models: ['qwen3-coder-flash', 'qwen3-coder-flash-2025-07-28'],
    above: 128_000,
    source: 'https://www.alibabacloud.com/help/en/model-studio/model-pricing',
    checkedOn: '2027-01-02',
  },
]

const ROUTE_NAMES: Record<string, string> = { xai: 'x-ai', alibaba: 'qwen' }

export type PriceStep = { above: number; compactAt: number; minWindow: number }

/** 90% of the step, rounded down to the team setting's 20K stops. */
const compactAtBefore = (above: number) => Math.floor((above * 0.9) / 20_000) * 20_000

export function priceStepOf(model: string): PriceStep | undefined {
  const parts = model.trim().toLowerCase().split('/')
  const last = parts.pop() ?? ''
  const name = normalizeModel(last)
  const untagged = last.replace(/\[[^[\]]*\]$/u, '').replace(/:.*/u, '')
  const date = /-(?:\d{8}|\d{4}-\d{2}-\d{2})$/u.exec(untagged)?.[0] ?? ''
  const step = PRICE_STEPS.find(
    ({ maker, models, family }) =>
      models.includes(maker === 'qwen' ? name + date : name) ||
      (family !== undefined && name.startsWith(family)),
  )

  if (!step) return
  // Only the maker's own route, or OpenRouter passing it on: other resellers set their own price.
  const route = parts[0] === 'openrouter' ? parts.slice(1) : parts
  const maker = route[0] && (ROUTE_NAMES[route[0]] ?? route[0])

  if (route.length > 1 || (maker && maker !== step.maker)) return

  return {
    above: step.above,
    compactAt: compactAtBefore(step.above),
    minWindow: step.minWindow ?? step.above + 1,
  }
}
