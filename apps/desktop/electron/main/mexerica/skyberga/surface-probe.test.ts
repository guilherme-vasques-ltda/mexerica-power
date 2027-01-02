// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { createSurfaceProbe } from './surface-probe.ts'
import { desktopSurfaces, stepWindow } from './surface-look.ts'
import type { Sample } from './surface-look.ts'

function setup() {
  const processes: ReturnType<typeof start>[] = []
  const requests: number[] = []
  let now = 0

  function start() {
    const stdin = new PassThrough()
    const stdout = new PassThrough()
    const child = Object.assign(new EventEmitter(), {
      stdin,
      stdout,
      kill: () => stdout.end(),
      answer: (at: number, surface: unknown) =>
        stdout.write(JSON.stringify({ at, surface }) + '\n'),
    })

    stdin.on('data', (line) => requests.push(Number(String(line))))

    return child
  }

  const probe = createSurfaceProbe({
    launch() {
      const child = start()

      processes.push(child)

      return child
    },
    parse: (v) => (typeof v === 'string' ? v : null),
    now: () => now,
  })

  return {
    ...probe,
    requests,
    processes,
    advance: (ms: number) => {
      now += ms
    },
  }
}

test('a fresh direct question per check, never a cached answer, even on the same turn', async () => {
  const r = setup()

  try {
    const first = r.read()
    const child = r.processes[0]!

    child.answer(r.requests[0]!, 'first')
    assert.equal(await first, 'first')
    const next = r.read()
    const last = r.read()

    assert.equal(r.processes.length, 1)
    assert.equal(new Set(r.requests).size, 3)
    child.answer(r.requests[0]!, 'stale')
    child.answer(r.requests[2]!, null)
    child.answer(r.requests[1]!, 'second')
    assert.equal(await next, 'second')
    assert.equal(await last, null)
  } finally {
    r.close()
  }
})

test('a delayed, aborted or broken read never spills into the next window', async () => {
  const r = setup()
  const slow = r.read()

  r.advance(501)
  r.processes[0]!.answer(r.requests[0]!, 'old')
  assert.equal(await slow, null)
  const abort = new AbortController()
  const abandoned = r.read(abort.signal)

  abort.abort()
  assert.equal(await abandoned, null)
  const lost = r.read()

  r.processes.at(-1)!.emit('exit')
  assert.equal(await lost, null)
  const fresh = r.read()

  r.processes.at(-1)!.answer(r.requests.at(-1)!, 'back')
  assert.equal(await fresh, 'back')
  const stopped = r.read()

  r.close()
  assert.equal(await stopped, null)
})

test('a slow answer is not used, and the same process goes on with the next look', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = setup()

  r.hold(true, 'steps')
  const slow = r.read()

  t.mock.timers.tick(500)
  assert.equal(await slow, null)
  const next = r.read()
  const [child] = r.processes

  child!.answer(r.requests[0]!, 'late')
  child!.answer(r.requests[1]!, 'next')
  assert.equal(await next, 'next')
  t.mock.timers.tick(60_000)
  assert.equal(r.processes.length, 1)
  assert.ok(!child!.stdout.writableEnded)
  const lost = r.read()

  t.mock.timers.tick(5000)
  assert.equal(await lost, null)
  assert.ok(child!.stdout.writableEnded)
  const fresh = r.read()

  assert.equal(r.processes.length, 2)
  r.processes[1]!.answer(r.requests.at(-1)!, 'back')
  assert.equal(await fresh, 'back')
  r.close()
})

test('a look respects exclusions and both permissions even when they change in flight', async () => {
  const sample: Sample = {
    windowId: 3,
    appPid: 4,
    identity: 'doc',
    appName: 'Notes',
    bundleId: 'test.notes',
    windowTitle: 'Doc',
    category: 'ordinary',
    focused: true,
    windowFrame: { x: 1, y: 1, width: 100, height: 100 },
    startTime: '10:1',
  }

  for (const change of ['none', 'screen', 'apps', 'excluded', 'aborted']) {
    let denied = ''
    let reads = 0
    const c = new AbortController()
    const surfaces = desktopSurfaces(
      {
        surface: () => assert.fail('not the previous look'),
        probe: async () => {
          reads++

          return sample
        },
      },
      (permission) => denied !== permission,
      () => true,
      (id) => denied === 'excluded' && id === sample.windowId,
    )
    const promise = surfaces.probe(c.signal)

    denied = change
    if (denied === 'aborted') c.abort()
    assert.equal(await promise, change === 'none' ? sample : null)
    if (['screen', 'apps', 'aborted'].includes(change))
      assert.equal(await surfaces.probe(c.signal), null)
    assert.equal(reads, 1)
  }
})

test('while a crop waits the same process answers, and it goes away with the crop', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  const r = setup()

  r.hold(true)
  const first = r.read()

  r.processes[0]!.answer(r.requests[0]!, 'first')
  assert.equal(await first, 'first')
  t.mock.timers.tick(59_000)
  const later = r.read()

  assert.equal(r.processes.length, 1)
  r.processes[0]!.answer(r.requests[1]!, 'later')
  assert.equal(await later, 'later')
  r.hold(false)
  assert.ok(r.processes[0]!.stdout.writableEnded)
  r.close()
})

test('the process stays while either the crop or the steps hold it', async () => {
  const r = setup()

  r.hold(true, 'steps')
  const first = r.read()

  r.processes[0]!.answer(r.requests[0]!, 'first')
  assert.equal(await first, 'first')
  r.hold(true)
  r.hold(false)
  assert.ok(!r.processes[0]!.stdout.writableEnded)
  r.hold(false, 'steps')
  assert.ok(r.processes[0]!.stdout.writableEnded)
  r.close()
})

test('the look in front follows the same permissions as the one that holds the app', async () => {
  const sample = { windowId: 3, appPid: 4, identity: 'doc' } as Sample

  for (const acting of [true, false])
    for (const denied of ['none', 'screen', 'apps', 'excluded']) {
      const surfaces = desktopSurfaces(
        { surface: () => sample, probe: async () => sample },
        (permission) => denied !== permission,
        () => acting,
        () => denied === 'excluded',
      )

      assert.equal(
        await surfaces.lookInFront(new AbortController().signal),
        surfaces.surface(),
        `${denied} ${acting}`,
      )
    }
})

test('on Windows a background step asks the same process about its own window', async () => {
  const platform = Object.getOwnPropertyDescriptor(process, 'platform')!
  const child = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    kill: () => {},
  })
  const probe = createSurfaceProbe({ launch: () => child, parse: (v) => v as Sample })
  const grant = { mode: 'background' } as Parameters<typeof stepWindow>[0]['grant']
  const target = { appPid: 7, windowId: 9 }
  const plain = { ...target, identity: 'plain' } as Sample
  const look = () => stepWindow({ grant, target }, probe, () => plain, new AbortController().signal)

  try {
    Object.defineProperty(process, 'platform', { ...platform, value: 'win32' })
    const asked = look()

    assert.equal(String(child.stdin.read()), '1 7 9\n')
    child.stdout.write(JSON.stringify({ at: 1, surface: target }) + '\n')
    assert.deepEqual(await asked, target)
    Object.defineProperty(process, 'platform', { ...platform, value: 'darwin' })
    assert.equal(await look(), plain)
    // A browser is asked for the number of its tab too.
    plain.pages = ['https://lab.test/']
    const numbered = look()

    await new Promise(setImmediate)
    assert.equal(String(child.stdin.read()), '2 7 9\n')
    child.stdout.write(JSON.stringify({ at: 2, surface: { ...target, stepTab: 'h:1:1' } }) + '\n')
    assert.deepEqual(await numbered, { ...target, stepTab: 'h:1:1' })
    const url = 'https://lab.test/?order=2'
    const there = probe.read(undefined, undefined, { url, opened: true })

    await new Promise(setImmediate)
    assert.equal(String(child.stdin.read()), `3 at:${Buffer.from(url).toString('base64')}\n`)
    child.stdout.write(JSON.stringify({ at: 3, surface: { ...target, atAddress: true } }) + '\n')
    assert.deepEqual(await there, { ...target, atAddress: true })
  } finally {
    Object.defineProperty(process, 'platform', platform)
    probe.close()
  }
})
