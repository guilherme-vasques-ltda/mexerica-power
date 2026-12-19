// Run with: node --test scripts/mexerica/transcription-wer.test.mjs
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { editDistance, pooledRate, wordErrorRate, words } from './transcription-wer.mjs'

test('words ignore case and punctuation and keep accents', () => {
  assert.deepEqual(words('Olá, mundo! Tudo BEM?'), ['olá', 'mundo', 'tudo', 'bem'])
  assert.deepEqual(words("  d'água -- já  "), ["d'água", 'já'])
})

test('a perfect transcript has no errors', () => {
  assert.equal(wordErrorRate('bom dia a todos', 'Bom dia, a todos.'), 0)
})

test('substitutions, deletions and insertions each count once', () => {
  assert.equal(editDistance(['a', 'b', 'c'], ['a', 'x', 'c']), 1)
  assert.equal(editDistance(['a', 'b', 'c'], ['a', 'c']), 1)
  assert.equal(editDistance(['a', 'b', 'c'], ['a', 'b', 'c', 'd']), 1)
  assert.equal(wordErrorRate('o gato subiu no telhado', 'o rato subiu telhado'), 2 / 5)
})

test('the rate may pass 1 when the transcript adds many words', () => {
  assert.equal(wordErrorRate('oi', 'oi tudo bem com você'), 4)
})

test('an empty reference has no rate', () => {
  assert.equal(wordErrorRate('', 'algo'), null)
  assert.equal(pooledRate([]), null)
})

test('the pooled rate weighs each file by its reference words', () => {
  const rate = pooledRate([
    { reference: 'um dois três quatro', hypothesis: 'um dois três quatro' },
    { reference: 'cinco seis', hypothesis: 'cinco' },
  ])

  assert.equal(rate, 1 / 6)
})
