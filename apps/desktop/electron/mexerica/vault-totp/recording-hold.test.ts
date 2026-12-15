// A tab recording, or starting to, when a Vault setup window opens (MEP-804): the real recorder
// ends at once, its debugger detached and no listener left, and no new recording starts.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { existsSync, mkdtempSync, readdirSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { test } from 'node:test'

import { startRecording, stopRecording } from '../../main/local-runtime/browser-recording.ts'

import { captureHeld, holdCapture, onHold } from './capture-guard.ts'

import type { RecordedTab } from '../../main/local-runtime/browser-recording.ts'

/** A tab whose debugger answers each command when the test says so. */
function tab() {
  const waiting: (() => void)[] = []
  const debug = Object.assign(new EventEmitter(), {
    attached: false,
    attach() {
      if (debug.attached) throw new Error('already attached')
      debug.attached = true
    },
    detach() {
      debug.attached = false
    },
    isAttached: () => debug.attached,
    sendCommand: () => new Promise<unknown>((resolve) => waiting.push(() => resolve({}))),
  })
  const contents = { id: 7, debugger: debug } as unknown as RecordedTab
  const answer = () => {
    for (const reply of waiting.splice(0)) reply()
  }

  return { contents, debug, answer }
}

const listeners = (debug: EventEmitter) => debug.listenerCount('message')
const flush = () => new Promise((resolve) => setTimeout(resolve, 0))

test('a record_start in flight when the setup window opens never records', async () => {
  const { contents, debug, answer } = tab()
  const starting = startRecording(contents)

  assert.equal(debug.attached, true)
  const release = holdCapture()

  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  answer()
  await assert.rejects(starting)
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  await assert.rejects(stopRecording(contents, { dir: '.', creator: { name: 'x', version: '1' } }))
  release()
})

test('a recording running when the setup window opens ends, video included', async () => {
  const { contents, debug, answer } = tab()
  const helper = {
    closed: false,
    evaluate: async () => '[]',
    close: () => {
      helper.closed = true
    },
  }
  const starting = startRecording(contents, async () => helper)

  for (let i = 0; i < 5; i++) {
    answer()
    await flush()
  }
  await starting
  assert.ok(listeners(debug) > 0)
  const release = holdCapture()

  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  assert.equal(helper.closed, true)
  release()
})

test('no recording starts while the setup window is open', async () => {
  const { contents, debug } = tab()
  const release = holdCapture()

  assert.equal(captureHeld(), true)
  await assert.rejects(startRecording(contents))
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  release()
})

test('a record_stop in flight when the setup window opens is cut short, writing nothing', async () => {
  const { contents, debug, answer } = tab()
  const dir = join(mkdtempSync(join(tmpdir(), 'hold-')), 'har')
  const starting = startRecording(contents)

  answer()
  await starting
  // A finished response: record_stop waits for its body before it writes the HAR.
  debug.emit('message', {}, 'Network.requestWillBeSent', {
    requestId: 'r1',
    timestamp: 1,
    wallTime: 1,
    request: { url: 'https://a.example/', method: 'GET', headers: {} },
  })
  debug.emit('message', {}, 'Network.loadingFinished', {
    requestId: 'r1',
    timestamp: 2,
    encodedDataLength: 10,
  })
  const stopping = stopRecording(contents, { dir, creator: { name: 'x', version: '1' } })

  await flush()
  assert.equal(debug.attached, true)
  const release = holdCapture()

  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  answer()
  await assert.rejects(stopping)
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  assert.ok(!existsSync(dir) || readdirSync(dir).length === 0)
  release()
})

test('a destroyed tab that throws while it is cleaned never leaves the hold stuck', async () => {
  const broken = tab()
  const fine = tab()

  for (const each of [broken, fine]) {
    const starting = startRecording(each.contents)

    each.answer()
    await starting
  }
  // The destroyed tab's debugger throws at everything.
  Object.assign(broken.debug, {
    off: () => {
      throw new Error('Object has been destroyed')
    },
    isAttached: () => {
      throw new Error('Object has been destroyed')
    },
    detach: () => {
      throw new Error('Object has been destroyed')
    },
  })
  onHold(() => {
    throw new Error('another cleanup that fails')
  })
  let release: (() => void) | undefined

  assert.doesNotThrow(() => {
    release = holdCapture()
  })
  assert.equal(captureHeld(), true)
  // The other tab was still cleaned.
  assert.equal(fine.debug.attached, false)
  assert.equal(listeners(fine.debug), 0)
  release?.()
  assert.equal(captureHeld(), false)
  // A new recording of that tab may start once the window is gone.
  const again = tab()
  const starting = startRecording(again.contents)

  again.answer()
  await starting
  assert.equal(again.debug.attached, true)
})

test('a record_stop that fails lets the debugger go, so the tab can record again', async () => {
  const { contents, debug, answer } = tab()
  const starting = startRecording(contents)

  answer()
  await starting
  // Its folder cannot be made: a file stands where it would go.
  const blocked = join(mkdtempSync(join(tmpdir(), 'hold-')), 'file')

  writeFileSync(blocked, '')
  await assert.rejects(
    stopRecording(contents, { dir: join(blocked, 'har'), creator: { name: 'x', version: '1' } }),
  )
  assert.equal(debug.attached, false)
  assert.equal(listeners(debug), 0)
  const again = startRecording(contents)

  answer()
  await again
  assert.equal(debug.attached, true)
})
