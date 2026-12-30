import { describe, expect, test } from 'bun:test'

import { visibleText } from './visible-text'

describe('visible text of a message', () => {
  test('drops marks and link targets, and keeps punctuation, code and tables', () => {
    expect(visibleText('Pay **1,5**% per the [policy](https://example.com/p).')).toBe(
      'Pay 1,5% per the policy.',
    )
    expect(visibleText('1. *One*\n2. Two')).toBe('One\nTwo')
    expect(visibleText('| Rule | Term |\n| --- | --- |\n| **Swap** | 12 days |')).toBe(
      'Rule Term\nSwap 12 days',
    )
    expect(visibleText('```ts\nconst a_b = 2 * 3\n```')).toBe('const a_b = 2 * 3')
    expect(visibleText('![secret](https://example.com/p.png) end')).toBe(' end')
  })

  test('a message made to break the parser reads as nothing', () => {
    expect(visibleText('> '.repeat(50_000))).toBe('')
  })
})
