// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import {
  createCaptureAdapter,
  createLiveCapture,
  frameChanged,
  FRAME_GRID,
} from './capture-adapter.ts'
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

const front = {
  appPid: 12,
  windowId: 7,
  identity: '12:100:15:7:Bank',
  startTime: '100:15',
  windowFrame: { x: 1, y: 1, width: 20, height: 20 },
  page: 'https://example.com',
}
const picture = [137, 80, 78, 71, 13, 10, 26, 10, 50]

test('Windows asks the native helper for the admitted frame and only the chosen crop', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  t.after(() => Object.defineProperty(process, 'platform', platform))
  Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
  const stdin = new PassThrough()
  const stdout = new PassThrough()
  const child = Object.assign(new EventEmitter(), { stdin, stdout, kill() {} })
  const crop = { x: 5, y: 6, width: 4, height: 8 }
  const capture = createCaptureAdapter({
    executable: '/fixture/skyberga-windows.exe',
    launch: ((_path: string, args: string[]) => {
      assert.deepEqual(args, ['--capture'])

      return child
    }) as unknown as typeof spawn,
    surface: () => front,
    excludedWindows: () => [21],
    protectedApps: () => ['protected'],
  })
  const result = capture(front, crop, new AbortController().signal, () => true)

  assert.deepEqual(JSON.parse(String(stdin.read())), {
    process: { pid: front.appPid, startTime: front.startTime },
    windowId: front.windowId,
    windowFrame: front.windowFrame,
    bounds: crop,
    excludedWindows: [21],
    excludedProcess: process.pid,
    protectedApps: ['protected'],
    grid: false,
  })
  stdout.write(Buffer.from(picture))
  child.emit('close', 0)
  assert.deepEqual([...(await result)!], picture)
})

async function liveCapture(
  after: () => Promise<typeof front | null>,
  authorize: (surface: typeof front) => boolean = () => true,
  controller = new AbortController(),
) {
  let launches = 0
  const output = new PassThrough()
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: output,
    kill() {},
  })
  const capture = createLiveCapture({
    executable: '/fixture/skyberga-capture',
    launch: (() => {
      launches++

      return child
    }) as unknown as typeof spawn,
    look: after,
    excludedWindows: () => [],
  })
  const pending = capture(front, controller.signal, authorize)

  output.write(Buffer.from(picture))
  child.emit('close', 0)

  return { bytes: await pending, launches }
}

test('a Live picture is used only when the same window is still in front', async () => {
  const { bytes } = await liveCapture(async () => ({ ...front }))

  assert.deepEqual([...(bytes ?? [])], picture)
  for (const change of [
    { windowId: 8 },
    { appPid: 13 },
    { startTime: '101:15' },
    { identity: '12:100:15:7:Another tab' },
  ])
    assert.equal((await liveCapture(async () => ({ ...front, ...change }))).bytes, null)
  assert.equal((await liveCapture(async () => null)).bytes, null)
  assert.equal((await liveCapture(() => Promise.reject(new Error('helper missing')))).bytes, null)
})

test('a Live picture is judged by the window found after it, page included', async () => {
  const other = { ...front, page: 'https://bank.example' }
  const judged = await liveCapture(
    async () => other,
    ({ page }) => page === front.page,
  )

  assert.equal(judged.launches, 1)
  assert.equal(judged.bytes, null)
})

test('a refused window is never pictured, and a stop during the last look drops the picture', async () => {
  const refused = await liveCapture(
    async () => front,
    () => false,
  )

  assert.deepEqual(refused, { bytes: null, launches: 0 })
  const controller = new AbortController()
  const stopped = await liveCapture(
    async () => {
      controller.abort()

      return front
    },
    () => true,
    controller,
  )

  assert.equal(stopped.bytes, null)
})

test('a helper started while aiming takes the picture, once, with the same checks after it', async (t) => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!

  t.after(() => Object.defineProperty(process, 'platform', platform))
  Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
  const started: { args: string[]; child: EventEmitter; stdout: PassThrough; asked: string[] }[] =
    []
  let after = { ...front }
  const capture = createLiveCapture({
    executable: '/fixture/skyberga-capture',
    launch: ((_path: string, args: string[]) => {
      const stdin = new PassThrough()
      const stdout = new PassThrough()
      const asked: string[] = []
      const child = Object.assign(new EventEmitter(), { stdin, stdout, kill() {} })

      stdin.on('data', (value) => asked.push(String(value)))
      started.push({ args, child, stdout, asked })

      return child
    }) as unknown as typeof spawn,
    look: async () => after,
    excludedWindows: () => [],
  })
  const take = () => capture(front, new AbortController().signal, () => true, bounds)
  const bounds = { x: 1, y: 1, width: 20, height: 20 }
  const finish = (index: number) => {
    started[index]!.stdout.write(Buffer.from(picture))
    started[index]!.child.emit('close', 0)
  }

  capture.ready()
  capture.ready()
  assert.deepEqual(
    started.map(({ args, asked }) => [args, asked.length]),
    [[['--ready'], 0]],
  )
  const first = take()

  assert.deepEqual(JSON.parse(started[0]!.asked[0]!).bounds, bounds)
  finish(0)
  assert.deepEqual([...((await first) ?? [])], picture)
  const second = take()

  assert.deepEqual(started[1]?.args, [])
  after = { ...front, windowId: 8 }
  finish(1)
  assert.equal(await second, null)
  capture.ready()
  started[2]!.child.emit('exit', 1)
  void take()
  assert.deepEqual(started[3]?.args, [])
  finish(3)
})
