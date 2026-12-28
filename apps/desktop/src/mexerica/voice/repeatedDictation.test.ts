import assert from 'node:assert/strict'
import test from 'node:test'

import { needsDictationReview } from './repeatedDictation.ts'

const repeated = 'O prazo é sexta. '.repeat(15)

test('a short take with a dominant repeated phrase calls for review', () => {
  assert.equal(needsDictationReview(repeated, 6), true)
  assert.equal(needsDictationReview('Antes, ' + repeated.toUpperCase() + 'agora.', 6), true)
})
test('emphasis, numbers, normal speech and unknown durations pass through', () => {
  for (const text of [
    'Não, não, não. É quinta.',
    'Sim, '.repeat(5),
    '11 22 33 44 55 66',
    'O prazo é sexta. A verba continua em trezentos reais.',
  ])
    assert.equal(needsDictationReview(text, 6), false)
  for (const seconds of [undefined, 0, -1, Number.NaN, Infinity, 65])
    assert.equal(needsDictationReview(repeated, seconds), false)
})
