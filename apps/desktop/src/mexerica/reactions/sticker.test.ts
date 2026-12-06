import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { readStickerPart, stickerUrl, textBeforeSticker } from './sticker.ts'

describe('the bot’s sticker on its reply', () => {
  test('reads a stored part, and only one it can draw', () => {
    const part = readStickerPart({ type: 'data-sticker', data: { art: 'berga', mood: 'uau' } })

    assert.deepEqual(part, { type: 'data-sticker', data: { art: 'berga', mood: 'uau' } })
    assert.equal(stickerUrl(part!), '/mexerica/figurinhas/berga/uau.png')
    assert.equal(
      readStickerPart({ type: 'data-sticker', data: { art: '../x', mood: 'uau' } }),
      null,
    )
    assert.equal(
      readStickerPart({ type: 'data-sticker', data: { art: 'berga', mood: 'raiva' } }),
      null,
    )
    assert.equal(readStickerPart({ type: 'data-sticker' }), null)
  })

  test('drops only the emoji that closes the text right before its sticker', () => {
    const sticker = { type: 'data-sticker', data: { art: 'berga', mood: 'comemorar' } }
    const parts = [{ type: 'text', text: 'Antes' }, { type: 'text', text: 'Feito! 🎉' }, sticker]

    assert.equal(textBeforeSticker(parts, 0), null)
    assert.equal(textBeforeSticker(parts, 1), 'Feito!')
    assert.equal(textBeforeSticker([{ type: 'text', text: '🎉' }, sticker], 0), '')
    assert.equal(textBeforeSticker([{ type: 'text', text: 'Feito 👍' }, sticker], 0), null)
    assert.equal(textBeforeSticker([{ type: 'text', text: 'Feito 🎉' }], 0), null)
  })
})
