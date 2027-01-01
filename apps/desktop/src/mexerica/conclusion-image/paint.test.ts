// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { wrapImageText } from './paint.ts'
import { hasPrivateDetail } from './selection.ts'

const measure = (text: string) => [...text].length

test('wraps prose and preserves explicit paragraphs', () => {
  assert.deepEqual(wrapImageText('Olá mundo\n\nResposta final', 10, measure), [
    'Olá mundo',
    '',
    'Resposta',
    'final',
  ])
})

test('wraps Urdu and bounding a long word never splits a grapheme', () => {
  assert.deepEqual(wrapImageText('ہیلو دنیا', 5, measure), ['ہیلو', 'دنیا'])
  const joined = '👩‍💻'

  assert.deepEqual(wrapImageText(joined.repeat(3), 3, measure), [joined, joined, joined])
})

test('identifies explicit links, email addresses and a known key format', () => {
  assert.equal(hasPrivateDetail('Use o portal https://example.com/private'), true)
  assert.equal(hasPrivateDetail('Consulte pessoa@example.com'), true)
  assert.equal(hasPrivateDetail('Identificador: @conta'), true)
  assert.equal(hasPrivateDetail('sk-ficticioparavalidacao'), true)
  assert.equal(hasPrivateDetail('a'.repeat(10_000)), false)
  assert.equal(hasPrivateDetail('Prazo de entrega em dois dias úteis.'), false)
})
