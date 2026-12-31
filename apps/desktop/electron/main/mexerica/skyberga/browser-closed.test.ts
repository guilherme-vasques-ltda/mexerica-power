// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { browserClosed } from './browser-closed.ts'

const safari = { name: 'Safari', bundleId: 'com.apple.Safari', sensitive: false, ownApp: false }

test('only a browser known not to be running counts as closed', async () => {
  let running = false
  let asked = 0
  const closed = browserClosed(
    {
      resolve: async (name) => {
        asked++

        return name === 'Safari' ? safari : name === 'Two' ? 'ambiguous' : null
      },
      running: async () => running,
    },
    async () => name,
  )
  let name = 'Safari'

  assert.equal(await closed(), true)
  running = true
  assert.equal(await closed(), false)
  assert.equal(asked, 1)
  running = false
  for (name of ['Two', 'Unknown']) assert.equal(await closed(), false)
})

test('a computer that does not say which browser it uses waits as before', async () => {
  const closed = browserClosed(
    { resolve: async () => safari, running: async () => false },
    async () => {
      throw new Error('no browser')
    },
  )

  assert.equal(await closed(), false)
})
