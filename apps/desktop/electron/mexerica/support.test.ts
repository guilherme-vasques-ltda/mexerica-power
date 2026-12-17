import assert from 'node:assert/strict'
import { test } from 'node:test'

import { sendImages, supportChannels, supportFacts } from './support.ts'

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

test('only marked JPEG screenshots leave, three at most and 1 MB in all', () => {
  const jpeg = (size = 0) =>
    Buffer.from([0xff, 0xd8, ...Array<number>(size).fill(1), 0xff, 0xd9]).toString('base64')

  assert.deepEqual(sendImages(undefined), [])
  assert.deepEqual(sendImages([jpeg()]), [jpeg()])
  assert.throws(() => sendImages([jpeg(), jpeg(), jpeg(), jpeg()]))
  assert.throws(() => sendImages([Buffer.from('#!/bin/sh').toString('base64')]))
  assert.throws(() => sendImages(['../secret']))
  assert.throws(() => sendImages([jpeg(600_000), jpeg(600_000)]))
  assert.throws(() => sendImages('x'))
})
