import assert from 'node:assert/strict'
import { mock, test } from 'node:test'

import type { SupportReport } from '../../shared/mexerica/support.ts'

const ID = '6b140ad20bb2753991bd2a6e'
const REPORT: SupportReport = {
  id: ID,
  sessionId: 'chat-1',
  kind: 'bug',
  title: 'The chat froze',
  description: 'After sending a message the chat stopped scrolling.',
  status: 'proposed',
  expiresAt: '2026-12-17T13:00:00.000Z',
}
const calls: { method: string; route: string; body: unknown }[] = []

mock.module('../agent/http.ts', {
  namedExports: {
    callJson: async (method: string, route: string, body?: unknown) => {
      calls.push({ method, route, body })

      return REPORT
    },
  },
})

const { sendEdits, sendImages, supportChannels, supportFacts } = await import('./support.ts')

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

test('edits go only with a send, trimmed, and never with a dismiss', async () => {
  const edits = {
    title: ' Edited title ',
    description: ' A long enough edited description. ',
    steps: ' 1. Step ',
  }

  calls.length = 0
  await supportChannels['mexerica:supportDecide'](null, ID, 'send', undefined, edits)
  assert.deepEqual(calls[0]?.body, {
    platform: supportFacts().platform,
    title: 'Edited title',
    description: 'A long enough edited description.',
    steps: '1. Step',
  })
  calls.length = 0
  await supportChannels['mexerica:supportDecide'](null, ID, 'send')
  assert.deepEqual(calls[0]?.body, { platform: supportFacts().platform })
  calls.length = 0
  await supportChannels['mexerica:supportDecide'](null, ID, 'dismiss', undefined, edits)
  assert.deepEqual(calls[0]?.body, {})
  assert.equal(supportChannels['mexerica:supportDecide'].length, 5)
})

test('invalid edits are rejected before anything leaves', async () => {
  assert.equal(sendEdits(undefined), undefined)
  for (const edits of [
    'x',
    [],
    { title: 'abc', description: 'x'.repeat(30), steps: '' },
    { title: 'Valid title', description: 'short', steps: '' },
    { title: 'Valid title', description: 'x'.repeat(30), steps: 'x'.repeat(10_001) },
    { title: 7, description: 'x'.repeat(30), steps: '' },
    { title: 'Valid title', description: 'x'.repeat(30), steps: '', extra: true },
  ]) {
    calls.length = 0
    await assert.rejects(
      supportChannels['mexerica:supportDecide'](null, ID, 'send', undefined, edits),
    )
    assert.equal(calls.length, 0)
  }
})
