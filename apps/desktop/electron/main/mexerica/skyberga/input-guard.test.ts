// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import type { GuardEvent, SessionSnapshot } from '../../../../../../packages/skyberga/src/v1.2.ts'

import { InputGuard, dispatchWithInputGuard } from './input-guard.ts'

const scope = { sessionId: 'live', generation: 1 }
const snapshot: SessionSnapshot = {
  ...scope,
  revision: 1,
  mode: 'act',
  jevSource: 'cloud',
  decision: { source: 'cloud', consent: false, availability: 'offline' },
  state: 'idle',
  activity: 'none',
  pauseReason: null,
  error: null,
  approval: null,
  selection: null,
  overlay: null,
}
const child = { pid: 123, exitCode: null, signalCode: null }

function fixture() {
  const pipe = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
  })
  const commands: Record<string, unknown>[] = []
  const events: GuardEvent[] = []
  const gestures: string[] = []

  pipe.stdin.on('data', (v) => commands.push(JSON.parse(String(v))))
  const guard = new InputGuard(pipe, {
    onEvent: (event) => events.push(event),
    onPointing: (gesture) => gestures.push(gesture),
  })
  const send = (payload: unknown) => pipe.stdout.write(JSON.stringify(payload) + '\n')
  const health = (tapActive: boolean, secureInput: boolean, human = false) =>
    send({ kind: 'health', tapActive, secureInput, human })
  const ack = (ok: boolean) => send({ kind: 'ack', id: commands.at(-1)?.id, ok })
  const event = (type: GuardEvent['type'], generation = 1) =>
    send({ kind: 'event', event: { ...scope, generation, type, timestamp: 5, source: 'eventTap' } })

  guard.update(snapshot)

  return { pipe, guard, commands, events, gestures, send, event, health, ack }
}

test('guard blocks until the native tap is healthy and denies dispatch after Secure Input or tap loss', async () => {
  const f = fixture()

  try {
    assert.equal(f.guard.blockingReason(), 'tapLost')
    assert.equal(await f.guard.arm(scope, child), false)
    f.health(true, false)
    const pending = f.guard.arm(scope, child)

    assert.equal(f.commands.at(-1)?.pid, 123)
    f.ack(true)
    assert.equal(await pending, true)
    f.event('secureInput')
    assert.equal(f.guard.blockingReason(), 'secureInput')
    assert.equal(await f.guard.arm(scope, child), false)
    f.health(true, false)
    f.event('tapLost')
    assert.equal(f.guard.blockingReason(), 'tapLost')
    assert.equal(await f.guard.arm(scope, child), false)
    assert.deepEqual(
      f.events.map((event) => event.type),
      ['secureInput', 'tapLost'],
    )
  } finally {
    f.guard.close()
  }
})

test('arming names the window being written in, so the person can cut that step alone', async () => {
  const f = fixture()

  try {
    f.health(true, false)
    const pending = f.guard.arm(scope, child, 7, false, { windowId: 11, appPid: 22 })
    const { op, targetWindow, targetPid } = f.commands.at(-1)!

    assert.deepEqual(
      { op, targetWindow, targetPid },
      { op: 'arm', targetWindow: 11, targetPid: 22 },
    )
    f.ack(true)
    assert.equal(await pending, true)
    const other = f.guard.arm(scope, child)

    assert.equal('targetWindow' in f.commands.at(-1)!, false)
    f.ack(true)
    await other
  } finally {
    f.guard.close()
  }
})

test('a Chrome write needs a fresh Mac guard answer for the same scope and no current lock', async () => {
  const f = fixture()
  const signal = new AbortController().signal

  try {
    const count = f.commands.length

    assert.equal(await f.guard.pageWriteCheck(scope, signal, 'win32'), false)
    assert.equal(f.commands.length, count)
    f.health(true, false)
    const ready = f.guard.pageWriteCheck(scope, signal, 'darwin')
    const { op, sessionId, generation } = f.commands.at(-1)!

    assert.deepEqual({ op, sessionId, generation }, { op: 'pageWriteCheck', ...scope })
    f.ack(true)
    assert.equal(await ready, true)
    for (const [secure, human] of [
      [true, false],
      [false, true],
    ] as const) {
      f.health(true, false)
      const checked = f.guard.pageWriteCheck(scope, signal, 'darwin')

      f.health(true, secure, human)
      f.ack(true)
      assert.equal(await checked, false)
    }
    const lost = f.guard.pageWriteCheck(scope, signal, 'darwin')

    f.pipe.emit('exit')
    assert.equal(await lost, false)
  } finally {
    f.guard.close()
  }
})

test('old events cannot revoke a new generation and gesture frames must match the current scope', () => {
  const f = fixture()

  try {
    f.guard.update({ ...snapshot, generation: 2 })
    f.health(true, false)
    f.event('tapLost')
    f.send({ kind: 'gesture', gesture: 'begin', ...scope })
    assert.deepEqual(f.events, [])
    assert.deepEqual(f.gestures, [])
    f.send({ kind: 'gesture', gesture: 'begin', ...scope, generation: 2 })
    f.send({ kind: 'gesture', gesture: 'end', ...scope, generation: 2 })
    assert.deepEqual(f.gestures, ['begin', 'end'])
  } finally {
    f.guard.close()
  }
})

test('only a press of this session, seen while a request waits, answers it', async () => {
  const f = fixture()
  const waiting = { ...snapshot, approval: { ticketId: 'ticket' } } as unknown as SessionSnapshot

  try {
    f.send({ kind: 'press', ...scope })
    f.guard.update(waiting)
    f.send({ kind: 'press', ...scope, generation: 0 })
    assert.equal(await f.guard.press.take('ticket'), false)
    f.send({ kind: 'press', ...scope })
    assert.equal(await f.guard.press.take('ticket'), true)
    f.guard.update(snapshot)
    f.send({ kind: 'press', ...scope })
    assert.equal(await f.guard.press.take('ticket'), false, 'the request has gone')
    assert.equal(f.guard.isAvailable(), true)
  } finally {
    f.guard.close()
  }
})

test('transport drop fails closed and abort before native arm acknowledgement prevents OS dispatch', async () => {
  const f = fixture()

  f.health(true, false)
  const cancel = new AbortController()
  const pending = dispatchWithInputGuard(f.guard, scope, child, cancel.signal, async () => {
    assert.fail('an aborted action reached the executor')
  })

  cancel.abort()
  f.ack(true)
  assert.equal(await pending, 'not_dispatched')
  const stopped = f.guard.interrupt()

  assert.equal(f.commands.at(-1)?.op, 'revoke')
  f.pipe.emit('exit', 1)
  assert.equal(await stopped, false)
  assert.equal(f.events.at(-1)?.source, 'watchdog')
  assert.equal(f.guard.blockingReason(), 'tapLost')
})

test('a helper still starting is waited for, and once it spoke a late answer is a fault', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout', 'setInterval'] })
  const f = fixture()
  const recovered = f.guard.recover()

  t.mock.timers.tick(5_000)
  assert.equal(f.guard.isAvailable(), true)
  f.pipe.stdout.emit(
    'data',
    JSON.stringify({ kind: 'health', tapActive: true, secureInput: false, human: false }) + '\n',
  )
  f.pipe.stdout.emit(
    'data',
    JSON.stringify({
      kind: 'ack',
      id: f.commands.find(({ op }) => op === 'recover')?.id,
      ok: true,
    }) + '\n',
  )
  assert.equal(await recovered, true)
  const late = f.guard.recover()

  t.mock.timers.tick(2_500)
  assert.equal(await late, false)
  assert.equal(f.guard.blockingReason(), 'tapLost')
})

test('the native guard learns whether the person opened the session with every scope', () => {
  const pipe = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
  })
  const commands: Record<string, unknown>[] = []
  let opened = false

  pipe.stdin.on('data', (v) => commands.push(JSON.parse(String(v))))
  const guard = new InputGuard(pipe, {
    onEvent: () => undefined,
    onPointing: () => undefined,
    personStarted: () => opened,
  })

  guard.update(snapshot)
  opened = true
  guard.update({ ...snapshot, generation: 2 })
  const scopes = commands.filter((command) => command.op === 'scope')

  assert.deepEqual(
    scopes.map((command) => command.personStarted),
    [false, true],
  )
  guard.close()
})

const onPlatform = async (platform: NodeJS.Platform, run: () => Promise<void>) => {
  const before = Object.getOwnPropertyDescriptor(process, 'platform')!

  Object.defineProperty(process, 'platform', { value: platform })
  try {
    await run()
  } finally {
    Object.defineProperty(process, 'platform', before)
  }
}

test('Live waits for a new look at the keyboard, and a password field there keeps it out', () =>
  onPlatform('darwin', async () => {
    const f = fixture()

    try {
      f.health(true, false)
      const secret = f.guard.live(true)

      assert.equal(f.commands.at(-1)?.op, 'live')
      f.health(true, true)
      f.ack(true)
      assert.equal(await secret, false)
      f.health(true, false)
      const clear = f.guard.live(true)

      f.ack(true)
      assert.equal(await clear, true)
      f.health(true, false, true)
      const clicked = f.guard.live(true)

      f.ack(true)
      assert.equal(await clicked, true, 'the click that starts Live does not keep it out')
      const refusedByHelper = f.guard.live(true)

      f.ack(false)
      assert.equal(await refusedByHelper, false)
      const silent = f.guard.live(true)

      f.guard.close()
      assert.equal(await silent, false)
    } finally {
      f.guard.close()
    }
  }))

test('only the helper of the Mac is told of Live by a command', () =>
  onPlatform('win32', async () => {
    const f = fixture()

    try {
      f.health(true, false)
      assert.equal(await f.guard.live(true), true)
      assert.ok(f.commands.every(({ op }) => op !== 'live'))
    } finally {
      f.guard.close()
    }
  }))

test('on a Mac main only says it is alive while an executor is armed', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  await onPlatform('darwin', async () => {
    const f = fixture()
    const beats = () => f.commands.filter(({ op }) => op === 'heartbeat').length

    try {
      f.health(true, false)
      t.mock.timers.tick(3_000)
      assert.equal(beats(), 0)
      const running = { ...child, exitCode: null as number | null }
      const armed = f.guard.arm(scope, running)

      f.ack(true)
      assert.equal(await armed, true)
      t.mock.timers.tick(600)
      assert.equal(beats(), 4)
      running.exitCode = 0
      t.mock.timers.tick(3_000)
      assert.equal(beats(), 4)
    } finally {
      f.guard.close()
    }
  })
})

test('the helpers that do not rest still hear from main all the time', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  await onPlatform('win32', async () => {
    const f = fixture()

    try {
      t.mock.timers.tick(600)
      assert.equal(f.commands.filter(({ op }) => op === 'heartbeat').length, 4)
    } finally {
      f.guard.close()
    }
  })
})
