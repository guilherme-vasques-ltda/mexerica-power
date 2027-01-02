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

test('follows aliases and snapshots only where the maker charges them the same', () => {
  for (const model of [
    'qwen-plus-latest',
    'qwen-plus-2025-12-01',
    'qwen3.7-flash-2026-07-15',
    'grok-4.7-latest',
    'grok-build-latest',
    'grok-3',
    'grok-4-1-fast-reasoning',
    'grok-4.20',
    'grok-4.20-0309-non-reasoning',
    'x-ai/grok-4.20-multi-agent-beta-latest',
    'gemini-pro-latest',
    'gemini-3-pro-preview',
    'haiku',
    'gpt-5.5-2026-04-23',
    'claude-haiku-5-5-20261001',
  ])
    expect(priceStepOf(model)).toBeDefined()
  for (const model of [
    'qwen-plus-2025-07-14',
    'qwen-plus-2025-04-28',
    'qwen-plus-2025-01-25',
    'qwen-plus-20250714',
    'openrouter/qwen/qwen-plus-2025-07-14:free',
    'gpt-6.2-sol-latest',
    'claude-haiku-5-5-latest',
    'grok-code-fast-1',
    'grok-build-0.1',
    'github-copilot/grok-4.20',
    'openrouter/anthropic/haiku-4-5',
  ])
    expect(priceStepOf(model)).toBeUndefined()
})
