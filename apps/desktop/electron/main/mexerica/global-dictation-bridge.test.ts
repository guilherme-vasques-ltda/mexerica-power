import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { before, mock, test } from 'node:test'

import * as meetings from './unsaved-meetings.ts'

import type * as Bridge from './global-dictation-bridge.ts'

type Sender = {
  id: number
  sent: { channel: string; payload: unknown }[]
  handlers: Record<string, () => void>
  isDestroyed(): boolean
  send(channel: string, payload: unknown): void
  on(event: string, listener: () => void): void
  once(event: string, listener: () => void): void
}

const userData = fs.mkdtempSync(path.join(os.tmpdir(), 'dictation-'))
let nextId = 1
const senders: Sender[] = []

function sender(): Sender {
  const s: Sender = {
    id: nextId++,
    sent: [],
    handlers: {},
    isDestroyed: () => false,
    send(channel, payload) {
      s.sent.push({ channel, payload })
    },
    on(event, listener) {
      s.handlers[event] = listener
    },
    once(event, listener) {
      s.handlers[event] = listener
    },
  }

  senders.push(s)

  return s
}

let bridge: typeof Bridge

before(async () => {
  mock.module('electron', {
    namedExports: {
      app: { getPath: () => userData, on: () => {} },
      BrowserWindow: {
        getAllWindows: () =>
          senders.map((s) => ({ id: s.id, isDestroyed: () => false, webContents: s })),
        getFocusedWindow: () => null,
      },
      clipboard: { writeText: () => {} },
      globalShortcut: { register: () => true, unregister: () => {} },
      webContents: { fromId: (id: number) => senders.find((s) => s.id === id) },
    },
  })
  bridge = await import('./global-dictation-bridge.ts')
})

const mic = (s: Sender, action: 'claim' | 'release', kind: string) =>
  Promise.resolve(
    bridge.globalDictationChannels['global-dictation:mic']({ sender: s } as never, action, kind),
  )

test('a second capture never gets the microphone while one holds it, in any window', async () => {
  const a = sender()
  const b = sender()

  assert.deepEqual(await mic(a, 'claim', 'global'), { ok: true })
  assert.deepEqual(await mic(a, 'claim', 'chat'), { ok: false })
  assert.deepEqual(await mic(b, 'claim', 'chat'), { ok: false })
  await mic(a, 'release', 'global')
  assert.deepEqual(await mic(b, 'claim', 'chat'), { ok: true })
  await mic(b, 'release', 'chat')
})

test('a meeting waits for the dictation in another window to let go before taking over', async () => {
  const a = sender()
  const b = sender()

  await mic(a, 'claim', 'chat')
  let granted = false
  const meeting = mic(b, 'claim', 'meeting').then((reply) => {
    granted = true

    return reply
  })

  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(granted, false)
  assert.ok(a.sent.some((m) => m.channel === 'global-dictation:cancel'))
  await mic(a, 'release', 'chat')
  assert.deepEqual(await meeting, { ok: true })
  assert.deepEqual(await mic(a, 'claim', 'meeting'), { ok: false })
  await mic(b, 'release', 'meeting')
})

test('a window that reloads or closes gives its claim back', async () => {
  const a = sender()
  const b = sender()

  await mic(a, 'claim', 'meeting')
  a.handlers['did-navigate']!()
  assert.deepEqual(await mic(b, 'claim', 'global'), { ok: true })
  b.handlers['destroyed']!()
  assert.deepEqual(await mic(a, 'claim', 'chat'), { ok: true })
  await mic(a, 'release', 'chat')
})

test('a release for another kind never frees the holder', async () => {
  const a = sender()

  await mic(a, 'claim', 'meeting')
  await mic(a, 'release', 'global')
  assert.deepEqual(await mic(a, 'claim', 'chat'), { ok: false })
  await mic(a, 'release', 'meeting')
})

test('a meeting is refused when the dictation never lets go, and nothing is overwritten', async () => {
  const a = sender()
  const b = sender()

  await mic(a, 'claim', 'global')
  assert.deepEqual(await mic(b, 'claim', 'meeting'), { ok: false })
  assert.deepEqual(await mic(b, 'claim', 'chat'), { ok: false })
  await mic(a, 'release', 'global')
  assert.deepEqual(await mic(b, 'claim', 'chat'), { ok: true })
  await mic(b, 'release', 'chat')
})

test('a page that reloads while its meeting waits never gets the microphone', async () => {
  const a = sender()
  const b = sender()
  const c = sender()

  await mic(b, 'claim', 'chat')
  await mic(b, 'release', 'chat')
  await mic(a, 'claim', 'chat')
  const meeting = mic(b, 'claim', 'meeting')

  b.handlers['did-navigate']!()
  await mic(a, 'release', 'chat')
  assert.deepEqual(await meeting, { ok: false })
  assert.deepEqual(await mic(c, 'claim', 'chat'), { ok: true })
  await mic(c, 'release', 'chat')
})

const unsaved = (s: Sender, value: boolean) =>
  bridge.globalDictationChannels['meeting:unsaved']({ sender: s } as never, value)

test('a meeting counts as unsaved in any window, with the microphone already free', async () => {
  const a = sender()
  const b = sender()

  assert.equal(meetings.meetingUnsaved(), false)
  unsaved(a, true)
  unsaved(b, true)
  assert.deepEqual(await mic(a, 'claim', 'chat'), { ok: true })
  await mic(a, 'release', 'chat')
  unsaved(a, false)
  assert.equal(meetings.meetingUnsaved(), true)
  unsaved(b, false)
  assert.equal(meetings.meetingUnsaved(), false)
})

test('a window that crashes, reloads or closes holds no meeting any more', () => {
  for (const event of ['render-process-gone', 'did-navigate', 'destroyed']) {
    const a = sender()

    unsaved(a, true)
    a.handlers[event]!()
    assert.equal(meetings.meetingUnsaved(), false, event)
  }
})

test('audio kept for a week stops counting, however often it was retried', () => {
  const a = sender()

  mock.timers.enable({ apis: ['Date'] })
  try {
    unsaved(a, true)
    mock.timers.tick(meetings.UNSAVED_MEETING_MS - 1)
    unsaved(a, true)
    assert.equal(meetings.meetingUnsaved(), true)
    mock.timers.tick(1)
    assert.equal(meetings.meetingUnsaved(), false)
  } finally {
    mock.timers.reset()
    unsaved(a, false)
  }
})
