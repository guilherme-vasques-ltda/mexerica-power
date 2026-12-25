// Original clean-room tests for Mexerica (MEP-898).
import { describe, expect, test } from 'bun:test'

import { buildSafeSnippet, findLinearMatchRanges, textHasAnyToken } from './snippet'

describe('snippet and linear highlight matching', () => {
  test('matches case-insensitively and diacritic-insensitively with exact original offsets', () => {
    const text = 'Plano de Ação para hoje.'
    const ranges = findLinearMatchRanges(text, ['acao'])

    expect(ranges).toEqual([{ start: 9, end: 13 }])
    expect(text.slice(ranges[0]!.start, ranges[0]!.end)).toBe('Ação')
  })

  test('a match after an emoji keeps its place, and an emoji itself can match', () => {
    const text = '🍊🍊 Plano de Ação 🍊'
    const marked = (token: string) =>
      findLinearMatchRanges(text, [token]).map(({ start, end }) => text.slice(start, end))

    expect(marked('acao')).toEqual(['Ação'])
    expect(marked('🍊')).toEqual(['🍊🍊', '🍊'])
  })

  test('centers snippet around match in long text, collapses whitespace, and keeps plain text', () => {
    const prefix = `${'intro '.repeat(40)}\n\n`
    const body = 'The <script>alert(1)</script> quarterly   revenue   forecast passed review.'
    const suffix = ` ${'trailing '.repeat(40)}`
    const { snippet, matchRanges } = buildSafeSnippet(
      `${prefix}${body}${suffix}`,
      ['forecast'],
      120,
    )

    expect(snippet.length).toBeLessThanOrEqual(120)
    expect(snippet.startsWith('…')).toBe(true)
    expect(snippet.endsWith('…')).toBe(true)
    expect(snippet).not.toContain('\n')
    expect(matchRanges).toHaveLength(1)
    expect(snippet.slice(matchRanges[0]!.start, matchRanges[0]!.end).toLowerCase()).toBe('forecast')
  })

  test('supports multi-token highlighting and merges overlapping ranges', () => {
    const { snippet, matchRanges } = buildSafeSnippet('Deploy pipeline and deploy logs', [
      'deploy',
      'logs',
    ])

    expect(snippet).toBe('Deploy pipeline and deploy logs')
    expect(matchRanges).toEqual([
      { start: 0, end: 6 },
      { start: 20, end: 26 },
      { start: 27, end: 31 },
    ])
    expect(textHasAnyToken('Relatório financeiro', ['relatorio'])).toBe(true)
  })

  test('completes in linear time on adversarial repetitive input', () => {
    const huge = `${'a'.repeat(50_000)} target`
    const started = performance.now()
    const result = buildSafeSnippet(huge, ['target'])

    expect(result.snippet).toContain('target')
    expect(performance.now() - started).toBeLessThan(100)
  })
})
