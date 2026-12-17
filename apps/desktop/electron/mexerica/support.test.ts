import assert from 'node:assert/strict'
import { test } from 'node:test'

import { supportChannels, supportFacts } from './support.ts'

test('the facts a sent report carries, under the product’s own name', () => {
  assert.deepEqual(supportFacts('nuphos-desktop/0.172.0', 'darwin'), {
    client: 'mexerica-desktop/0.172.0',
    platform: 'macos',
  })
  assert.deepEqual(supportFacts('nuphos-desktop/1.0.0', 'win32').platform, 'windows')
  assert.deepEqual(supportFacts('dev', 'linux'), { client: null, platform: 'linux' })
})

test('a report id or decision the app does not know never leaves', async () => {
  await assert.rejects(supportChannels['mexerica:supportReport'](null, '../admin'))
  await assert.rejects(
    supportChannels['mexerica:supportDecide'](null, '6b140ad20bb2753991bd2a6e', 'approve' as never),
  )
})
