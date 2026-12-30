// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { EventEmitter } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'
import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'
import type { ActionIntent, SessionSnapshot } from '../../../../../../packages/skyberga/src/v1.2.ts'
import { createActionRunner } from './action-runner.ts'
import { createAxResolver } from './ax-resolver.ts'
import { createBrowserSupervisor } from './browser-supervisor.ts'
import { AX_GEOMETRY_TTL_MS } from './geometry.ts'
import { createOverlayHost } from './overlay-host.ts'
import { SkybergaSessionController } from './session-controller.ts'

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))
const owner = { deviceId: 'desk', userId: 'user', conversationId: 'chat' }
const snapshots = Object.values(skybergaFixtures) as unknown as SessionSnapshot[]
const awaiting = snapshots.find((entry) => entry.state === 'awaiting_approval')!
const target = awaiting.overlay
const intent: ActionIntent = {
  action: 'click',
  args: { button: 'left' },
  browser: null,
  requestId: 'one',
  grant: { ...owner, sessionId: awaiting.sessionId, generation: awaiting.generation, mode: 'act' },
  target,
}
const preparing = (target: ActionIntent['target']): SessionSnapshot => ({
  ...awaiting,
  approval: null,
  state: 'acting',
  mode: 'act',
  activity: 'preparing',
  action: 'click',
  overlay: target,
  revision: awaiting.revision + 1,
})

function fixture(pointHint?: () => string | null) {
  let time = 1000
  const now = () => time
  const uptimeOffsetMs = 50_000
  const child = new EventEmitter()
  const pipe = {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
    stderr: new PassThrough(),
    exitCode: null,
    signalCode: null,
    kill: () => true,
  }

  Object.assign(child, pipe)
  const sent: Record<string, unknown>[] = []

  pipe.stdin.on('data', (data) => sent.push(JSON.parse(String(data))))
  const excluded: number[][] = []
  const overlay = createOverlayHost({
    executable: '/fixture/overlay',
    launch: () => child as ChildProcessWithoutNullStreams,
    exclusions: (ids) => excluded.push([...ids]),
    monotonicNow: now,
    pointHint,
  })
  const emit = (value: object) => pipe.stdout.write(JSON.stringify(value) + '\n')

  return {
    overlay,
    now,
    uptimeOffsetMs,
    deadline: () => now() + AX_GEOMETRY_TTL_MS,
    advance: (delta: number) => {
      time += delta
    },
    sent,
    emit,
    excluded,
    ready: (deliveryLagMs = 0) =>
      emit({ windows: [91, 92], uptimeMs: uptimeOffsetMs + now() - deliveryLagMs }),
    completed: (command: Record<string, unknown>, fields = {}) =>
      emit({
        ack: command.id,
        sessionId: command.sessionId,
        generation: command.generation,
        requestId: command.requestId,
        action: command.action,
        completed: true,
        ...fields,
      }),
    exit: () => child.emit('exit'),
    close() {
      overlay.dispose()
      pipe.stdout.end()
    },
  }
}

test('C.1 a pre-click receipt needs completion for the exact action and generation and lasts only while visual state is current', async () => {
  const f = fixture()

  try {
    f.ready()
    assert.deepEqual(f.excluded, [[91, 92]])
    f.overlay.render(awaiting, f.deadline())
    assert.equal(f.sent.at(-1)?.op, 'approval')
    f.overlay.render({ ...awaiting, revision: Math.max(0, awaiting.revision - 1) }, f.deadline())
    assert.equal(f.sent.length, 1)
    f.overlay.render(preparing(target), f.deadline())
    const abort = new AbortController()
    let resolved = false
    const receipt = f.overlay.preclick(intent, abort.signal, f.deadline()).then((value) => {
      resolved = true

      return value
    })
    const last = f.sent.at(-1)!

    assert.equal(last.op, 'preclick')
    assert.equal(last.kind, undefined)
    f.emit({ ack: last.id, visible: true })
    f.completed(last, { generation: intent.grant.generation + 1 })
    f.completed(last, { requestId: 'not-this-action' })
    await tick()
    assert.equal(resolved, false)
    f.completed(last)
    const valid = await receipt

    assert.ok(valid)
    assert.equal(valid(), true)
    f.overlay.render(
      {
        ...preparing(target),
        activity: 'dispatching',
        revision: awaiting.revision + 2,
      },
      f.deadline(),
    )
    assert.equal(valid(), true)
    f.exit()
    assert.equal(valid(), false)
    assert.deepEqual(f.excluded.at(-1), [])
  } finally {
    f.close()
  }
})

function clickRunner(f: ReturnType<typeof fixture>) {
  let observed = 0
  let prepares = 0
  let writes = 0
  const runner = createActionRunner({
    browser: createBrowserSupervisor({
      driver: () => {
        throw new Error('native click')
      },
      current: () => true,
      attachment: () => null,
      hasProfileConsent: () => false,
    }),
    current: () => true,
    admit: () => ({ kind: 'allowed' }),
    resolver: createAxResolver(async () => {
      throw new Error('local target')
    }),
    snapshot: async (request) => {
      const id = 'snap-' + String(++observed)
      const frame = request.target.bounds

      return {
        snapshot_id: id,
        observedAt: f.now(),
        pid: target.appPid,
        window_id: target.windowId,
        frontmost: true,
        surfaceIdentity: 'stable-window',
        windowFrame: frame,
        displayId: target.displayId,
        scale: target.scale,
        appName: 'Fixture',
        windowTitle: 'PayPal Checkout',
        nodes: [
          {
            index: 0,
            parent_index: null,
            depth: 0,
            frame,
            role: target.semantic.role,
            label: target.semantic.redactedLabel,
            element_token: id + ':0',
          },
        ],
      }
    },
    highlight: f.overlay.preclick,
    monotonicNow: f.now,
    prepare: async () => {
      prepares++

      return {
        child: {} as ChildProcessWithoutNullStreams,
        write: async () => {
          writes++

          return 'sent'
        },
        verify: async () => 'verified',
        discard() {},
      }
    },
  })

  return { runner, prepares: () => prepares, writes: () => writes }
}

test('C.1 a helper that dies after reporting initial visibility cannot prepare or write input', async () => {
  const f = fixture()
  const abort = new AbortController()
  const { runner, prepares, writes } = clickRunner(f)

  try {
    f.ready()
    const first = await runner.resolve(intent, abort.signal)

    assert.ok(first && 'intent' in first)
    const fresh = await runner.observe(first.intent, abort.signal)

    assert.ok(fresh)
    const state = preparing(fresh.intent.target)

    f.overlay.render(state, fresh.geometryExpiresAt)
    const firstAttempt = runner.prepareDispatch(fresh, abort.signal)
    const command = f.sent.at(-1)!

    assert.equal(command.op, 'preclick')
    f.emit({ ack: command.id, visible: true })
    const beforeExit = await firstAttempt

    assert.ok(beforeExit)
    assert.equal(prepares(), 1)
    f.exit()
    await tick()
    assert.equal(beforeExit.canWrite(), false)
    assert.equal(await beforeExit.send(), 'not_dispatched')
    assert.equal(writes(), 0)

    f.overlay.restart()
    f.ready()
    const secondAttempt = runner.prepareDispatch(fresh, abort.signal)

    f.completed(f.sent.at(-1)!)
    const prepared = await secondAttempt

    assert.ok(prepared)
    assert.equal(prepared.canWrite(), true)
    f.exit()
    assert.equal(prepared.canWrite(), false)
    assert.equal(await prepared.send(), 'not_dispatched')
    assert.equal(writes(), 0)
  } finally {
    f.close()
  }
})

function showController(f: ReturnType<typeof fixture>) {
  const { runner } = clickRunner(f)
  const controller = new SkybergaSessionController({
    resolve: runner.resolve,
    observe: runner.observe,
    enabled: () => true,
    blockingReason: () => null,
    actionGate: () => ({ kind: 'allowed' }),
    captureGate: () => ({ kind: 'policy_denied', status: 403 }),
    monotonicNow: f.now,
    dispatch: async () => {
      throw new Error('show must never write input')
    },
    show: f.overlay.show,
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop() {},
  })
  const detach = controller.subscribe(f.overlay.render)
  const show = (): ActionIntent => ({
    grant: controller.grant()!,
    requestId: 'show',
    action: 'show',
    args: {},
    browser: null,
    target,
  })

  return { controller, detach, show }
}

test('C.1 show waits for helper startup and counts only confirmed displays in the current generation', async () => {
  const f = fixture()
  const { controller, detach, show } = showController(f)

  try {
    await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
    let resolved = false
    const first = controller.run(show()).then((value) => {
      resolved = true

      return value
    })

    await tick()
    assert.equal(resolved, false)
    assert.equal(f.sent.length, 0)
    f.ready()
    const command = f.sent.at(-1)!

    assert.equal(command.op, 'show')
    await tick()
    assert.equal(resolved, false)
    f.completed(command)
    assert.equal((await first).status, 'completed')
    await tick()
    const lost = controller.run(show())

    await tick()
    const second = f.sent.at(-1)!

    assert.equal(second.op, 'show')
    f.exit()
    const failed = await lost

    assert.ok(failed.status === 'failed')
    assert.equal(failed.error, 'driver_error')
    const grant = controller.grant()!
    const stopped = await controller.command(owner, {
      type: 'stop',
      sessionId: grant.sessionId,
      generation: grant.generation,
    })

    assert.ok(stopped.ok && stopped.snapshot.state === 'stopped')
    assert.equal(stopped.snapshot.summary.shown, 1)
  } finally {
    detach()
    f.close()
  }
})

test('C.1 a show superseded while the helper starts is never replayed', async () => {
  const f = fixture()

  try {
    const request: ActionIntent = {
      ...intent,
      action: 'show',
      args: {},
      grant: { ...intent.grant, mode: 'show' },
    }
    const resolving: SessionSnapshot = {
      ...awaiting,
      approval: null,
      mode: 'show',
      state: 'observing',
      activity: 'highlighting',
    }

    f.overlay.render(resolving, f.deadline())
    const result = f.overlay.show(request, new AbortController().signal, f.deadline())

    f.overlay.render({
      ...resolving,
      generation: resolving.generation + 1,
      revision: 0,
      activity: 'resolving',
      overlay: null,
    })
    f.ready()
    assert.equal(await result, null)
    assert.equal(
      f.sent.some((command) => command.op === 'show'),
      false,
    )
  } finally {
    f.close()
  }
})

test('C.2 show drops the original AX geometry when the helper takes 1100 ms to start', async () => {
  const f = fixture()
  const { controller, detach, show } = showController(f)

  try {
    await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
    const pending = controller.run(show())

    await tick()
    assert.equal(controller.snapshot(owner)?.activity, 'highlighting')
    f.advance(1100)
    f.ready()
    const result = await pending

    assert.ok(result.status === 'failed')
    assert.equal(result.error, 'target_changed')
    assert.equal(result.uncertainExecution, false)
    assert.equal(
      f.sent.some((command) => command.op === 'show'),
      false,
    )
  } finally {
    detach()
    f.close()
  }
})

test('C.2 a 1100 ms helper boot fails a click as target_changed without preparing or writing', async () => {
  const f = fixture()
  const { runner, prepares, writes } = clickRunner(f)
  const controller = new SkybergaSessionController({
    enabled: () => true,
    blockingReason: () => null,
    actionGate: () => ({ kind: 'allowed' }),
    captureGate: () => ({ kind: 'policy_denied', status: 403 }),
    resolve: runner.resolve,
    observe: runner.observe,
    monotonicNow: f.now,
    dispatch: async (observed, signal, beforeWrite) => {
      const prepared = await runner.prepareDispatch(observed, signal)

      return prepared && (await beforeWrite(prepared.canWrite)) ? prepared.send() : 'not_dispatched'
    },
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop() {},
  })
  const detach = controller.subscribe(f.overlay.render)

  try {
    const started = await controller.command(owner, {
      type: 'start',
      conversationId: owner.conversationId,
    })

    assert.ok(started.ok)
    const acting = await controller.command(owner, {
      type: 'setMode',
      sessionId: started.snapshot.sessionId,
      generation: started.snapshot.generation,
      mode: 'act',
    })

    assert.ok(acting.ok)
    await tick()
    const { sessionId, generation } = acting.snapshot
    const pending = controller.run({ ...intent, grant: controller.grant()! })

    await tick()
    const approved = controller.snapshot(owner)

    assert.equal(approved?.state, 'awaiting_approval')
    await controller.command(owner, {
      type: 'respondApproval',
      sessionId,
      generation,
      ticketId: approved.approval.ticketId,
      decision: 'approve',
    })
    await tick()
    assert.equal(controller.snapshot(owner)?.activity, 'preparing')
    f.advance(1100)
    f.ready()
    const result = await pending

    assert.ok(result.status === 'failed')
    assert.equal(result.error, 'target_changed')
    assert.equal(result.verification, 'not_dispatched')
    assert.equal(result.uncertainExecution, false)
    assert.equal(prepares(), 0)
    assert.equal(writes(), 0)
    assert.equal(
      f.sent.some((command) => command.op === 'preclick'),
      false,
    )
  } finally {
    detach()
    f.close()
  }
})

test('C.2 a completed pre-click cannot write after its AX geometry expires during dispatch arming', async () => {
  const f = fixture()
  const { runner, prepares, writes } = clickRunner(f)
  const signal = new AbortController().signal

  try {
    f.ready()
    const first = await runner.resolve(intent, signal)

    assert.ok(first && 'intent' in first)
    const observed = await runner.observe(first.intent, signal)

    assert.ok(observed)
    f.advance(400)
    f.overlay.render(preparing(observed.intent.target), observed.geometryExpiresAt)
    const pending = runner.prepareDispatch(observed, signal)
    const command = f.sent.at(-1)!

    assert.equal(command.op, 'preclick')
    assert.equal(command.deadlineMs, f.uptimeOffsetMs + observed.geometryExpiresAt)
    f.advance(450)
    f.completed(command)
    const prepared = await pending

    assert.ok(prepared)
    assert.equal(prepares(), 1)
    assert.equal(prepared.canWrite(), true)
    f.advance(150)
    assert.equal(prepared.canWrite(), false)
    assert.equal(await prepared.send(), 'not_dispatched')
    assert.equal(writes(), 0)
  } finally {
    f.close()
  }
})

test('C.2 configureDecision does not renew or repaint expired geometry', async () => {
  const f = fixture()
  const { controller, detach, show } = showController(f)

  try {
    f.ready()
    await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
    const pending = controller.run(show())

    await tick()
    const command = f.sent.at(-1)!

    assert.equal(command.op, 'show')
    f.completed(command)
    assert.equal((await pending).status, 'completed')
    const { sessionId, generation } = controller.grant()!

    f.advance(1100)
    const result = await controller.command(owner, {
      type: 'configureDecision',
      sessionId,
      generation,
      source: 'byok',
      consent: false,
    })

    await tick()
    assert.ok(result.ok)
    assert.equal(result.snapshot.overlay, null)
    assert.equal(result.snapshot.decision.source, 'byok')
    assert.equal(f.sent.filter((item) => item.op === 'show').length, 1)
    assert.equal(f.sent.at(-1)?.op, 'hide')
  } finally {
    detach()
    f.close()
  }
})

test('one delayed ready message cannot leave every fresh mark expired', async () => {
  const f = fixture()
  const signal = new AbortController().signal

  try {
    f.ready(1200)
    const first = preparing(target)

    f.overlay.render(first, f.deadline())
    const waiting = f.overlay.preclick(intent, signal, f.deadline())
    const missed = f.sent.at(-1)!

    assert.ok(Number(missed.deadlineMs) < f.now() + f.uptimeOffsetMs)
    f.completed(missed, { completed: false, uptimeMs: f.now() + f.uptimeOffsetMs })
    assert.equal(await waiting, null)
    f.advance(1500)
    f.overlay.render({ ...first, revision: first.revision + 1 }, f.deadline())
    const next = f.overlay.preclick(intent, signal, f.deadline())
    const retry = f.sent.at(-1)!

    assert.notEqual(retry.id, missed.id)
    assert.equal(retry.deadlineMs, f.deadline() + f.uptimeOffsetMs)
    f.completed(retry)
    const receipt = await next

    assert.ok(receipt)
    assert.ok(receipt())
    f.advance(1000)
    assert.equal(receipt(), false)
  } finally {
    f.close()
  }
})

test('native annotations keep absolute deadlines across replay and an offset helper clock', () => {
  const f = fixture()

  try {
    f.ready(10)
    const bounds = { x: 20, y: 10, width: 40, height: 25 }
    const pins = ([1, 2, 3, 4, 5] as const).map((index) => ({
      pinId: 'p' + index,
      index,
      kind: 'region' as const,
      bounds,
      appName: 'Finder',
      elementLabel: '',
      capturedAt: 123,
    }))
    const snapshot: SessionSnapshot = {
      ...awaiting,
      approval: null,
      mode: 'show',
      state: 'pointing',
      activity: 'selecting',
      overlay: null,
      pins,
      dragRegion: bounds,
    }
    const timing = {
      pins: pins.map(({ pinId }) => ({ pinId, expiresAt: f.deadline() })),
      dragExpiresAt: f.now() + 200,
    }

    f.overlay.render(snapshot, undefined, timing)
    const annotations = f.sent.find((value) => value.op === 'annotations')!

    assert.deepEqual(annotations.annotations, [
      ...pins.map(({ index }) => ({ index, rect: bounds, deadlineMs: 51_990 })),
      { rect: bounds, deadlineMs: 51_190 },
    ])
    f.advance(100)
    f.ready()
    const replay = f.sent.filter((value) => value.op === 'annotations').at(-1)

    assert.deepEqual(replay?.annotations, annotations.annotations)
    f.advance(900)
    f.overlay.render(
      { ...snapshot, revision: snapshot.revision + 1, dragRegion: null },
      undefined,
      timing,
    )
    const native = f.sent.filter((value) => value.op === 'annotations').at(-1)

    assert.deepEqual(native?.annotations, [])
  } finally {
    f.close()
  }
})

test('overlay host sends ink batches, confirms inkAck and clears ink on clearInk and hide', async () => {
  const f = fixture()

  try {
    f.ready()
    const drawPromise = f.overlay.ink(
      [
        {
          op: 'arrow',
          id: 'a1',
          x1: 10,
          y1: 20,
          x2: 110,
          y2: 80,
          width: 3,
          straight: false,
          color: 'orange',
          keep: true,
          ttlMs: 6000,
        },
      ],
      '1',
    )
    const sentInk = f.sent.find((cmd) => cmd.op === 'ink')

    assert.ok(sentInk && typeof sentInk.inkId === 'number')
    f.emit({ inkAck: sentInk.inkId, ok: true, drawnIds: ['a1'], erased: 0, cleared: 0 })
    const drawRes = await drawPromise

    assert.equal(drawRes.ok, true)
    assert.deepEqual(drawRes.drawnIds, ['a1'])

    const clearPromise = f.overlay.clearInk('user')
    const sentClear = f.sent.find((cmd) => cmd.op === 'clearInk' && cmd.reason === 'user')

    assert.ok(sentClear)
    f.emit({ inkCleared: 1, reason: 'user' })
    assert.deepEqual(await clearPromise, { cleared: 1 })

    f.overlay.hide()
    assert.ok(f.sent.some((cmd) => cmd.op === 'clearInk' && cmd.reason === 'stop'))
  } finally {
    f.close()
  }
})

test('the hint goes to the helper once as pointing begins and leaves with it, and never when it is known', () => {
  for (const words of ['Click or drag', null]) {
    const f = fixture(() => words)
    const hints = () => f.sent.filter(({ op }) => op === 'hint').map(({ label }) => label)
    const at = (state: 'pointing' | 'idle', revision: number) => {
      const shot = snapshots.find((entry) => entry.state === state)!

      f.overlay.render({ ...shot, sessionId: 'hint', generation: 1, revision })
    }

    try {
      f.ready()
      at('pointing', 1)
      at('pointing', 2)
      assert.deepEqual(hints(), words ? [words] : [])
      at('idle', 3)
      at('idle', 4)
      assert.deepEqual(hints(), words ? [words, undefined] : [])
    } finally {
      f.close()
    }
  }
})
