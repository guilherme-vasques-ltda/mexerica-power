import assert from 'node:assert/strict'
import { test } from 'node:test'

import { replyPreview } from './reply-preview.mjs'

test('automatic quotes skip quoted blocks before applying the character limit', () => {
  assert.equal(replyPreview('> ' + 'x'.repeat(300) + '\r\n >> 3\r\n\r\nOnly 2'), 'Only 2')
  assert.equal(replyPreview('> Only quoted'), '> Only quoted')
  assert.equal(replyPreview('~~~\n> example\n~~~'), '~~~\n> example\n~~~')
  assert.equal(replyPreview('> 5\n\n' + '🍊'.repeat(202)), '🍊'.repeat(200))
})

test('a paragraph can continue inside a quote without another marker', () => {
  assert.equal(replyPreview('> João disse\nPreço aprovado.\n\nEu discordo.'), 'Eu discordo.')
  assert.equal(replyPreview('> first\nsecond\n# Answer'), '# Answer')
  assert.equal(replyPreview('> first\nsecond\n- Answer'), '- Answer')
})
