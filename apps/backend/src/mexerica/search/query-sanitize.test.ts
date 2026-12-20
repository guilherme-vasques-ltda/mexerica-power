// Original clean-room tests for Mexerica (MEP-898).
import { describe, expect, test } from 'bun:test'

import { AppError } from '@/lib/errors'

import {
  decodeSearchCursor,
  encodeSearchCursor,
  MAX_QUERY_CHARS,
  MAX_QUERY_TOKENS,
  parseSearchQuery,
  querySignature,
} from './query-sanitize'

describe('parseSearchQuery', () => {
  test('truncates long queries, strips control chars, and caps token count', () => {
    const tokens = Array.from({ length: 20 }, (_, idx) => `tok${idx}`)
    const raw = `\u0000\u0007  ${tokens.join('   ')}  "quoted" `
    const parsed = parseSearchQuery(raw)

    expect(parsed.tooShort).toBe(false)
    expect(parsed.tokens).toHaveLength(MAX_QUERY_TOKENS)
    expect(parsed.tokens).toEqual(tokens.slice(0, MAX_QUERY_TOKENS))

    const oversized = `${'a'.repeat(MAX_QUERY_CHARS)}extra`

    expect(parseSearchQuery(oversized).normalized).toHaveLength(MAX_QUERY_CHARS)
  })

  test('neutralizes pure negation operators and unbalanced quotes', () => {
    expect(parseSearchQuery('- - - ""')).toEqual({
      normalized: '- - -',
      tokens: [],
      mongoSearch: '',
      tooShort: true,
    })

    const stripped = parseSearchQuery('-foo --bar "baz')

    expect(stripped.tokens).toEqual(['foo', 'bar', 'baz'])
    expect(stripped.mongoSearch).toBe('foo bar baz')
  })

  test('handles single-char Latin vs single-char CJK queries', () => {
    expect(parseSearchQuery('a').tooShort).toBe(true)
    expect(parseSearchQuery('ab').tooShort).toBe(false)
    expect(parseSearchQuery('猫').tooShort).toBe(false)
  })

  test('runs in linear time on adversarial ReDoS-like inputs', () => {
    const inputs = [
      '(a+)+$',
      `${'a'.repeat(10_000)}!`,
      '([a-zA-Z]+)*([0-9]+)*foo',
      `${'('.repeat(200)}x${')'.repeat(200)}`,
    ]
    const started = performance.now()

    for (const input of inputs) {
      const parsed = parseSearchQuery(input)

      expect(parsed.normalized.length).toBeLessThanOrEqual(MAX_QUERY_CHARS)
    }
    expect(performance.now() - started).toBeLessThan(20)
  })
})

describe('search cursor encoding', () => {
  test('roundtrips cursor when query signature matches and rejects tampered cursors', () => {
    const qh = querySignature({
      normalized: 'deploy',
      match: 'all',
      archived: 'exclude',
    })
    const cursor = encodeSearchCursor(20, qh)

    expect(decodeSearchCursor(cursor, qh)).toBe(20)
    expect(() => decodeSearchCursor(cursor, 'different-qh')).toThrow(AppError)
    expect(() => decodeSearchCursor('not-valid-json', qh)).toThrow(AppError)

    const outOfRange = encodeSearchCursor(999, qh)

    expect(() => decodeSearchCursor(outOfRange, qh)).toThrow(AppError)
  })
})
