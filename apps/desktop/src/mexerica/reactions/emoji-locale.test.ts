import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { test } from 'node:test'

import { emojiLocale, toEmojiData } from '../../components/reactions/emojiData.ts'

const require = createRequire(import.meta.url)
const read = (file: string) => JSON.parse(readFileSync(require.resolve(file), 'utf8'))

test('the picker names emoji in Portuguese for pt-BR, from the bundled data', () => {
  assert.equal(emojiLocale('pt-BR'), 'pt')
  const data = toEmojiData(
    'pt',
    read('emojibase-data/pt/data.json'),
    read('emojibase-data/pt/messages.json'),
  )

  assert.ok(data.emojis.some((emoji) => emoji.emoji === '👍'))
  assert.ok(data.emojis.length > 1800)
})
