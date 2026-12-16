import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  HELD_REASON,
  SEEING_PURPOSES,
  captureHeld,
  guardStream,
  holdCapture,
} from './capture-guard.ts'

class Stream {
  closed: [number | undefined, string | undefined] | null = null
  private onClose: (() => void)[] = []
  addEventListener(type: string, listener: () => void) {
    if (type === 'close') this.onClose.push(listener)
  }
  close(code?: number, reason?: string) {
    this.closed = [code, reason]
    for (const listener of this.onClose) listener()
  }
}

test('the streams that see the screen or a browser tab are the guarded ones', () => {
  assert.deepEqual([...SEEING_PURPOSES].sort(), ['browser', 'browserView', 'cua', 'vnc'])
})

test('a hold closes running seeing streams and refuses new ones until released', () => {
  const cua = guardStream('cua', () => new Stream())!
  const terminal = guardStream('terminal', () => new Stream())!
  const ended = guardStream('vnc', () => new Stream())!

  ended.close()
  const release = holdCapture()

  assert.equal(captureHeld(), true)
  assert.deepEqual(cua.closed, [1008, HELD_REASON])
  assert.equal(terminal.closed, null)
  let opened = 0

  for (const purpose of SEEING_PURPOSES)
    assert.equal(
      guardStream(purpose, () => {
        opened += 1

        return new Stream()
      }),
      null,
    )
  assert.equal(opened, 0)
  assert.ok(guardStream('exec', () => new Stream()))
  release()
  release()
  assert.equal(captureHeld(), false)
  assert.ok(guardStream('browser', () => new Stream()))
})

test('holds stack: the last release reopens', () => {
  const first = holdCapture()
  const second = holdCapture()

  first()
  assert.equal(
    guardStream('cua', () => new Stream()),
    null,
  )
  second()
  assert.ok(guardStream('cua', () => new Stream()))
})
