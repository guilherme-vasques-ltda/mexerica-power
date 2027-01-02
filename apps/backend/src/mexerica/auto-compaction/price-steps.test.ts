import { expect, test } from 'bun:test'

import { PRICE_STEPS, priceStepOf } from './price-steps'
import { autoCompactionPatch, DEFAULT_AUTO_COMPACTION } from './settings'

test('every price step names an official source and a date, and lands on the slider', () => {
  for (const { models, source, checkedOn } of PRICE_STEPS) {
    expect(new URL(source).protocol).toBe('https:')
    expect(checkedOn).toMatch(/^\d{4}-\d{2}-\d{2}$/u)
    for (const model of models) {
      const { compactAt, above } = priceStepOf(model)!

      expect(autoCompactionPatch.safeParse({ compactAtTokens: compactAt }).success).toBe(true)
      expect(compactAt).toBeLessThan(above)
      expect(compactAt).toBeLessThan(DEFAULT_AUTO_COMPACTION.compactAtTokens)
    }
  }
})

test("reads the maker's own route and OpenRouter, and no reseller", () => {
  for (const model of [
    'xai/grok-4.7',
    'x-ai/grok-4.7',
    'openrouter/x-ai/grok-4.7',
    'alibaba/qwen-plus-2025-12-01',
    'openai/GPT-6.2-Sol',
  ])
    expect(priceStepOf(model)).toBeDefined()
  for (const model of [
    'github-copilot/gpt-6.2-sol',
    'openrouter/other/gpt-6.2-sol',
    'google/gpt-6.2-sol',
    'gpt-6.1-sol',
    'gpt-5.5-pro',
    'gpt-6.2-sol-pro',
    '',
  ])
    expect(priceStepOf(model)).toBeUndefined()
})
