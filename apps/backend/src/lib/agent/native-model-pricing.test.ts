import { expect, test } from 'bun:test'

import { priceNativeModelCall } from './native-model-pricing'

const january = Date.UTC(2027, 0, 1)
const cacheChange = Date.UTC(2027, 0, 12)
const google = {
  route: 'google-generate-content',
  pricingContext: 'google-paid-standard-text',
  modelId: 'gemini-3.8-flash',
  outcome: 'completed',
  dispatchedAt: new Date(january - 1),
  tokens: {
    inputTokens: 100_000,
    newInputTokens: 80_000,
    cachedInputTokens: 20_000,
    outputTokens: 10_000,
    reasoningTokens: 5_000,
    toolInputTokens: 2_000,
    totalTokens: 117_000,
  },
} as const
const grok = {
  route: 'xai-responses',
  pricingContext: 'xai-text-local-tools-only',
  modelId: 'grok-4.7',
  dispatchedAt: new Date(january),
  outcome: 'completed',
  tokens: { inputTokens: 199_999, cachedInputTokens: 0, outputTokens: 0 },
} as const

test('Google Flash uses the tariff at dispatch, including reasoning and separate tool prompt', () => {
  const before = priceNativeModelCall(google)
  const after = priceNativeModelCall({ ...google, dispatchedAt: new Date(january) })

  expect(before?.providerCostUsd).toBeCloseTo(0.11925, 10)
  expect(after?.providerCostUsd).toBeCloseTo(0.2385, 10)
  expect(before?.cost.source).toBe('tariff-estimate')
  expect(before?.cost).not.toEqual(after?.cost)
  expect(priceNativeModelCall({ ...google, modelId: 'gemini-3.6-flash' })).toEqual(before)
  expect(priceNativeModelCall({ ...google, modelId: 'gemini-3.7-flash' })).toBeUndefined()
  expect(priceNativeModelCall({ ...google, modelId: 'gemini-3.8-flash-tts' })).toBeUndefined()
})

test('Google applies the Gemini 4 write premium only to eligible writes from January 12', () => {
  const eligible = {
    ...google,
    modelId: 'gemini-4-carbon',
    tokens: { ...google.tokens, cacheWriteTokens: 10_000 },
  }
  const before = priceNativeModelCall({ ...eligible, dispatchedAt: new Date(cacheChange - 1) })
  const after = priceNativeModelCall({ ...eligible, dispatchedAt: new Date(cacheChange) })

  expect(before?.providerCostUsd).toBeCloseTo(0.632, 10)
  expect(after?.providerCostUsd).toBeCloseTo(0.642, 10)
  expect(
    priceNativeModelCall({
      ...eligible,
      dispatchedAt: new Date(cacheChange),
      tokens: google.tokens,
    }),
  ).toBeUndefined()
  expect(
    priceNativeModelCall({
      ...eligible,
      modelId: 'gemini-helium',
      dispatchedAt: new Date(cacheChange),
      tokens: google.tokens,
    }),
  ).toEqual(
    priceNativeModelCall({
      ...eligible,
      modelId: 'gemini-helium',
      dispatchedAt: new Date(cacheChange),
      tokens: { ...google.tokens, cacheWriteTokens: 0 },
    }),
  )
})

const proPriceAt = (inputTokens: number) =>
  priceNativeModelCall({
    ...google,
    modelId: 'gemini-3.1-pro-preview',
    tokens: {
      inputTokens,
      cachedInputTokens: 0,
      outputTokens: 1,
      toolInputTokens: 0,
      reasoningTokens: 0,
    },
  })?.providerCostUsd

test('Google Pro changes the whole POST only above the exact prompt token threshold', () => {
  expect(proPriceAt(200_000)).toBeCloseTo(0.400012, 10)
  expect(proPriceAt(200_001)).toBeCloseTo(0.800022, 10)
})

test('xAI actual ticks take precedence, preserve real zero, and never charge thinking or tools again', () => {
  const actual = priceNativeModelCall({
    ...grok,
    costInUsdTicks: 37_756_000,
    outcome: 'incomplete',
    pricingContext: undefined,
    tokens: { ...grok.tokens, reasoningTokens: 20 },
  })

  expect(actual).toEqual({
    providerCostUsd: 0.0037756,
    cost: { source: 'provider-reported', costInUsdTicks: 37_756_000 },
  })
  expect(priceNativeModelCall({ ...grok, costInUsdTicks: 0, tokens: {} })?.providerCostUsd).toBe(0)
  expect(priceNativeModelCall({ ...grok, costInUsdTicks: -5 })).toBeUndefined()
})

test('xAI estimates the full request at 200,000 and requires text-only evidence if exact ticks are absent', () => {
  expect(priceNativeModelCall(grok)?.providerCostUsd).toBeCloseTo(0.399998, 10)
  expect(
    priceNativeModelCall({ ...grok, tokens: { ...grok.tokens, inputTokens: 200_000 } })
      ?.providerCostUsd,
  ).toBeCloseTo(0.8, 10)
  expect(
    priceNativeModelCall({
      ...grok,
      tokens: { ...grok.tokens, outputTokens: 100, reasoningTokens: 80 },
    })?.providerCostUsd,
  ).toBeCloseTo(0.400598, 10)
  expect(priceNativeModelCall({ ...grok, pricingContext: undefined })).toBeUndefined()
  expect(
    priceNativeModelCall({ ...grok, tokens: { inputTokens: 200_000, outputTokens: 0 } }),
  ).toBeUndefined()
})

test('unknown context, missing counters, impossible partitions and pre-snapshot usage are not priced', () => {
  expect(priceNativeModelCall({ ...google, pricingContext: undefined })).toBeUndefined()
  expect(
    priceNativeModelCall({ ...google, tokens: { ...google.tokens, toolInputTokens: undefined } }),
  ).toBeUndefined()
  expect(
    priceNativeModelCall({ ...google, tokens: { ...google.tokens, newInputTokens: 1 } }),
  ).toBeUndefined()
  expect(
    priceNativeModelCall({ ...google, tokens: { ...google.tokens, totalTokens: 1 } }),
  ).toBeUndefined()
  expect(
    priceNativeModelCall({ ...google, dispatchedAt: new Date('2026-12-19T23:59:59.999Z') }),
  ).toBeUndefined()
  expect(priceNativeModelCall({ ...google, outcome: 'failed' })).toBeUndefined()
})
