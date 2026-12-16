// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { createCaptureAdapter, frameChanged, FRAME_GRID } from './capture-adapter.ts'
import type { spawn } from 'node:child_process'

test('native capture rechecks ProcessIdentity and wipes bytes after late revocation', async () => {
  const surface = { appPid: 12, windowId: 7, identity: 'admitted', startTime: '100:15' }
  const input = new PassThrough()
  const output = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdin: input, stdout: output, kill() {} })
  let request

  input.on('data', (value) => {
    request = JSON.parse(String(value))
  })
  const capture = createCaptureAdapter({
    executable: '/fixture/skyberga-capture',
    launch: (() => child) as unknown as typeof spawn,
    surface: () => surface,
    excludedWindows: () => [11, 12],
  })
  const bounds = { x: 1, y: 1, width: 20, height: 20 }
  const pending = capture(surface, bounds, new AbortController().signal, () => true)

  assert.deepEqual(request, {
    process: { pid: 12, startTime: '100:15' },
    windowId: 7,
    bounds,
    excludedWindows: [11, 12],
    excludedProcess: process.pid,
    protectedApps: [],
    grid: false,
  })
  const png = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 50])

  output.write(png)
  surface.startTime = '101:15'
  child.emit('close', 0)
  assert.equal(await pending, null)
  assert.ok(png.every((byte) => byte === 0))
})

test('FrameGate compares RGB on the fixed 256 by 160 grid with configurable threshold', () => {
  const before = Buffer.alloc(FRAME_GRID.width * FRAME_GRID.height * 4)
  const after = Buffer.alloc(before.length, 20)

  assert.equal(frameChanged(before, after, 0.05), true)
  assert.equal(frameChanged(before, after, 0.1), false)
  assert.equal(frameChanged(before, after.subarray(0, 4)), false)
  for (let at = 0; at < after.length; at += 4) after.fill(0, at, at + 3)
  assert.equal(frameChanged(before, after, 0.01), false)
})
