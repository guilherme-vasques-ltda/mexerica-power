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

  expect(before?.usd).toBeCloseTo(0.11925, 10)
  expect(after?.usd).toBeCloseTo(0.2385, 10)
  expect(before).toMatchObject({
    source: 'tariff-estimate',
    revision: 'google-standard-2026-12-20',
  })
  expect(after).toMatchObject({ source: 'tariff-estimate', revision: 'google-standard-2027-01-01' })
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

  expect(before?.usd).toBeCloseTo(0.632, 10)
  expect(after?.usd).toBeCloseTo(0.642, 10)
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
  })?.usd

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
    usd: 0.0037756,
    source: 'provider-reported',
    costInUsdTicks: 37_756_000,
  })
  expect(priceNativeModelCall({ ...grok, costInUsdTicks: 0, tokens: {} })?.usd).toBe(0)
  expect(priceNativeModelCall({ ...grok, costInUsdTicks: -5 })).toBeUndefined()
})

test('xAI estimates the full request at 200,000 and requires text-only evidence if exact ticks are absent', () => {
  expect(priceNativeModelCall(grok)?.usd).toBeCloseTo(0.399998, 10)
  expect(
    priceNativeModelCall({ ...grok, tokens: { ...grok.tokens, inputTokens: 200_000 } })?.usd,
  ).toBeCloseTo(0.8, 10)
  expect(
    priceNativeModelCall({
      ...grok,
      tokens: { ...grok.tokens, outputTokens: 100, reasoningTokens: 80 },
    })?.usd,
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

const haiku = {
  route: 'anthropic-messages',
  modelId: 'claude-haiku-5-5',
  dispatchedAt: new Date(january),
  outcome: 'completed',
  pricingContext: 'anthropic-standard-local-tools',
  cacheWrite5mTokens: 5_000,
  cacheWrite1hTokens: 5_000,
  tokens: {
    inputTokens: 100_000,
    newInputTokens: 50_000,
    cachedInputTokens: 40_000,
    cacheWriteTokens: 10_000,
    outputTokens: 1_000,
    reasoningTokens: 500,
    totalTokens: 101_000,
  },
} as const

test('Haiku 5.5 prices the whole call above 100,000, including both cache write lifetimes', () => {
  const above = {
    ...haiku.tokens,
    inputTokens: 100_001,
    cachedInputTokens: 40_001,
    totalTokens: 101_001,
  }

  expect(priceNativeModelCall(haiku)?.usd).toBeCloseTo(0.007525, 11)
  expect(priceNativeModelCall({ ...haiku, tokens: above })?.usd).toBeCloseTo(0.03762505, 11)
  expect(
    priceNativeModelCall({ ...haiku, modelId: 'claude-haiku-4-5-20251001', tokens: above })?.usd,
  ).toBeCloseTo(0.0752501, 11)
  expect(priceNativeModelCall(haiku)).toMatchObject({
    source: 'tariff-estimate',
    revision: 'anthropic-standard-2026-12-20',
  })
})

test('direct Anthropic never prices missing, incomplete or contradictory billable categories as zero', () => {
  for (const patch of [
    { cacheWrite1hTokens: undefined },
    { cacheWrite5mTokens: 4_999 },
    { pricingContext: undefined },
    { outcome: 'cancelled' },
    { modelId: 'claude-haiku-5-5-unknown' },
    { tokens: { ...haiku.tokens, outputTokens: undefined } },
    { tokens: { ...haiku.tokens, reasoningTokens: 1_001 } },
    { tokens: { ...haiku.tokens, toolInputTokens: 1 } },
    { tokens: { ...haiku.tokens, newInputTokens: 50_001 } },
  ])
    expect(priceNativeModelCall({ ...haiku, ...patch })).toBeUndefined()
  expect(priceNativeModelCall({ ...haiku, outcome: 'incomplete' })).toEqual(
    priceNativeModelCall(haiku),
  )
})

test('Ember 1.0 changes tiers above 200,000 including cache; Ember 1.1 does not', () => {
  const ember = {
    route: 'meta-responses',
    modelId: 'muse-ember-1.0',
    dispatchedAt: new Date(january),
    outcome: 'completed',
    pricingContext: 'meta-standard-local-tools',
    tokens: {
      inputTokens: 200_000,
      cachedInputTokens: 40_000,
      outputTokens: 1_000,
      reasoningTokens: 800,
    },
  } as const
  const above = { ...ember.tokens, inputTokens: 200_001, cachedInputTokens: 40_001 }

  expect(priceNativeModelCall(ember)?.usd).toBeCloseTo(0.01666, 11)
  expect(priceNativeModelCall({ ...ember, tokens: above })?.usd).toBeCloseTo(0.049980012, 11)
  expect(
    priceNativeModelCall({ ...ember, tokens: above, modelId: 'muse-ember-1.1' })?.usd,
  ).toBeCloseTo(0.011630002, 11)
  expect(priceNativeModelCall({ ...ember, route: 'anthropic-messages' })).toBeUndefined()
  expect(priceNativeModelCall({ ...ember, pricingContext: undefined })).toBeUndefined()
})
