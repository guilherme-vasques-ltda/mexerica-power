import { expect, test } from 'bun:test'

import { assessClaim } from './claim-evidence'

import type { PinnedPageReading } from './pinned-page'

function evaluate(claim: string, text: string) {
  const page: PinnedPageReading = {
    status: 'read',
    source: { url: 'https://example.test/source', title: 'Source', domain: 'example.test' },
    text,
    truncated: false,
    checkedAt: '2026-12-21T12:00:00.000Z',
    calls: 1,
  }

  return assessClaim(claim, page).status
}

test('a question is neither a contradiction nor evidence for a correction', () => {
  for (const mark of ['?', '？', '؟', '﹖']) {
    const source = `O prazo de troca é 15 dias${mark} Não.`

    expect(evaluate('O prazo de troca é 30 dias.', source)).toBe('unproven')
    expect(evaluate('O prazo de troca é 15 dias.', source)).toBe('unproven')
    expect(evaluate(`O prazo de troca é 15 dias${mark}`, 'O prazo de troca é 15 dias.')).toBe(
      'unproven',
    )
  }
})

test('a bare numerical claim and passage are insufficient', () => {
  expect(evaluate('15', '15')).toBe('unproven')
  expect(evaluate('O prazo de troca é 15 dias.', '15')).toBe('unproven')
  expect(evaluate('O prazo de troca é 15 dias.', 'O prazo de troca é 15 dias.')).toBe('supported')
})
