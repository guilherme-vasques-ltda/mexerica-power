import assert from 'node:assert/strict'
import test from 'node:test'

import { FRAME_MS, readyText } from './streamPacing.ts'

test('plain text is ready at once, whatever its length', () => {
  for (const size of [0, 1, 1_000, 1_999, 2_000, 2_001]) {
    const text = 'a'.repeat(size)

    assert.deepEqual(readyText(text), { chunk: text, rest: '' })
  }
})

test('one tick is a frame budget', () => {
  assert.equal(FRAME_MS, 16)
})

test('a trailing link waits for its target and keeps the text before it', () => {
  assert.deepEqual(readyText('See [the docs](https://exa'), {
    chunk: 'See ',
    rest: '[the docs](https://exa',
  })
  assert.deepEqual(readyText('See ![chart](img'), { chunk: 'See ', rest: '![chart](img' })
  assert.deepEqual(readyText('See [the docs]'), { chunk: 'See ', rest: '[the docs]' })
})

test('a closed link is ready', () => {
  const text = 'See [the docs](https://example.com) now'

  assert.deepEqual(readyText(text), { chunk: text, rest: '' })
})

test('emoji, accents and code are never split', () => {
  for (const text of ['açúcar 👩‍👩‍👧 ok', '```ts\nconst a = 1\n```', '🙂']) {
    assert.deepEqual(readyText(text), { chunk: text, rest: '' })
  }
})

test('a label still being written waits for the rest of the link', () => {
  assert.deepEqual(readyText('Leia [o g'), { chunk: 'Leia ', rest: '[o g' })
  assert.deepEqual(readyText('Ref [o guia]['), { chunk: 'Ref [o guia]', rest: '[' })
})

test('half of an emoji waits for its other half', () => {
  const family = '👩‍👩‍👧'

  assert.deepEqual(readyText(`ok ${family.slice(0, 1)}`), {
    chunk: 'ok ',
    rest: family.slice(0, 1),
  })
  assert.deepEqual(readyText('ok 👩\u200d'), { chunk: 'ok 👩', rest: '\u200d' })
})

test('once the turn ends nothing is held back', () => {
  const text = 'Abra [o painel](https://example.com/sem-fim'

  assert.deepEqual(readyText(text, true), { chunk: text, rest: '' })
})
