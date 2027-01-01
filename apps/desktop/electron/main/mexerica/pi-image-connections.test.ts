import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { test } from 'node:test'

import { piAgentRoot, saveConnection } from '../../../../runtime/image/mexerica/pi-connections.mjs'

import { withPiImages } from './pi-image-connections.ts'
import { savedDirectVisionCards } from './vision/cards.ts'

import type { ImageConnections } from './image-connections.ts'

test('a key connected on Pi is offered for images, and never after it was replaced', async (t) => {
  const home = mkdtempSync(path.join(tmpdir(), 'pi-images-'))

  t.after(() => rmSync(home, { recursive: true, force: true }))
  const dir = piAgentRoot(home)
  const id = saveConnection(dir, {
    name: 'Grok',
    protocol: 'openai-chat',
    baseUrl: 'https://api.x.ai/v1',
    models: ['grok-4'],
    key: 'xai-$first',
  })
  const connections: ImageConnections = { list: () => [] }

  withPiImages(connections, (userId) => (userId === 'me' ? home : undefined))
  const session = { userId: 'me', api: 'api', epoch: 1, signal: new AbortController().signal }
  const [card] = savedDirectVisionCards(session, connections)

  assert.equal(card?.baseUrl, 'https://api.x.ai/v1')
  assert.equal(card?.provider.name, 'Grok')
  assert.equal(await card?.readKey(), 'xai-$first')
  assert.equal(JSON.stringify(card).includes('xai-$first'), false)
  assert.deepEqual(savedDirectVisionCards({ ...session, userId: 'other' }, connections), [])
  saveConnection(dir, { id, models: ['grok-4'], key: 'xai-second' })
  assert.equal(await card?.readKey(), null)
})
