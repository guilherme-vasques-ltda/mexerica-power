import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { guideUrl } from './connect-help'

test('the key guide opens in Portuguese for a Portuguese app and in English otherwise', () => {
  assert.equal(guideUrl('b2', 'pt-BR'), 'https://docs.mexerica.app/pt-br/storage/backblaze-b2')
  assert.equal(guideUrl('aws', 'en'), 'https://docs.mexerica.app/en/storage/aws-s3')
  assert.equal(guideUrl('bunny', 'ja'), 'https://docs.mexerica.app/en/storage/bunny')
  assert.equal(guideUrl('mamute', 'es'), 'https://docs.mexerica.app/en/storage/mamute')
  assert.equal(guideUrl('r2', 'pt-BR'), 'https://docs.mexerica.app/pt-br/storage/r2')
})
