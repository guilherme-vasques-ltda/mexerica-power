import assert from 'node:assert/strict'
import { test } from 'node:test'

import { MAX_QUOTE_TEXT_CHARS, sanitizeQuoteSelectionText, wasShortened } from './contract.ts'
import { quotePreview } from './quotePreview.ts'

const read = (text: string) => quotePreview({ authorName: 'Mei', text })

test('a post that only quotes someone does not read as its author’s own words', () => {
  assert.deepEqual(read('> João disse\n> **Preço** aprovado.'), {
    text: '“João disse Preço aprovado.”',
    quotedBy: 'Excerpt quoted by Mei',
  })
  assert.deepEqual(read('Eu discordo de [isto](https://example.com).'), {
    text: 'Eu discordo de isto.',
  })
  assert.deepEqual(read('> João disse\n> Preço aprovado.\n\nEu discordo.'), {
    text: 'João disse Preço aprovado. Eu discordo.',
  })
  assert.deepEqual(read('5 > 3'), { text: '5 > 3' })
  assert.deepEqual(read('> '), { text: '' })
})

test('only an excerpt that lost its end counts as shortened', () => {
  const long = sanitizeQuoteSelectionText('a '.repeat(MAX_QUOTE_TEXT_CHARS))

  assert.equal(wasShortened(long), true)
  assert.equal(wasShortened('a'.repeat(MAX_QUOTE_TEXT_CHARS)), false)
  assert.equal(wasShortened('E então…'), false)
})
