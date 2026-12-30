// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { expect, test } from 'bun:test'

import { wrapImageText } from './paint'
import { hasPrivateDetail } from './selection'

const measure = (text: string) => [...text].length

test('wraps prose and preserves explicit paragraphs', () => {
  expect(wrapImageText('Olá mundo\n\nResposta final', 10, measure)).toEqual([
    'Olá mundo',
    '',
    'Resposta',
    'final',
  ])
})

test('wraps Urdu and bounding a long word never splits a grapheme', () => {
  expect(wrapImageText('ہیلو دنیا', 5, measure)).toEqual(['ہیلو', 'دنیا'])
  const joined = '👩‍💻'

  expect(wrapImageText(joined.repeat(3), 3, measure)).toEqual([joined, joined, joined])
})

test('identifies explicit links, email addresses and a known key format', () => {
  expect(hasPrivateDetail('Use o portal https://example.com/private')).toBe(true)
  expect(hasPrivateDetail('Consulte pessoa@example.com')).toBe(true)
  expect(hasPrivateDetail('Prazo de entrega em dois dias úteis.')).toBe(false)
})
