import { describe, expect, test } from 'bun:test'

import { computeErrorSig, errorSigsOf } from './error-sig'

describe('computeErrorSig', () => {
  test('the same error in other folders, at other times and with other hashes signs the same', () => {
    const a = computeErrorSig(
      "Error: ENOENT: no such file or directory, open '/home/ana/projects/shop/src/config.json' at 2026-12-14T10:02:33Z (commit 9f8e7d6c5b4a)",
    )
    const b = computeErrorSig(
      "error: ENOENT: no such file or directory, open 'C:\\Users\\bruno\\work\\api\\src\\config.json' at 2027-01-03T22:41:09Z (commit 0a1b2c3d4e5f6a)",
    )

    expect(a).toMatch(/^[0-9a-f]{16}$/)
    expect(a).toBe(b)
  })

  test('URLs, ids, ports and line numbers do not change the signature', () => {
    expect(
      computeErrorSig(
        'fetch failed: connect ECONNREFUSED 127.0.0.1:5432 calling https://api.example.test/v1/items?id=42 (request 3f2a9c1e-77b0-4c1d-9e8f-001122334455)',
      ),
    ).toBe(
      computeErrorSig(
        'Fetch failed: connect ECONNREFUSED 10.0.0.9:6543 calling http://other.example.test/v2/x (request 0b9d1f2e-1111-4222-8333-444455556666)',
      ),
    )
  })

  test('different errors sign differently', () => {
    expect(computeErrorSig('TypeError: cannot read properties of undefined')).not.toBe(
      computeErrorSig('TypeError: cannot read properties of null'),
    )
  })

  test('ordinary words made of hex letters are kept', () => {
    expect(computeErrorSig('decade facade failed')).not.toBe(computeErrorSig('failed'))
  })

  // A hash is told apart by a digit: a run of 6+ hex letters with none (abcdef,
  // decade, facade, deface, efface) is far likelier a word, and a real hash of 7+
  // characters without any digit is rare (about 0.1% at 7, under 0.002% at 12).
  test('a hex-letter run with no digit counts as a word; with a digit it counts as a hash', () => {
    expect(computeErrorSig('abcdef failed')).not.toBe(computeErrorSig('failed'))
    expect(computeErrorSig('ab12ef failed')).toBe(computeErrorSig('failed'))
    expect(computeErrorSig('commit 3f2a9c1 failed')).toBe(
      computeErrorSig('commit 9e8d7c6b5a failed'),
    )
  })

  test('common words in English and Portuguese survive the cleaning', () => {
    const words =
      'cannot access the database because a decade old facade added beef cafe acabou falhou'

    for (const word of words.split(' ')) {
      if (word.length < 2) continue
      expect(computeErrorSig(`${word} error`)).not.toBe(computeErrorSig('error'))
    }
  })

  test('only the first 16 words count', () => {
    const head = Array.from({ length: 16 }, (_, i) => `word${String.fromCharCode(97 + i)}`).join(
      ' ',
    )

    expect(computeErrorSig(`${head} tail one`)).toBe(computeErrorSig(`${head} other tail`))
  })

  test.each([[''], ['   '], ['123 456'], ['/usr/lib/x.so'], ['https://a.test/b'], ['!!! ---']])(
    'text with nothing left after cleaning has no signature (%p)',
    (text: string) => {
      expect(computeErrorSig(text)).toBeNull()
    },
  )
})

describe('errorSigsOf', () => {
  test('signs each source once and skips empty ones', () => {
    const sigs = errorSigsOf([
      'Build failed: module not found',
      'build FAILED: module not found!',
      undefined,
      '',
      'Timeout waiting for lock',
    ])

    expect(sigs).toEqual([
      computeErrorSig('Build failed: module not found')!,
      computeErrorSig('Timeout waiting for lock')!,
    ])
  })
})
