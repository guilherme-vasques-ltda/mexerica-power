import { directAnthropicPrice, directMetaPrice } from './direct-model-pricing'

import type { AgentTokenUsageTokens, NativeModelCallRoute } from './token-usage-db'

export type ModelCallCost = { usd?: number } & (
  | { source: 'provider-reported'; costInUsdTicks: number }
  | { source: 'tariff-estimate'; revision: string }
)

type Call = {
  route: NativeModelCallRoute
  modelId: string
  dispatchedAt: Date
  outcome: string
  tokens: AgentTokenUsageTokens
  pricingContext?: unknown
  costInUsdTicks?: unknown
  cacheWrite5mTokens?: unknown
  cacheWrite1hTokens?: unknown
}

type Rate = readonly [input: number, read: number, output: number]
type Cost = ModelCallCost & { usd: number }

const firstDay = Date.UTC(2026, 11, 20)
const flashChange = Date.UTC(2027, 0, 1)
const writeChange = Date.UTC(2027, 0, 12)

const googleRates = new Map<string, Rate>([
  ['gemini-4-carbon', [4, 0.2, 20]],
  ['gemini-4-neon', [3, 0.15, 15]],
  ['gemini-4-hydrogen', [1.5, 0.075, 7.5]],
  ['gemini-helium', [1.5, 0.075, 7.5]],
  ['gemini-3.5-flash-lite', [0.3, 0.03, 2.5]],
  ['gemini-3.1-flash-lite', [0.25, 0.025, 1.5]],
  ['gemini-3-flash-preview', [0.5, 0.05, 3]],
])
const xaiRates = new Map<string, Rate>([
  ['grok-4.7', [2, 0.5, 6]],
  ['grok-4.6', [2, 0.5, 6]],
  ['grok-4.5', [2, 0.3, 6]],
  ['grok-4.3', [1.25, 0.2, 2.5]],
  ['grok-4.20-0309-reasoning', [1.25, 0.2, 2.5]],
  ['grok-4.20-0309-non-reasoning', [1.25, 0.2, 2.5]],
  ['grok-4.20-multi-agent-0309', [1.25, 0.2, 2.5]],
])

const estimated = (price: number, revision: string): Cost => ({
  usd: price / 1_000_000,
  source: 'tariff-estimate',
  revision,
})

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function googleRate(model: string, input: number, instant: number) {
  if (model === 'gemini-3.8-flash' || model === 'gemini-3.6-flash')
    return instant < flashChange
      ? { rates: [0.75, 0.075, 3.75] as const, revision: 'google-standard-2026-12-20' }
      : { rates: [1.5, 0.15, 7.5] as const, revision: 'google-standard-2027-01-01' }
  const revision = 'google-standard-2026-12-20'

  if (model === 'gemini-3.1-pro-preview') {
    const rates: Rate = input > 200_000 ? [4, 0.4, 18] : [2, 0.2, 12]

    return { rates, revision }
  }
  const rates = googleRates.get(model)

  if (rates) return { rates, revision }
}

function googleTokens(tokens: AgentTokenUsageTokens) {
  const input = count(tokens.inputTokens)
  const read = count(tokens.cachedInputTokens)
  const output = count(tokens.outputTokens)
  const thought = count(tokens.reasoningTokens)
  const tool = count(tokens.toolInputTokens)

  if (
    input === undefined ||
    read === undefined ||
    output === undefined ||
    thought === undefined ||
    tool === undefined ||
    read > input
  )
    return
  const write = tokens.cacheWriteTokens
  const fresh = input - read
  const total = input + output + thought + tool

  if (
    (tokens.newInputTokens !== undefined && tokens.newInputTokens !== fresh) ||
    (write !== undefined && (count(write) === undefined || write > fresh)) ||
    !Number.isSafeInteger(total) ||
    (tokens.totalTokens !== undefined && tokens.totalTokens !== total)
  )
    return

  return { input, read, output: output + thought, tool, fresh, write }
}

function googleCost(call: Call, instant: number) {
  if (call.pricingContext !== 'google-paid-standard-text') return
  const tokens = googleTokens(call.tokens)

  if (!tokens) return
  const rule = googleRate(call.modelId, tokens.input, instant)

  if (!rule) return
  const [input, read, output] = rule.rates
  const writePremium = call.modelId.startsWith('gemini-4-') && instant >= writeChange

  if (writePremium && tokens.write === undefined) return

  return estimated(
    (tokens.fresh + tokens.tool) * input +
      tokens.read * read +
      tokens.output * output +
      (writePremium ? (tokens.write ?? 0) * input * 0.25 : 0),
    writePremium ? 'google-standard-2027-01-12' : rule.revision,
  )
}

function xaiCost(call: Call) {
  if (call.pricingContext !== 'xai-text-local-tools-only') return
  const rates = xaiRates.get(call.modelId)
  const { tokens } = call
  const input = count(tokens.inputTokens)
  const read = count(tokens.cachedInputTokens)
  const output = count(tokens.outputTokens)

  if (!rates || input === undefined || read === undefined || output === undefined || read > input)
    return
  if (
    (tokens.cacheWriteTokens !== undefined && tokens.cacheWriteTokens !== 0) ||
    (tokens.reasoningTokens !== undefined && tokens.reasoningTokens > output) ||
    !Number.isSafeInteger(input + output) ||
    (tokens.totalTokens !== undefined && tokens.totalTokens !== input + output)
  )
    return
  const [freshRate, readRate, outputRate] = rates
  const fullRate = input >= 200_000 ? 2 : 1

  return estimated(
    ((input - read) * freshRate + read * readRate + output * outputRate) * fullRate,
    'xai-standard-2026-12-20',
  )
}

export function priceNativeModelCall(call: Call): Cost | undefined {
  if (call.route === 'xai-responses' && call.costInUsdTicks != null) {
    const ticks = count(call.costInUsdTicks)

    if (ticks === undefined) return

    return {
      usd: ticks / 10_000_000_000,
      source: 'provider-reported',
      costInUsdTicks: ticks,
    }
  }
  const instant = call.dispatchedAt.getTime()

  if (
    !Number.isFinite(instant) ||
    instant < firstDay ||
    (call.outcome !== 'completed' && call.outcome !== 'incomplete')
  )
    return

  if (call.route === 'google-generate-content') return googleCost(call, instant)
  if (call.route === 'xai-responses') return xaiCost(call)
  const price =
    call.route === 'anthropic-messages' ? directAnthropicPrice(call) : directMetaPrice(call)

  if (price === undefined) return

  return estimated(
    price,
    `${call.route === 'anthropic-messages' ? 'anthropic' : 'meta'}-standard-2026-12-20`,
  )
}
