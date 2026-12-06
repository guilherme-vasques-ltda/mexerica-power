import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  inPeriod,
  kindOf,
  mediaFiles,
  removalBatches,
  removeInTurns,
  shownType,
  totalBytes,
} from './media.ts'

import type { StoredFile } from '../files/contract.ts'

const NOW = Date.parse('2026-12-06T12:00:00.000Z')
const daysAgo = (days: number) => new Date(NOW - days * 24 * 60 * 60 * 1000).toISOString()

const file = (id: string, patch: Partial<StoredFile> = {}): StoredFile => ({
  id,
  folder: 'whatsapp',
  name: id,
  size: 100,
  contentType: 'image/jpeg',
  state: 'ready',
  origin: 'whatsapp',
  createdAt: daysAgo(1),
  updatedAt: daysAgo(1),
  ...patch,
})

test('a kind comes from the content type; anything unknown is a document', () => {
  assert.equal(kindOf('image/png'), 'image')
  assert.equal(kindOf('audio/ogg; codecs=opus'), 'audio')
  assert.equal(kindOf('VIDEO/MP4'), 'video')
  assert.equal(kindOf('application/pdf'), 'document')
  assert.equal(kindOf(null), 'document')
})

test('only known photo, audio and video types are shown in the app; the rest only download', () => {
  assert.equal(shownType('audio', 'audio/ogg; codecs=opus'), 'audio/ogg')
  assert.equal(shownType('image', 'image/jpeg'), 'image/jpeg')
  assert.equal(shownType('image', 'image/svg+xml'), null)
  assert.equal(shownType('image', 'text/html'), null)
  assert.equal(shownType('video', 'video/3gpp'), null)
  assert.equal(shownType('document', 'application/pdf'), null)
  assert.equal(shownType('audio', null), null)
})

test('the media are the WhatsApp files out of the trash, newest arrival first', () => {
  const files = mediaFiles([
    file('old', { whatsapp: { at: daysAgo(10) } }),
    file('upload', { origin: 'upload' }),
    file('trashed', { trashedAt: daysAgo(0) }),
    file('saved', { createdAt: daysAgo(2) }),
    file('new', { whatsapp: { at: daysAgo(0) } }),
  ])

  assert.deepEqual(
    files.map((f) => f.id),
    ['new', 'saved', 'old'],
  )
  assert.equal(totalBytes(files), 300)
})

test('a period keeps the media that arrived in it', () => {
  const recent = file('recent', { whatsapp: { at: daysAgo(3) } })
  const month = file('month', { whatsapp: { at: daysAgo(40) } })
  const quarter = file('quarter', { whatsapp: { at: daysAgo(100) } })
  const pick = (period: Parameters<typeof inPeriod>[1]) =>
    [recent, month, quarter].filter((f) => inPeriod(f, period, NOW)).map((f) => f.id)

  assert.deepEqual(pick('any'), ['recent', 'month', 'quarter'])
  assert.deepEqual(pick('week'), ['recent'])
  assert.deepEqual(pick('month'), ['recent'])
  assert.deepEqual(pick('older-month'), ['month', 'quarter'])
  assert.deepEqual(pick('older-quarter'), ['quarter'])
  assert.equal(inPeriod(file('bad', { createdAt: 'x' }), 'week', NOW), false)
})

test('a selection is removed in turns of 200, each id once', () => {
  const ids = Array.from({ length: 450 }, (_, i) => `f${String(i)}`)
  const batches = removalBatches([...ids, 'f0'])

  assert.deepEqual(
    batches.map((batch) => batch.length),
    [200, 200, 50],
  )
  assert.deepEqual(batches.flat(), ids)
})

test('a turn that fails after others keeps what they removed and counts the rest as not removed', async () => {
  const ids = Array.from({ length: 450 }, (_, i) => `f${String(i)}`)
  const turns: number[] = []
  const answer = await removeInTurns(ids, async (batch) => {
    turns.push(batch.length)
    if (turns.length === 2) throw new Error('offline')

    return { removed: batch.slice(1), failed: batch.slice(0, 1), freedBytes: 10 }
  })

  assert.deepEqual(turns, [200, 200])
  assert.equal(answer.removed.length, 199)
  assert.deepEqual(answer.failed, ['f0', ...ids.slice(200)])
  assert.equal(answer.freedBytes, 10)
  assert.match(String(answer.error), /offline/u)
  await assert.rejects(
    removeInTurns(['a'], () => Promise.reject(new Error('offline'))),
    /offline/u,
  )
})
