import assert from 'node:assert/strict'

import { test } from 'bun:test'

import { guideUrl, serviceHelp } from './connect-help'

import type { ServiceId } from './connect'

const IDS: ServiceId[] = ['r2', 'aws', 'b2', 'bunny', 'mamute']

test('each service has a one-line blurb and three steps', () => {
  for (const id of IDS) {
    const help = serviceHelp(id)

    assert.ok(help.blurb.length > 0, id)
    assert.equal(help.steps.length, 3, id)
  }
})

test('the key guide opens in Portuguese for a Portuguese app and in English otherwise', () => {
  assert.equal(guideUrl('b2', 'pt-BR'), 'https://docs.mexerica.app/pt-br/storage/backblaze-b2')
  assert.equal(guideUrl('aws', 'en'), 'https://docs.mexerica.app/en/storage/aws-s3')
  assert.equal(guideUrl('bunny', 'ja'), 'https://docs.mexerica.app/en/storage/bunny')
  assert.equal(guideUrl('mamute', 'es'), 'https://docs.mexerica.app/en/storage/mamute')
  assert.equal(guideUrl('r2', 'pt-BR'), 'https://docs.mexerica.app/pt-br/storage/r2')
})
