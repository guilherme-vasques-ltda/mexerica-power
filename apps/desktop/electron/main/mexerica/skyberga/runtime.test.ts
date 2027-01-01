// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { EventEmitter, once } from 'node:events'
import { PassThrough } from 'node:stream'
import { test } from 'node:test'
import { isDeepStrictEqual } from 'node:util'
import type { ActionIntent, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.2.ts'

import { CuaInputCleanup } from '../../local-runtime/cua-input-cleanup.ts'
import { InputGuard } from './input-guard.ts'
import type { InputGuardOptions } from './input-guard.ts'
import { createSkybergaRuntime } from './runtime.ts'
import type { LivePointPaste } from './point-reply.ts'
import type { DriverResult } from './session-controller.ts'

const owner = { deviceId: 'desk', conversationId: 'chat', userId: 'member' }
const surface = {
  bundleId: 'com.apple.calculator',
  appName: 'Calculator',
  windowTitle: 'Calculator',
  windowId: 1,
  appPid: 123,
  identity: 'calculator-window-1',
  focused: true,
  category: 'ordinary' as const,
}
const bounds = { x: 0, y: 0, width: 10, height: 10 }

test('registered core binds the device grant and fences exact legacy exec after screen access', async () => {
  let grantAllowed = false
  let approved = false
  let observations = 0
  let launches = 0
  const send = () => 'sent'
  const pipe = Object.assign(new EventEmitter(), {
    stdin: new PassThrough(),
    stdout: new PassThrough(),
  })
  const push = (value: unknown) => pipe.stdout.write(JSON.stringify(value) + '\n')

  pipe.stdin.on('data', (data) => {
    const command = JSON.parse(String(data))

    if (command.id !== undefined)
      queueMicrotask(() => push({ kind: 'ack', id: command.id, ok: true }))
  })
  const options: Parameters<typeof createSkybergaRuntime>[0] = {
    enabled: () => true,
    connected: () => true,
    grantAllowed: () => grantAllowed,
    surface: () => surface,
    browserAllowed: () => false,
    hadSurfaceRead: () => false,
    consumeExecApproval: (_grant, turnId, command) => {
      if (!approved || turnId !== 'turn' || command !== 'pwd') return false
      approved = false

      return true
    },
    releaseInputOnInterrupt: () => {},
    launchGuard: (options) => {
      launches++

      return new InputGuard(pipe, options)
    },
    observe: async (intent) => {
      observations++

      return { intent, identity: 'local AX identity', geometryExpiresAt: performance.now() + 1000 }
    },
    show: async () => () => true,
    prepareDispatch: async () => assert.fail('show mode never dispatches input'),
    capturePointing: async () => null,
    confirmCrop: () => assert.fail('no crop in this test'),
  }

  assert.throws(() => createSkybergaRuntime({ ...options, enabled: () => false }), /disabled/)
  assert.equal(launches, 0)
  const runtime = createSkybergaRuntime(options)

  try {
    push({ kind: 'health', tapActive: true, secureInput: false, human: false })
    const start = await runtime.controller.command(owner, { type: 'start', conversationId: 'chat' })

    assert.ok(start.ok)
    const intent: ActionIntent = {
      action: 'show',
      requestId: 'req',
      grant: runtime.controller.grant()!,
      args: {},
      browser: null,
      target: {
        appName: surface.appName,
        redactedWindowTitle: null,
        displayId: 'display',
        windowId: 1,
        appPid: 123,
        scale: 2,
        bounds,
        snapshotId: 'ax',
        semantic: { role: 'AXButton', redactedLabel: 'Add', hierarchy: [], relativeBounds: bounds },
      },
    }
    const blocked = await runtime.submit(intent, 'turn')

    assert.ok(blocked.status === 'failed' && blocked.error === 'policy_denied')
    assert.equal(observations, 0)
    grantAllowed = true
    assert.equal((await runtime.submit(intent, 'turn')).status, 'completed')
    assert.equal(observations, 1)
    assert.ok(
      (
        await runtime.controller.command(owner, {
          type: 'setMode',
          sessionId: start.snapshot.sessionId,
          generation: start.snapshot.generation,
          mode: 'act',
        })
      ).ok,
    )
    await new Promise<void>((resolve) => setImmediate(resolve))
    const exec = {
      route: 'local_exec' as const,
      operation: 'exec' as const,
      turnId: 'turn',
      command: 'pwd',
      grant: runtime.controller.grant()!,
    }

    assert.deepEqual(runtime.dispatchLegacy(exec, send), {
      gate: { kind: 'policy_denied', status: 403 },
    })
    approved = true
    assert.deepEqual(runtime.dispatchLegacy(exec, send), {
      gate: { kind: 'allowed' },
      value: 'sent',
    })
    assert.deepEqual(runtime.dispatchLegacy(exec, send), {
      gate: { kind: 'policy_denied', status: 403 },
    })
    assert.deepEqual(
      runtime.dispatchLegacy(
        {
          route: 'full_access',
          operation: 'override',
          grant: exec.grant,
          turnId: 'turn',
          intent: 'run_script',
        },
        send,
      ),
      { gate: { kind: 'policy_denied', status: 403 } },
    )
  } finally {
    runtime.dispose()
  }
})

const tick = () => new Promise<void>((resolve) => setImmediate(resolve))

function runtimeFixture(overrides: Partial<Parameters<typeof createSkybergaRuntime>[0]> = {}) {
  const watchdogs: EventEmitter[] = []
  const runtime = createSkybergaRuntime({
    enabled: () => true,
    connected: () => true,
    grantAllowed: () => true,
    surface: () => surface,
    browserAllowed: () => false,
    hadSurfaceRead: () => false,
    consumeExecApproval: () => false,
    releaseInputOnInterrupt: () => {},
    inputCleanup: new CuaInputCleanup(),
    launchGuard: (options: InputGuardOptions) => {
      const pipe = Object.assign(new EventEmitter(), {
        stdin: new PassThrough(),
        stdout: new PassThrough(),
      })
      const push = (value: unknown) => pipe.stdout.write(JSON.stringify(value) + '\n')

      watchdogs.push(pipe)
      pipe.stdin.on('data', (data) => {
        const command = JSON.parse(String(data))

        if (command.id !== undefined)
          queueMicrotask(() => push({ kind: 'ack', id: command.id, ok: true }))
      })
      const guard = new InputGuard(pipe, options)

      queueMicrotask(() =>
        push({ kind: 'health', tapActive: true, secureInput: false, human: false }),
      )

      return guard
    },
    observe: async (intent) => ({
      intent: {
        ...intent,
        target: { ...intent.target, snapshotId: intent.target.snapshotId + '-fresh' },
      },
      identity: surface.identity,
      geometryExpiresAt: performance.now() + 1000,
      elementToken: intent.target.snapshotId + '-token',
      redactedSummary: 'Click Add',
    }),
    prepareDispatch: async () => assert.fail('unexpected input dispatch'),
    capturePointing: async () => null,
    confirmCrop: () => assert.fail('unexpected confirmed crop'),
    ...overrides,
  })
  const scope = () => {
    const current = runtime.controller.snapshot(owner)!

    return { sessionId: current.sessionId, generation: current.generation }
  }
  const command = (type: string, extra = {}) =>
    runtime.controller.command(owner, { ...scope(), type, ...extra })
  const start = () =>
    runtime.controller.command(owner, { type: 'start', conversationId: owner.conversationId })
  const intent = (action: 'show' | 'click'): ActionIntent => {
    const base = {
      requestId: 'target-request',
      grant: runtime.controller.grant()!,
      target: {
        appName: surface.appName,
        redactedWindowTitle: null,
        displayId: 'display',
        windowId: surface.windowId,
        appPid: surface.appPid,
        scale: 2,
        bounds,
        snapshotId: 'ax',
        semantic: { role: 'AXButton', redactedLabel: 'Add', hierarchy: [], relativeBounds: bounds },
      },
      browser: null,
    }

    return action === 'show'
      ? { ...base, action, args: {} }
      : { ...base, action, args: { button: 'left' } }
  }

  return { runtime, watchdogs, command, start, intent, scope }
}

test('B.1 capture and confirmation each require backend authorization for the dedicated show generation', async () => {
  let permitted = true
  let captures = 0
  let forwards = 0
  const emitted: SkybergaGrant[] = []
  let current: SkybergaGrant | null = null
  const bytes = Buffer.from([8, 6, 4])
  const f = runtimeFixture({
    generationChanged: (grant) => {
      current = grant
      if (grant) emitted.push(grant)
    },
    grantAllowed: (grant) => permitted && isDeepStrictEqual(current, grant),
    capturePointing: async (recipient, _signal, expected) => {
      captures++
      assert.equal(expected.identity, surface.identity)

      return {
        bytes,
        selection: {
          windowId: surface.windowId,
          appPid: surface.appPid,
          displayId: 'display',
          bounds,
          scale: 2,
          selectionId: 'selection',
          cropPreviewRef: 'crop-probe',
          createdAt: 10_000,
          confirmation: 'pending',
          redactionCount: 0,
          ax: null,
          recipientName: recipient.name,
        },
      }
    },
    now: () => 10_000,
    confirmCrop: () => {
      forwards++
    },
  })

  try {
    assert.ok((await f.start()).ok)
    assert.ok((await f.command('setMode', { mode: 'act' })).ok)
    await tick()
    const acting = f.runtime.controller.grant()!

    f.runtime.controller.setPointingRecipient({ id: 'real', name: 'Recipient' })
    assert.ok((await f.command('beginPointing')).ok)
    await tick()
    assert.equal(emitted.at(-1)?.mode, 'show')
    assert.notEqual(emitted.at(-1)?.generation, acting.generation)
    permitted = false
    assert.equal(await f.runtime.controller.capturePointing(), false)
    assert.equal(captures, 0)
    permitted = true
    assert.equal(await f.runtime.controller.capturePointing(), true)
    assert.equal(captures, 1)
    permitted = false
    assert.equal(
      (await f.command('confirmPointingCrop', { selectionId: 'selection', confirmed: true })).ok,
      false,
    )
    assert.equal(forwards, 0)
    assert.deepEqual([...bytes], [0, 0, 0])
    assert.equal(f.runtime.controller.snapshot(owner)?.mode, 'show')
  } finally {
    f.runtime.dispose()
  }
})

test('a crop is sent after a look at its own tab, whatever its title is by then', async () => {
  const tab = '0F0E0D0C-0B0A-4908-8706-050403020100:1'
  const named = (title: string) => ({
    ...surface,
    bundleId: 'com.apple.Safari',
    appName: 'Safari',
    identity: `page:${title}`,
    windowTitle: title,
    pages: ['https://mail.example/'],
    startTime: '100:1',
    tab,
  })

  for (const [now, sent] of [
    [named('(1) Inbox'), 1],
    [{ ...named('Other'), tab: tab.replace(/1$/, '2') }, 0],
  ] as const) {
    let front: ReturnType<typeof named> = named('Inbox')
    let forwards = 0
    const f = runtimeFixture({
      surface: () => front,
      browserPage: () => 'https://mail.example/',
      look: async () => front,
      capturePointing: async (recipient) => ({
        bytes: Uint8Array.from([1, 2, 3]),
        seen: front as never,
        selection: {
          windowId: surface.windowId,
          appPid: surface.appPid,
          displayId: 'display',
          bounds: { x: 1, y: 1, width: 100, height: 100 },
          scale: 2,
          selectionId: 'selection',
          cropPreviewRef: 'crop-probe',
          createdAt: 10_000,
          confirmation: 'pending',
          redactionCount: 0,
          ax: null,
          recipientName: recipient.name,
        },
      }),
      now: () => 10_000,
      confirmCrop: () => {
        forwards++
      },
    })

    try {
      await f.start()
      f.runtime.controller.setPointingRecipient({ id: 'real', name: 'Recipient' })
      await f.command('beginPointing')
      await tick()
      assert.equal(await f.runtime.controller.capturePointing({ seen: front }), true)
      front = now
      await f.command('confirmPointingCrop', { selectionId: 'selection', confirmed: true })
      assert.equal(forwards, sent)
    } finally {
      f.runtime.dispose()
    }
  }
})

test('B.1 the legacy boundary rejects a valid show intent wrapped in a script, override or mismatched operation', async () => {
  const f = runtimeFixture()
  const accepted: unknown[] = []
  const send = (request: unknown) => accepted.push(request)

  try {
    await f.start()
    await tick()
    const intent = f.intent('show')
    const native = {
      route: 'local_cua',
      operation: 'get_window_state',
      grant: intent.grant,
      turnId: 'turn',
      intent,
    }

    for (const bad of [
      { ...native, operation: 'run_script' },
      { ...native, operation: 'override' },
      { ...native, route: 'full_access', operation: 'override' },
      { ...native, route: 'local_browser', operation: 'get_browser_state' },
      { ...native, rawArgs: { script: 'untrusted' } },
      {
        route: 'local_exec',
        operation: 'exec',
        grant: intent.grant,
        turnId: 'turn',
        command: 'pwd',
      },
    ])
      assert.deepEqual(f.runtime.dispatchLegacy(bad, send), {
        gate: { kind: 'policy_denied', status: 403 },
      })

    assert.deepEqual(accepted, [])
    assert.deepEqual(f.runtime.dispatchLegacy(native, send), {
      gate: { kind: 'allowed' },
      value: 1,
    })
    assert.deepEqual(accepted, [native])
  } finally {
    f.runtime.dispose()
  }
})

test('B.1 watchdog death independently kills the real child and locks resume until native release succeeds', async () => {
  const child = spawn(process.execPath, ['-e', 'setInterval(() => {}, 60000)'])
  const exited = once(child, 'exit')
  let workStarted!: () => void
  const started = new Promise<void>((resolve) => {
    workStarted = resolve
  })
  let allowRelease = false
  let cleanupCalls = 0
  const f = runtimeFixture({
    releaseInputOnInterrupt: () => {
      cleanupCalls++
      assert.equal(child.signalCode, 'SIGKILL')
      if (!allowRelease) throw new Error('test release failed')
    },
    prepareDispatch: async () => ({
      child,
      discard: () => assert.fail('the driver request was already sent'),
      send: async () => {
        workStarted()

        return new Promise(() => {})
      },
    }),
  })

  try {
    await once(child, 'spawn')
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const pending = f.runtime.submit(f.intent('click'), 'turn')

    await tick()
    const approval = f.runtime.controller.snapshot(owner)

    assert.ok(approval?.state === 'awaiting_approval')
    assert.ok(
      (
        await f.command('respondApproval', {
          ticketId: approval.approval.ticketId,
          decision: 'approve',
        })
      ).ok,
    )
    await started
    f.watchdogs[0]!.emit('exit', 12)
    assert.equal((await pending).uncertainExecution, true)
    assert.deepEqual(await exited, [null, 'SIGKILL'])
    await tick()
    assert.equal(cleanupCalls, 1)
    assert.deepEqual(await f.command('resume'), { ok: false, error: 'comm_error' })
    assert.equal(cleanupCalls, 1)
    await f.runtime.controller.recoverForResume()
    assert.equal(f.watchdogs.length, 1)
    assert.equal(cleanupCalls, 2)
    const blocked = f.runtime.controller.snapshot(owner)

    assert.ok(blocked?.state === 'paused_human' && !blocked.canResume)

    allowRelease = true
    await f.runtime.controller.recoverForResume()
    assert.deepEqual(f.runtime.controller.snapshot(owner), {
      ...blocked,
      revision: blocked.revision + 1,
      canResume: true,
    })
    const resumed = await f.command('resume')

    assert.ok(resumed.ok && resumed.snapshot.state === 'idle')
    assert.equal(f.watchdogs.length, 2)
    assert.equal(cleanupCalls, 3)
  } finally {
    f.runtime.dispose()
    if (child.exitCode === null && child.signalCode === null) child.kill('SIGKILL')
    await exited
  }
})

test('Resume follows guard health and cleanup and rechecks transport before accepting a click', async (t) => {
  t.mock.timers.enable({ apis: ['setInterval'] })
  let connected = true
  const inputCleanup = new CuaInputCleanup()
  const f = runtimeFixture({ connected: () => connected, inputCleanup })
  const paused = () => {
    const current = f.runtime.controller.snapshot(owner)

    assert.ok(current?.state === 'paused_human')

    return current
  }
  const health = (human: boolean, secureInput = false) => {
    const pipe = f.watchdogs[0] as EventEmitter & { stdout: PassThrough }

    pipe.stdout.write(
      `${JSON.stringify({ kind: 'health', tapActive: true, secureInput, human })}\n`,
    )
  }

  try {
    await f.start()
    await f.command('pause')
    const waiting = paused()

    assert.equal(waiting.canResume, false)
    await tick()
    const ready = paused()

    assert.deepEqual(ready, { ...waiting, revision: waiting.revision + 1, canResume: true })
    health(true)
    const blocked = paused()

    assert.deepEqual(blocked, { ...ready, revision: ready.revision + 1, canResume: false })
    health(false, true)
    assert.deepEqual(paused(), blocked)
    health(false)
    assert.equal(paused().canResume, true)

    connected = false
    assert.deepEqual(await f.command('resume'), { ok: false, error: 'comm_error' })
    assert.equal(paused().canResume, false)
    connected = true
    t.mock.timers.tick(1000)
    assert.equal(paused().canResume, true)
    const release = inputCleanup.begin()

    assert.deepEqual(await f.command('resume'), { ok: false, error: 'comm_error' })
    assert.equal(paused().canResume, false)
    await release()
    t.mock.timers.tick(1000)
    assert.equal(paused().canResume, true)
    assert.equal(paused().generation, ready.generation)

    let releaseFails = true
    const retryRelease = inputCleanup.begin(() => {
      if (releaseFails) throw new Error('release pending')
    })

    assert.equal(await retryRelease(), false)
    f.runtime.controller.refreshResumeAvailability()
    assert.equal(paused().canResume, false)
    releaseFails = false
    t.mock.timers.tick(1000)
    await tick()
    assert.equal(inputCleanup.blocked, false)
    assert.equal(paused().canResume, true)
    assert.equal(paused().generation, ready.generation)

    f.runtime.disconnect()
    await tick()
    const offline = paused()

    assert.equal(offline.pauseReason, 'disconnected')
    assert.equal(offline.canResume, false)
    f.runtime.reconnect()
    assert.deepEqual(paused(), { ...offline, revision: offline.revision + 1, canResume: true })
    const resumed = await f.command('resume')

    assert.ok(resumed.ok && resumed.snapshot.state === 'idle')
    assert.equal('canResume' in resumed.snapshot, false)
  } finally {
    f.runtime.dispose()
  }
})

const pasteWindow = {
  windowId: surface.windowId,
  appPid: surface.appPid,
  surfaceIdentity: surface.identity,
}
const validPasteFacts = {
  currentWindow: pasteWindow,
  targetProtected: false,
  sensitiveInput: false,
  allowed: true,
}
const { sensitiveInput: _sensitiveInput, ...missingSensitiveInput } = validPasteFacts
const { targetProtected: _targetProtected, ...missingProtection } = validPasteFacts

for (const [label, refreshed, reason] of [
  ['missing Secure Input evidence', missingSensitiveInput, 'target_unavailable'],
  ['missing protected-app evidence', missingProtection, 'target_unavailable'],
  [
    'window changed',
    { ...validPasteFacts, currentWindow: { ...pasteWindow, windowId: 2 } },
    'window_changed',
  ],
  ['adapter unavailable', null, 'target_unavailable'],
  [
    'protected target',
    { ...validPasteFacts, targetProtected: true, allowed: false },
    'target_protected',
  ],
  [
    'Secure Input active',
    { ...validPasteFacts, sensitiveInput: true, allowed: false },
    'sensitive_input',
  ],
  ['permission denied', { ...validPasteFacts, allowed: false }, 'paste_not_allowed'],
  ['missing permission evidence', { ...validPasteFacts, allowed: undefined }, 'target_unavailable'],
] as const) {
  test('Point paste rechecks adapter evidence before writing: ' + label, async () => {
    let reads = 0
    let prepares = 0
    const f = runtimeFixture({
      now: () => 10_000,
      pointReplyActions: {
        copy: () => assert.fail('clipboard touched by blocked paste'),
        pasteFacts: () => (++reads === 1 ? validPasteFacts : (refreshed as LivePointPaste | null)),
        preparePaste: async () => {
          prepares++

          return () => assert.fail('blocked paste dispatched a write')
        },
      },
    })

    try {
      await f.start()
      const scope = f.scope()

      assert.equal(
        f.runtime.controller.setPointReply(
          scope,
          { id: 'reply', text: 'plain reply', createdAt: 10000, canPasteToTarget: true },
          pasteWindow,
        ),
        true,
      )
      const command = { ...scope, replyId: 'reply', action: 'paste_to_target' }

      assert.deepEqual(await f.runtime.controller.pointReply(owner, command), {
        ...command,
        ok: false,
        reason,
      })
      assert.equal(reads, 2)
      assert.equal(prepares, 1)
    } finally {
      f.runtime.dispose()
    }
  })
}

test('lazy watchdog starts once and shutdown waits for browser cleanup even while paused', async () => {
  let release!: () => void
  const interrupted = new Promise<boolean>((resolve) => {
    release = () => resolve(true)
  })
  const { runtime, watchdogs, start, command } = runtimeFixture({
    deferGuard: true,
    interruptBrowser: () => interrupted,
  })

  try {
    assert.equal(watchdogs.length, 0)
    runtime.ensureGuard()
    runtime.ensureGuard()
    assert.equal(watchdogs.length, 1)
    await start()
    await command('pause')
    let settled = false
    const shutdown = runtime.controller.shutdown().then(() => {
      settled = true
    })

    await tick()
    assert.equal(runtime.controller.grant(), null)
    assert.equal(settled, false)
    release()
    await shutdown
    assert.equal(runtime.controller.snapshot(owner)?.state, 'stopped')
  } finally {
    release()
    runtime.dispose()
  }
})

function quickFixture(
  result: unknown,
  overrides: Partial<Parameters<typeof createSkybergaRuntime>[0]> = {},
) {
  const calls = { prepared: [] as unknown[], ops: [] as Record<string, unknown>[], discarded: 0 }
  const child = {
    pid: 4242,
    exitCode: null,
    signalCode: null,
    kill: () => true,
    once: () => child,
  } as unknown as ChildProcess
  const f = runtimeFixture({
    ...overrides,
    prepareQuickInput: async (input, target) => {
      calls.prepared.push({ input, target })

      return {
        child,
        eventTag: 77,
        send: async () => result as DriverResult,
        discard: () => {
          calls.discarded++
        },
      }
    },
  })

  ;(f.watchdogs[0] as unknown as { stdin: PassThrough }).stdin.on('data', (data) => {
    for (const line of String(data).split('\n').filter(Boolean)) calls.ops.push(JSON.parse(line))
  })

  return { ...f, calls }
}

const quickTarget = {
  appPid: surface.appPid,
  windowId: surface.windowId,
  surfaceIdentity: surface.identity,
}

test("a step's key is not sent once another tab came in front", async () => {
  for (const switched of [false, true]) {
    let tab = 'helper:1:1'
    const f = quickFixture(
      {
        verification: 'unknown',
        evidence: { verified: false, via: 'pid-events', observedSummary: 'unconfirmed' },
      },
      { probe: async () => ({ ...surface, startTime: '100:0', stepTab: tab }) },
    )

    try {
      await f.start()
      await f.command('setMode', { mode: 'act' })
      await tick()
      const result = await f.runtime.quickInput(
        f.runtime.controller.grant()!,
        { action: 'live_keys', keys: 'enter' },
        {
          ...quickTarget,
          moved: (now) => {
            // The person switches while the key is being prepared.
            const gone = now !== '100:0/helper:1:1'

            if (switched) tab = 'helper:2:1'

            return gone
          },
        },
        new AbortController().signal,
      )

      assert.equal(result, switched ? 'refused' : 'sent')
    } finally {
      f.runtime.dispose()
    }
  }
})

test('a late input result cannot clear a pause or an error from another step', async () => {
  const f = runtimeFixture()
  const { controller } = f.runtime

  try {
    await f.start()
    controller.gaveUp(controller.grant()!, 'verification_failed')
    const clearPrevious = controller.clearOnNextInput()

    await f.command('pause')
    clearPrevious()
    assert.equal(controller.snapshot(owner)?.state, 'paused_human')
    await tick()
    await f.command('resume')
    controller.gaveUp(controller.grant()!, 'verification_failed')
    clearPrevious()
    assert.equal(controller.snapshot(owner)?.state, 'error')
  } finally {
    f.runtime.dispose()
  }
})

test('a sent scroll replaces the previous verification error, but a refused one does not', async () => {
  for (const sent of [false, true]) {
    const f = quickFixture(
      sent
        ? {
            verification: 'unknown',
            evidence: { verified: false, via: 'hid-events', observedSummary: 'unconfirmed' },
          }
        : 'not_dispatched',
    )
    const { controller } = f.runtime

    try {
      await f.start()
      await f.command('setMode', { mode: 'act' })
      await tick()
      const grant = controller.grant()!

      controller.gaveUp(grant, 'verification_failed')
      assert.equal(controller.snapshot(owner)?.state, 'error')
      const result = await f.runtime.quickInput(
        grant,
        { action: 'window_scroll', direction: 'down', amount: 3 },
        quickTarget,
        new AbortController().signal,
      )

      assert.equal(result, sent ? 'sent' : 'refused')
      assert.equal(controller.snapshot(owner)?.state, sent ? 'idle' : 'error')
      assert.deepEqual(controller.grant(), grant)
    } finally {
      f.runtime.dispose()
    }
  }
})

test('a click with no visible change does not revoke the next tab shortcut', async () => {
  let finishClick!: () => void
  const receipt = {
    verification: 'unknown',
    evidence: { verified: false, via: 'pid-events', observedSummary: 'unconfirmed' },
  } as const
  const executor = (pid: number) => ({
    child: { pid, exitCode: null, signalCode: null } as unknown as ChildProcess,
    eventTag: pid,
    send: async () => receipt,
    discard: () => {},
  })
  const f = runtimeFixture({
    prepareDispatch: async () => executor(5151),
    confirm: () =>
      new Promise((resolve) => {
        finishClick = () => resolve(null)
      }),
    prepareQuickInput: () => ({
      ...executor(5252),
      send: async () => {
        finishClick()
        await tick()

        return receipt
      },
    }),
  })
  const ops: string[] = []

  ;(f.watchdogs[0] as unknown as { stdin: PassThrough }).stdin.on('data', (data) => {
    const { op } = JSON.parse(String(data))

    if (op === 'arm' || op === 'disarm' || op === 'revoke') ops.push(op)
  })
  try {
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const click = f.runtime.submit(f.intent('click'), 'turn')

    await tick()
    const waiting = f.runtime.controller.snapshot(owner)

    assert.ok(waiting?.state === 'awaiting_approval')
    await f.command('respondApproval', { ticketId: waiting.approval.ticketId, decision: 'approve' })
    await tick()
    assert.equal(ops.at(-1), 'disarm')
    ops.length = 0
    const grant = f.runtime.controller.grant()!
    const close = await f.runtime.quickInput(
      grant,
      { action: 'live_keys', keys: 'cmd+w' },
      quickTarget,
      f.runtime.controller.signalFor(grant)!,
    )

    assert.equal(close, 'sent')
    assert.equal((await click).status, 'failed')
    assert.deepEqual(ops, ['arm', 'disarm'])
  } finally {
    f.runtime.dispose()
  }
})

test('a finished browser step frees the watchdog and keeps the browser open', async () => {
  const ops: Record<string, unknown>[] = []
  let discarded = 0
  const f = runtimeFixture({
    browserAllowed: () => true,
    prepareDispatch: async () => ({
      child: { pid: 5151, exitCode: null, signalCode: null } as unknown as ChildProcess,
      send: async () => 'verified' as const,
      discard: () => {
        discarded++
      },
    }),
  })

  ;(f.watchdogs[0] as unknown as { stdin: PassThrough }).stdin.on('data', (data) => {
    for (const line of String(data).split('\n').filter(Boolean)) ops.push(JSON.parse(line))
  })
  try {
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const browser = {
      target_id: 'target-1',
      tab_id: 'tab-1',
      origin: 'https://example.org',
      url: 'https://example.org/',
      mutation_allowed: true,
      profile: { authenticated: true, authorizationId: 'profile-consent' },
    }
    const step = { ...f.intent('click'), action: 'browser_click', args: {}, browser }
    const pending = f.runtime.submit(step as ActionIntent, 'turn')

    await tick()
    const waiting = f.runtime.controller.snapshot(owner)

    assert.ok(waiting?.state === 'awaiting_approval')
    await f.command('respondApproval', {
      ticketId: waiting.approval.ticketId,
      decision: 'approve',
    })
    assert.equal((await pending).status, 'completed')
    assert.deepEqual(
      ops.filter(({ op }) => op === 'arm' || op === 'disarm').map(({ op, pid }) => [op, pid]),
      [
        ['arm', 5151],
        ['disarm', 5151],
      ],
    )
    // A person's click in it holds the session, and never ends the browser itself.
    assert.equal('targetWindow' in ops.find(({ op }) => op === 'arm')!, false)
    assert.equal(discarded, 0)
  } finally {
    f.runtime.dispose()
  }
})

test('a step on the computer arms the watchdog with the window it writes in', async () => {
  // The engine that writes a cell of a spreadsheet leaves no tag in its keys.
  for (const eventTag of [78, undefined]) {
    const ops: Record<string, unknown>[] = []
    const f = runtimeFixture({
      prepareDispatch: async () => ({
        child: { pid: 5151, exitCode: null, signalCode: null } as unknown as ChildProcess,
        eventTag,
        send: async () => 'verified' as const,
        discard: () => {},
      }),
    })

    ;(f.watchdogs[0] as unknown as { stdin: PassThrough }).stdin.on('data', (data) => {
      for (const line of String(data).split('\n').filter(Boolean)) ops.push(JSON.parse(line))
    })
    try {
      await f.start()
      await f.command('setMode', { mode: 'act' })
      await tick()
      const pending = f.runtime.submit(f.intent('click'), 'turn')

      await tick()
      const waiting = f.runtime.controller.snapshot(owner)

      assert.ok(waiting?.state === 'awaiting_approval')
      await f.command('respondApproval', {
        ticketId: waiting.approval.ticketId,
        decision: 'approve',
      })
      assert.equal((await pending).status, 'completed')
      const arm = ops.find(({ op }) => op === 'arm')

      assert.equal(arm?.eventTag, eventTag)
      assert.equal(arm?.targetWindow, surface.windowId)
      assert.equal(arm?.targetPid, surface.appPid)
    } finally {
      f.runtime.dispose()
    }
  }
})

for (const change of ['none', 'pause', 'window', 'monitor', 'expired']) {
  test(`an armed click checks the window twice without blocking the guard: ${change}`, async () => {
    let armed = false
    let reads = 0
    let blocking = 0
    let writes = 0
    let now = Date.now()
    const child = Object.assign(new EventEmitter(), {
      pid: 5151,
      exitCode: null,
      signalCode: null,
      kill: (): boolean => child.emit('exit'),
    })
    const f = runtimeFixture({
      now: () => now,
      surface: () => {
        if (armed) blocking++

        return surface
      },
      probe: async () => {
        if (!armed) return surface
        reads++
        await tick()
        if (reads === 2) {
          if (change === 'pause') await f.command('pause')
          if (change === 'monitor') f.watchdogs[0]!.emit('exit')
          if (change === 'expired') now += 60_000
          if (change === 'window') return { ...surface, windowId: surface.windowId + 1 }
        }

        return surface
      },
      prepareDispatch: async () => ({
        child: child as unknown as ChildProcess,
        eventTag: 78,
        send: async () => {
          writes++

          return 'verified' as const
        },
        discard: () => {},
      }),
    })
    const pipe = f.watchdogs[0] as unknown as { stdin: PassThrough }

    pipe.stdin.on('data', (data) => {
      const { op } = JSON.parse(String(data))

      if (op === 'arm') armed = true
      if (op === 'disarm' || op === 'revoke') armed = false
    })
    try {
      await f.start()
      await f.command('setMode', { mode: 'act' })
      await tick()
      const pending = f.runtime.submit(f.intent('click'), 'turn')

      await tick()
      const waiting = f.runtime.controller.snapshot(owner)

      assert.ok(waiting?.state === 'awaiting_approval')
      await f.command('respondApproval', {
        ticketId: waiting.approval.ticketId,
        decision: 'approve',
      })
      const result = await pending

      assert.equal(reads, 2)
      assert.equal(blocking, 0)
      assert.equal(writes, change === 'none' ? 1 : 0)
      assert.equal(result.status === 'completed', change === 'none')
      if (change === 'pause' || change === 'monitor')
        assert.equal(f.runtime.controller.snapshot(owner)?.state, 'paused_human')
    } finally {
      f.runtime.dispose()
    }
  })
}

test('Quick keys arm the watchdog for the executor tag, send once and disarm', async () => {
  const f = quickFixture({
    verification: 'unknown',
    evidence: { verified: false, via: 'pid-events', observedSummary: 'unconfirmed' },
  })

  try {
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const outcome = await f.runtime.quickInput(
      f.runtime.controller.grant()!,
      { action: 'keys', keys: 'ctrl+tab' },
      quickTarget,
      new AbortController().signal,
    )

    assert.equal(outcome, 'sent')
    assert.deepEqual(f.calls.prepared, [
      { input: { action: 'keys', keys: 'ctrl+tab' }, target: quickTarget },
    ])
    const arm = f.calls.ops.find((op) => op.op === 'arm')

    assert.equal(arm?.eventTag, 77)
    assert.equal(arm?.pid, 4242)
    assert.equal(arm?.protectedPaste, true)
    assert.equal(arm?.targetWindow, quickTarget.windowId)
    assert.equal(arm?.targetPid, quickTarget.appPid)
    assert.equal(f.calls.ops.find((op) => op.op === 'disarm')?.eventTag, 77)
    assert.equal(f.calls.discarded, 1)
  } finally {
    f.runtime.dispose()
  }
})

test('an action left to the person does not reach the executor as a shortcut', async () => {
  const sample = {
    ...surface,
    bundleId: 'com.google.Chrome',
    appName: 'Chrome',
    pages: ['https://example.test/', 'http://localhost:8888/'],
    pageTakesExecution: true,
  }
  const f = quickFixture('not_dispatched', {
    surface: () => sample,
    probe: async () => sample,
    browserPage: () => sample.pages[0]!,
  })

  try {
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const grant = f.runtime.controller.grant()!

    for (const input of [
      { action: 'keys', keys: 'cmd+z' },
      { action: 'live_keys', keys: 'shift+return' },
      { action: 'menu', menu: 'Editar > Colar' },
    ] as const)
      assert.equal(
        await f.runtime.quickInput(grant, input, quickTarget, new AbortController().signal),
        'refused',
      )
    assert.deepEqual(f.calls.prepared, [])
  } finally {
    f.runtime.dispose()
  }
})

test('a key is refused while the person is in the window, also when they come while it is prepared', async () => {
  const f = quickFixture({
    verification: 'unknown',
    evidence: { verified: false, via: 'pid-events', observedSummary: 'unconfirmed' },
  })

  try {
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const { controller } = f.runtime
    const grant = controller.grant()!
    const send = () =>
      f.runtime.quickInput(
        grant,
        { action: 'keys', keys: 'ctrl+tab' },
        quickTarget,
        new AbortController().signal,
      )
    const pending = send()

    while (!f.calls.prepared.length) await Promise.resolve()
    controller.sharedInput.touch()
    assert.equal(await pending, 'refused')
    assert.equal(f.calls.prepared.length, 1)
    assert.equal(f.calls.discarded, 1)
    assert.equal(await send(), 'refused')
    assert.equal(f.calls.prepared.length, 1)
  } finally {
    f.runtime.dispose()
  }
})

test('Quick input refuses keys outside the closed list, text input, bad scroll amounts and Show me mode before preparing', async () => {
  const f = quickFixture('not_dispatched')

  try {
    await f.start()
    const show = f.runtime.controller.grant()!
    const signal = new AbortController().signal

    assert.equal(
      await f.runtime.quickInput(show, { action: 'keys', keys: 'cmd+f' }, quickTarget, signal),
      'refused',
    )
    await f.command('setMode', { mode: 'act' })
    await tick()
    const act = f.runtime.controller.grant()!

    for (const keys of ['cmd+q', 'cmd+w', 'delete', 'return', 'cmd+backspace']) {
      const input = { action: 'keys', keys } as unknown as Parameters<
        typeof f.runtime.quickInput
      >[1]

      assert.equal(await f.runtime.quickInput(act, input, quickTarget, signal), 'refused', keys)
    }
    for (const action of ['paste', 'type_text']) {
      const input = { action, text: 'fatura' } as unknown as Parameters<
        typeof f.runtime.quickInput
      >[1]

      assert.equal(await f.runtime.quickInput(act, input, quickTarget, signal), 'refused', action)
    }
    const chosen = { at: 0, length: 3, whole: 'a'.repeat(64) }

    for (const wrong of [
      { text: 'a'.repeat(4097), chosen },
      { text: '', chosen: { ...chosen, length: 0 } },
      { text: 'a', chosen: { ...chosen, at: -1 } },
      { text: 'a', chosen: { ...chosen, whole: 'x' } },
    ])
      assert.equal(
        await f.runtime.quickInput(act, { action: 'put_back', ...wrong }, quickTarget, signal),
        'refused',
      )
    assert.equal(
      await f.runtime.quickInput(
        show,
        { action: 'put_back', text: 'a', chosen },
        quickTarget,
        signal,
      ),
      'refused',
    )
    for (const amount of [0, 11, 2.5]) {
      assert.equal(
        await f.runtime.quickInput(
          act,
          { action: 'window_scroll', direction: 'down', amount },
          quickTarget,
          signal,
        ),
        'refused',
      )
    }
    assert.equal(
      await f.runtime.quickInput(show, { action: 'keys', keys: 'cmd+f' }, quickTarget, signal),
      'refused',
    )
    assert.deepEqual(f.calls.prepared, [])
    assert.equal(
      f.calls.ops.some((op) => op.op === 'arm'),
      false,
    )
  } finally {
    f.runtime.dispose()
  }
})

test('Live keys pass the broad list under the same watchdog, and lock or logout combos never prepare', async () => {
  const f = quickFixture({
    verification: 'unknown',
    evidence: { verified: false, via: 'pid-events', observedSummary: 'unconfirmed' },
  })

  try {
    await f.start()
    const show = f.runtime.controller.grant()!
    const signal = new AbortController().signal

    assert.equal(
      await f.runtime.quickInput(
        show,
        { action: 'live_keys', keys: 'return' },
        quickTarget,
        signal,
      ),
      'refused',
    )
    await f.command('setMode', { mode: 'act' })
    await tick()
    const act = f.runtime.controller.grant()!

    for (const keys of ['ctrl+cmd+q', 'cmd+shift+q', 'cmd+opt+escape', 'cmd+Q', 'power'])
      assert.equal(
        await f.runtime.quickInput(act, { action: 'live_keys', keys }, quickTarget, signal),
        'refused',
        keys,
      )
    assert.deepEqual(f.calls.prepared, [])
    assert.equal(
      await f.runtime.quickInput(act, { action: 'live_keys', keys: 'cmd+v' }, quickTarget, signal),
      'sent',
    )
    assert.deepEqual(f.calls.prepared, [
      { input: { action: 'live_keys', keys: 'cmd+v' }, target: quickTarget },
    ])
    assert.equal(f.calls.ops.find((op) => op.op === 'arm')?.eventTag, 77)
    assert.equal(f.calls.ops.find((op) => op.op === 'disarm')?.eventTag, 77)
  } finally {
    f.runtime.dispose()
  }
})

test('Quick input looks without holding the app, and any look that finds another window stops it', async () => {
  const sent = {
    verification: 'unknown',
    evidence: { verified: false, via: 'pid-events', observedSummary: 'unconfirmed' },
  }

  for (const changesAt of [0, 1, 2, 3]) {
    for (const other of [null, { ...surface, bundleId: 'com.1password.1password' }]) {
      let looks = 0
      const f = quickFixture(sent, {
        probe: async () => (++looks === changesAt ? other : surface),
      })

      try {
        await f.start()
        await f.command('setMode', { mode: 'act' })
        await tick()
        const outcome = await f.runtime.quickInput(
          f.runtime.controller.grant()!,
          { action: 'window_scroll', direction: 'down', amount: 3 },
          quickTarget,
          new AbortController().signal,
        )

        assert.equal(outcome, changesAt ? 'refused' : 'sent')
        assert.equal(looks, changesAt || 3)
        assert.equal(f.calls.prepared.length, changesAt === 1 ? 0 : 1)
        assert.equal(f.calls.discarded, changesAt === 1 ? 0 : 1)
      } finally {
        f.runtime.dispose()
      }
    }
  }
})

test('Live keys spelling a refused command stop at the runtime, before anything is prepared', async () => {
  const f = quickFixture({
    verification: 'unknown',
    evidence: { verified: false, via: 'pid-events', observedSummary: 'unconfirmed' },
  })

  try {
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const act = f.runtime.controller.grant()!
    const send = (keys: string) =>
      f.runtime.quickInput(
        act,
        { action: 'live_keys', keys },
        quickTarget,
        new AbortController().signal,
      )

    for (const keys of ['s', 'u', 'd']) assert.equal(await send(keys), 'sent', keys)
    assert.equal(f.runtime.checkKey(act, 'o', quickTarget).kind, 'policy_denied')
    assert.equal(await send('o'), 'refused')
    assert.equal(f.calls.prepared.length, 3)
  } finally {
    f.runtime.dispose()
  }
})

test('Quick input with an uncertain executor outcome interrupts the driver instead of disarming', async () => {
  const f = quickFixture('unknown')

  try {
    await f.start()
    await f.command('setMode', { mode: 'act' })
    await tick()
    const outcome = await f.runtime.quickInput(
      f.runtime.controller.grant()!,
      { action: 'window_scroll', direction: 'down', amount: 3 },
      quickTarget,
      new AbortController().signal,
    )

    assert.equal(outcome, 'unknown')
    assert.ok(f.calls.ops.some((op) => op.op === 'revoke'))
    assert.equal(
      f.calls.ops.some((op) => op.op === 'disarm'),
      false,
    )
  } finally {
    f.runtime.dispose()
  }
})

test('Live sight admits the window in front without admitting any action on it', async () => {
  const f = runtimeFixture({ surface: () => null, sightSurface: () => surface })

  try {
    assert.ok((await f.start()).ok)
    await tick()
    const grant = f.runtime.controller.grant()!

    assert.equal(f.runtime.checkSight(grant).kind, 'allowed')
    assert.notEqual(f.runtime.checkCapture(grant).kind, 'allowed')
    assert.notEqual(f.runtime.checkAction(f.intent('show')).kind, 'allowed')
  } finally {
    f.runtime.dispose()
  }
})

test('Live sight judges the window it is given, without looking again', async () => {
  let looks = 0
  const f = runtimeFixture({
    sightSurface: () => {
      looks++

      return surface
    },
  })

  try {
    assert.ok((await f.start()).ok)
    await tick()
    const grant = f.runtime.controller.grant()!

    looks = 0
    assert.equal(f.runtime.checkSight(grant, surface).kind, 'allowed')
    assert.equal(
      f.runtime.checkSight(grant, { ...surface, category: 'finance' }).kind,
      'policy_denied',
    )
    assert.equal(f.runtime.checkSight(grant, null).kind, 'comm_error')
    assert.equal(looks, 0)
  } finally {
    f.runtime.dispose()
  }
})

test('without its own sight surface, Live sees exactly what acting may see', async () => {
  const f = runtimeFixture({ surface: () => null })

  try {
    assert.ok((await f.start()).ok)
    await tick()
    const grant = f.runtime.controller.grant()!

    assert.equal(f.runtime.checkSight(grant).kind, f.runtime.checkCapture(grant).kind)
  } finally {
    f.runtime.dispose()
  }
})

test('with no window in front only opening is admitted, and the apps switch still refuses it', async () => {
  let apps = true
  const f = runtimeFixture({ surface: () => null, openAllowed: () => apps })

  try {
    assert.ok((await f.start()).ok)
    await tick()
    const grant = f.runtime.controller.grant()!

    assert.equal(f.runtime.checkOpen(grant).kind, 'allowed')
    assert.notEqual(f.runtime.checkCapture(grant).kind, 'allowed')
    apps = false
    assert.equal(f.runtime.checkOpen(grant).kind, 'policy_denied')
  } finally {
    f.runtime.dispose()
  }
})

test('Live sight is blocked by a lost connection, a held grant or an input cleanup, never by the apps switch', async () => {
  let online = true
  let allowed = true
  const inputCleanup = new CuaInputCleanup()
  const f = runtimeFixture({
    surface: () => null,
    sightSurface: () => surface,
    connected: () => online,
    grantAllowed: () => allowed,
    inputCleanup,
  })

  try {
    assert.ok((await f.start()).ok)
    await tick()
    const grant = f.runtime.controller.grant()!

    assert.equal(f.runtime.sightBlocked(grant), false)
    online = false
    assert.equal(f.runtime.sightBlocked(grant), true)
    online = true
    allowed = false
    assert.equal(f.runtime.sightBlocked(grant), true)
    allowed = true
    inputCleanup.begin()
    assert.equal(inputCleanup.blocked, true)
    assert.equal(f.runtime.sightBlocked(grant), true)
  } finally {
    f.runtime.dispose()
  }
})
