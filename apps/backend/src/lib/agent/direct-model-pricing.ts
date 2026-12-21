// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.

import type { AgentTokenUsageTokens } from './token-usage-db'

type Rates = readonly [fresh: number, read: number, output: number]
type DirectCall = {
  modelId: string
  tokens: AgentTokenUsageTokens
  pricingContext?: unknown
  cacheWrite5mTokens?: unknown
  cacheWrite1hTokens?: unknown
}

// Standard API token prices per million, excluding separately billed services.
// https://platform.claude.com/docs/en/about-claude/pricing
const claudeRates = new Map<string, Rates>([
  ['claude-fable-5-2', [8, 0.2, 40]],
  ['claude-opus-5-5', [4, 0.2, 20]],
  ['claude-sonnet-5-5', [2, 0.1, 10]],
  ['claude-mythos-5-2', [8, 0.2, 40]],
  ['claude-fable-5-1', [10, 0.25, 50]],
  ['claude-mythos-5-1', [10, 0.25, 50]],
  ['claude-fable-5', [10, 1, 50]],
  ['claude-mythos-5', [10, 1, 50]],
  ['claude-opus-5', [5, 0.5, 25]],
  ['claude-opus-4-8', [5, 0.5, 25]],
  ['claude-opus-4-7', [5, 0.5, 25]],
  ['claude-opus-4-6', [5, 0.5, 25]],
  ['claude-opus-4-5-20251101', [5, 0.5, 25]],
  ['claude-sonnet-5', [2, 0.2, 10]],
  ['claude-sonnet-4-6', [3, 0.3, 15]],
  ['claude-haiku-4-5-20251001', [1, 0.1, 5]],
])

function count(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isSafeInteger(value) && value >= 0 ? value : undefined
}

function textTokens({
  inputTokens,
  cachedInputTokens,
  outputTokens,
  totalTokens,
  reasoningTokens,
  toolInputTokens,
}: AgentTokenUsageTokens) {
  const input = count(inputTokens)
  const read = count(cachedInputTokens)
  const output = count(outputTokens)

  if (input === undefined || read === undefined || output === undefined || read > input) return
  // Reasoning is already included in output; hosted tools have a separate tariff.
  if (
    !Number.isSafeInteger(input + output) ||
    (totalTokens !== undefined && totalTokens !== input + output) ||
    (reasoningTokens !== undefined &&
      (count(reasoningTokens) === undefined || reasoningTokens > output)) ||
    (toolInputTokens !== undefined && toolInputTokens !== 0)
  )
    return

  return { input, read, output }
}

export function directAnthropicPrice(call: DirectCall) {
  if (call.pricingContext !== 'anthropic-standard-local-tools') return
  const observed = textTokens(call.tokens)
  const write = count(call.tokens.cacheWriteTokens)

  if (!observed || write === undefined || observed.read + write > observed.input) return
  const fresh = observed.input - observed.read - write
  const write5m = count(call.cacheWrite5mTokens)
  const write1h = count(call.cacheWrite1hTokens)

  if (
    call.tokens.newInputTokens !== fresh ||
    write5m === undefined ||
    write1h === undefined ||
    write5m + write1h !== write
  )
    return
  const haiku: Rates = observed.input > 100_000 ? [0.5, 0.05, 2.5] : [0.1, 0.01, 0.5]
  const rates = call.modelId === 'claude-haiku-5-5' ? haiku : claudeRates.get(call.modelId)

  if (!rates) return
  const [inputRate, readRate, outputRate] = rates

  return (
    (fresh + write5m * 1.25 + write1h * 2) * inputRate +
    observed.read * readRate +
    observed.output * outputRate
  )
}

// https://dev.meta.ai/docs/pricing-rate-limits
export function directMetaPrice(call: DirectCall) {
  if (call.pricingContext !== 'meta-standard-local-tools') return
  const observed = textTokens(call.tokens)

  if (
    !observed ||
    (call.tokens.cacheWriteTokens !== undefined && call.tokens.cacheWriteTokens !== 0)
  )
    return
  const fresh = observed.input - observed.read

  if (call.tokens.newInputTokens !== undefined && call.tokens.newInputTokens !== fresh) return
  if (call.modelId !== 'muse-ember-1.0' && call.modelId !== 'muse-ember-1.1') return
  const ember: Rates = observed.input > 200_000 ? [0.3, 0.012, 1.5] : [0.1, 0.004, 0.5]
  const [inputRate, readRate, outputRate]: Rates =
    call.modelId === 'muse-ember-1.0' ? ember : [0.07, 0.002, 0.35]

  return fresh * inputRate + observed.read * readRate + observed.output * outputRate
}
