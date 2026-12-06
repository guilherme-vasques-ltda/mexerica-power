import assert from 'node:assert/strict'
import { describe, test } from 'node:test'

import { isStickerEmoji, readStickerPart, stickerUrl } from './sticker.ts'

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

  test('hides only the emoji right before its sticker', () => {
    const sticker = { type: 'data-sticker', data: { art: 'berga', mood: 'comemorar' } }
    const parts = [{ type: 'text', text: 'Feito!' }, { type: 'text', text: '🎉' }, sticker]

    assert.equal(isStickerEmoji(parts, 0), false)
    assert.equal(isStickerEmoji(parts, 1), true)
    assert.equal(isStickerEmoji([{ type: 'text', text: '👍' }, sticker], 0), false)
    assert.equal(isStickerEmoji([{ type: 'text', text: '🎉' }], 0), false)
  })
})
