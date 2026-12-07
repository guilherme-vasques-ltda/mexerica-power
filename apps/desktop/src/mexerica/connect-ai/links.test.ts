import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseConnectAiLinks } from './links.ts'

const ID = '0b5f8d2e-3c41-4a7e-9d10-2f6b8c4e1a90'

test('keeps a valid link and drops what a file or a window should not carry', () => {
  const link = { instanceId: ID, runtimeId: 'dev/1:opencode-2', card: 'maritaca' }

  assert.deepEqual(
    parseConnectAiLinks([
      { ...link, apiKey: 'sk-never-kept' },
      { ...link, card: 'mexerica' },
      { ...link, instanceId: '../../etc' },
      { ...link, runtimeId: 'a b' },
      { ...link },
      null,
      'text',
    ]),
    [link],
  )
})

test('reads anything but a list as no links', () => {
  assert.deepEqual(parseConnectAiLinks({ instanceId: ID }), [])
  assert.deepEqual(parseConnectAiLinks(undefined), [])
})
