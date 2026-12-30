import assert from 'node:assert/strict'
import { test } from 'node:test'

import { quotePreview } from './quotePreview.ts'

test('a post that only quotes someone does not read as its author’s own words', () => {
  assert.equal(quotePreview('> João disse\n> **Preço** aprovado.'), '“João disse Preço aprovado.”')
  assert.equal(quotePreview('Eu discordo de [isto](https://example.com).'), 'Eu discordo de isto.')
  assert.equal(quotePreview('5 > 3'), '5 > 3')
  assert.equal(quotePreview('> '), '')
})
