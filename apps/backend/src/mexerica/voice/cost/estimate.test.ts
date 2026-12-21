import { describe, expect, test } from 'bun:test'

import { CAP_WARNING_SHARE, capState, costSummary } from './estimate'
import { PRICES_CHECKED_AT, VOICE_PRICES, priceFor, pricePerUnit } from './prices'

describe('the price table', () => {
  test('every row names its public source and the day it was read', () => {
    for (const row of VOICE_PRICES) {
      expect(row.source).toStartWith('https://')
      expect(row.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}$/)
      expect(row.checkedAt <= PRICES_CHECKED_AT).toBe(true)
      expect(row.usd).toBeGreaterThan(0)
    }
  })

  test('a use the providers price by another unit has no row', () => {
    expect(priceFor('readAloud', 'google', 'gemini-3.8-flash-tts')).toBeNull()
    expect(priceFor('readAloud', 'openai', 'gpt-4o-mini-tts')).toBeNull()
    expect(priceFor('audioTools', 'elevenlabs', null)).toBeNull()
    expect(priceFor('live', 'openai', 'gpt-live-9')).toBeNull()
    expect(priceFor('dictation', 'elevenlabs', 'scribe_v3')?.usd).toBeCloseTo(0.2)
  })
})

describe('the estimate', () => {
  test('is the measured use times the table price', () => {
    const summary = costSummary('2026-12', [
      { block: 'dictation', provider: 'openai', model: 'gpt-transcribe', amount: 600, uses: 4 },
      { block: 'readAloud', provider: 'elevenlabs', model: 'eleven_v4', amount: 5000, uses: 3 },
      { block: 'live', provider: 'openai', model: 'gpt-live-1.2', amount: 120, uses: 1 },
    ])

    expect(summary.blocks.dictation).toEqual({
      seconds: 600,
      chars: 0,
      uses: 4,
      estimateUsd: 0.045,
    })
    expect(summary.blocks.readAloud.estimateUsd).toBeCloseTo(0.4)
    expect(summary.blocks.live).toMatchObject({ seconds: 120, estimateUsd: 0.1, upTo: true })
    expect(summary.estimateUsd).toBeCloseTo(0.545)
    expect(summary.checkedAt).toBe(PRICES_CHECKED_AT)
    const xai = VOICE_PRICES.find((row) => row.block === 'readAloud' && row.provider === 'xai')!

    expect(pricePerUnit(xai) * 1_000_000).toBeCloseTo(15)
  })

  test('a provider without a price shows no estimate, and a mix is marked partial', () => {
    const summary = costSummary('2026-12', [
      {
        block: 'readAloud',
        provider: 'google',
        model: 'gemini-3.8-flash-tts',
        amount: 900,
        uses: 2,
      },
      { block: 'audioTools', provider: 'elevenlabs', model: null, amount: 7, uses: 7 },
      {
        block: 'dictation',
        provider: 'meta',
        model: 'muse-voice-transcribe-1.0',
        amount: 3600,
        uses: 1,
      },
      { block: 'dictation', provider: 'someone', model: null, amount: 60, uses: 1 },
    ])

    expect(summary.blocks.readAloud).toEqual({ seconds: 0, chars: 900, uses: 2, estimateUsd: null })
    expect(summary.blocks.audioTools).toEqual({ seconds: 0, chars: 0, uses: 7, estimateUsd: null })
    expect(summary.blocks.dictation).toMatchObject({ estimateUsd: 0.18, partial: true })
    expect(summary.estimateUsd).toBeCloseTo(0.18)
  })

  test('with no use at all there is no estimate', () => {
    expect(costSummary('2026-12', []).estimateUsd).toBeNull()
  })

  test('prices by the selected gateway and model, leaving unknown units unestimated', () => {
    const result = costSummary('2026-12', [
      {
        block: 'readAloud',
        provider: 'openrouter',
        model: 'qwen/qwen-audio-3.1-tts-plus',
        amount: 1000,
        uses: 1,
      },
      {
        block: 'readAloud',
        provider: 'vercel',
        model: 'google/gemini-3.8-flash-tts',
        amount: 1000,
        uses: 1,
      },
      { block: 'readAloud', provider: 'deepgram', model: 'flux-tts', amount: 1000, uses: 1 },
      {
        block: 'dictation',
        provider: 'vercel',
        model: 'microsoft/mai-transcribe-2',
        amount: 360,
        uses: 1,
      },
      { block: 'dictation', provider: 'openrouter', model: 'deepgram/nova-3', amount: 0, uses: 1 },
    ])

    expect(result.blocks.readAloud).toMatchObject({ estimateUsd: 0.075, partial: true })
    expect(result.blocks.dictation).toMatchObject({ estimateUsd: 0.01, partial: true })
    expect(result.estimateUsd).toBeCloseTo(0.085)
  })

  test.each([
    ['gemini-3.8-flash-tts', 0.0095, 0.019],
    ['gemini-3.8-flash-lite-tts', 0.0065, 0.013],
  ])('prices %s by reported tokens in the month of use', (model, december, january) => {
    const rows = [
      {
        block: 'readAloud' as const,
        provider: 'google',
        model,
        amount: 50,
        uses: 2,
        speechTokens: { input: 1000, output: 1000, uses: 1 },
      },
    ]

    expect(costSummary('2026-12', rows).blocks.readAloud).toMatchObject({
      estimateUsd: december,
      chars: 50,
      uses: 2,
      partial: true,
    })
    expect(costSummary('2027-01', rows).estimateUsd).toBe(january)
    expect(costSummary('2026-12', rows).estimateUsd).toBe(december)
    expect(
      costSummary('2027-01', [{ ...rows[0]!, model: 'gemini-other-tts' }]).estimateUsd,
    ).toBeNull()
  })
})

describe('the monthly cap', () => {
  test('is off with none set, warns from 80% and is reached at 100%', () => {
    expect(CAP_WARNING_SHARE).toBeCloseTo(0.8)
    expect(capState(50, null)).toBe('none')
    expect(capState(null, 10)).toBe('ok')
    expect(capState(7.99, 10)).toBe('ok')
    expect(capState(8, 10)).toBe('near')
    expect(capState(10, 10)).toBe('reached')
  })
})
