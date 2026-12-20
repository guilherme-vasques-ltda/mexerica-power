import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  approxUsd,
  calculate,
  calculatorUnit,
  dayText,
  estimateText,
  parseCostSummary,
  parseVoiceCost,
  usedText,
} from './cost.ts'

const block = (fields: object = {}) => ({
  seconds: 0,
  chars: 0,
  uses: 0,
  estimateUsd: null,
  ...fields,
})
// The answer as the server's /mexerica-voice/cost sends it, with made-up use.
const answer = {
  month: '2026-12',
  checkedAt: '2026-12-19',
  blocks: {
    dictation: block({ seconds: 600, uses: 4, estimateUsd: 0.045 }),
    readAloud: block({ chars: 12_000, uses: 9, estimateUsd: 0.96 }),
    live: block({ seconds: 300, uses: 1, estimateUsd: 0.25, upTo: true }),
    transcription: block(),
    audioTools: block({ uses: 3 }),
  },
  estimateUsd: 1.255,
  cap: { usd: null, state: 'none' },
  prices: [
    {
      block: 'dictation',
      provider: 'openai',
      models: ['gpt-transcribe'],
      usd: 0.0045,
      unit: 'minute',
      checkedAt: '2026-12-19',
      source: 'https://developers.openai.com/api/docs/pricing',
    },
    {
      block: 'readAloud',
      provider: 'xai',
      usd: 15,
      unit: 'mchars',
      checkedAt: '2026-12-19',
      source: 'https://docs.grok.com/developers/pricing',
    },
    {
      block: 'transcription',
      provider: 'mamute',
      usd: 0.02,
      unit: 'hour',
      checkedAt: '2026-12-19',
      source: 'https://mamutecloud.com/transcription',
    },
    {
      block: 'live',
      provider: 'openai',
      usd: 0.05,
      unit: 'minute',
      upTo: true,
      checkedAt: '2026-12-19',
      source: 'https://developers.openai.com/api/docs/pricing',
    },
  ],
}

test("the server's answer is read whole, with no cap set by default", () => {
  const cost = parseVoiceCost(answer)

  assert.ok(cost)
  assert.deepEqual(cost.cap, { usd: null, state: 'none' })
  assert.equal(cost.blocks.live.upTo, true)
  assert.equal(cost.prices.length, 4)
  assert.equal(cost.estimateUsd, 1.255)
})

test('a malformed answer shows nothing rather than a wrong number', () => {
  assert.equal(parseVoiceCost(null), null)
  assert.equal(parseVoiceCost({ ...answer, estimateUsd: -1 }), null)
  assert.equal(parseVoiceCost({ ...answer, blocks: { ...answer.blocks, live: undefined } }), null)
  assert.equal(parseVoiceCost({ ...answer, cap: { usd: 5, state: 'maybe' } }), null)
  assert.equal(parseVoiceCost({ ...answer, cap: { usd: 0, state: 'ok' } }), null)
  assert.equal(parseVoiceCost({ ...answer, checkedAt: 'today' }), null)
})

test('a price row this app does not know, or without a public page, is dropped', () => {
  const prices = [
    ...answer.prices,
    { ...answer.prices[0], unit: 'token' },
    { ...answer.prices[0], block: 'audioTools' },
    { ...answer.prices[0], source: 'http://example.test' },
    { ...answer.prices[0], usd: 0 },
  ]

  assert.equal(parseVoiceCost({ ...answer, prices })?.prices.length, 4)
})

test("a Bot's month is read without a cap or prices", () => {
  const { cap: _cap, prices: _prices, ...bot } = answer

  assert.equal(parseCostSummary(bot)?.blocks.readAloud.chars, 12_000)
})

test('an estimate is always marked approximate, and a use without a price says so', () => {
  assert.equal(approxUsd(0.96, 'en'), '≈ $0.96')
  assert.equal(approxUsd(0.004, 'en'), '≈ less than $0.01')
  assert.equal(estimateText({ estimateUsd: null }), 'No estimate')
  assert.equal(estimateText({ estimateUsd: 0.25, upTo: true }), 'up to ≈ $0.25')
})

test("the price table's day reads in the app's language", () => {
  assert.equal(dayText('2026-12-19', 'en'), 'Dec 19, 2026')
  assert.equal(dayText('2026-12-19', 'pt-BR'), '19 de dez. de 2026')
})

test('the use reads in words: minutes, characters or uses', () => {
  const cost = parseVoiceCost(answer)

  assert.ok(cost)
  assert.equal(usedText('dictation', cost.blocks.dictation), '10 min')
  assert.equal(usedText('readAloud', cost.blocks.readAloud, 'en'), '12,000 characters read')
  assert.equal(usedText('audioTools', cost.blocks.audioTools), '3 uses')
})

test('the calculator is the amount times the list price, in minutes or thousands of characters', () => {
  const [dictation, readAloud, transcription] = parseVoiceCost(answer)?.prices ?? []

  assert.ok(dictation && readAloud && transcription)
  assert.equal(calculate(dictation, 600), 2.7)
  assert.equal(calculatorUnit(dictation), 'minutes')
  assert.equal(calculate(readAloud, 100), 1.5)
  assert.equal(calculatorUnit(readAloud), 'kchars')
  assert.equal(calculate(transcription, 600), 0.2)
  assert.equal(calculate(dictation, -5), 0)
  assert.equal(calculate(dictation, Number.NaN), 0)
})
