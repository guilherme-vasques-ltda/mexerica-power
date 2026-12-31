// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'

import type { ActionIntent, OverlayTarget } from '../../../../../../packages/skyberga/src/v1.3.ts'

import { createActionRunner } from './action-runner.ts'
import { createAxResolver } from './ax-resolver.ts'
import { placeOf } from './window-view.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import { SkybergaSessionController } from './session-controller.ts'
import type { SessionDependencies } from './session-controller.ts'

const owner = { deviceId: 'desk', userId: 'user', conversationId: 'chat' }
const frame = { x: 0, y: 0, width: 800, height: 600 }
const target: OverlayTarget = {
  windowId: 1,
  appPid: 2,
  displayId: 'display',
  bounds: frame,
  scale: 2,
  snapshotId: 'initial',
  appName: 'Notes',
  redactedWindowTitle: null,
  semantic: {
    role: 'AXButton',
    redactedLabel: 'Send',
    hierarchy: [],
    relativeBounds: { x: 0, y: 0, width: 1, height: 1 },
  },
}
const unconfirmed = {
  verification: 'unknown',
  evidence: { verified: false, via: 'ax-press', observedSummary: 'no_change' },
} as const

async function rig(overrides: Partial<SessionDependencies> = {}) {
  let seq = 0
  const controller = new SkybergaSessionController({
    enabled: () => true,
    show: async () => () => true,
    blockingReason: () => null,
    captureGate: () => ({
      kind: 'allowed',
      surface: { windowId: target.windowId, appPid: target.appPid, identity: 'window' },
    }),
    actionGate: () => ({ kind: 'allowed' }),
    observe: async (intent) => ({
      intent: { ...intent, target: { ...intent.target, snapshotId: 'snap-' + String(++seq) } },
      elementToken: 'token-' + String(seq),
      identity: 'window and control',
      geometryExpiresAt: performance.now() + 1000,
      redactedSummary: 'Click Send in Notes',
      lock: null,
    }),
    dispatch: async (_observation, _signal, beforeWrite) =>
      (await beforeWrite()) ? 'verified' : 'not_dispatched',
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop: () => {},
    startMode: () => 'act',
    ...overrides,
  })

  await controller.command(owner, { type: 'start', conversationId: owner.conversationId })
  const click = (requestId: string, place?: string, retried = false) =>
    controller.run(
      {
        requestId,
        action: 'click',
        grant: controller.grant()!,
        target,
        args: { button: 'left' },
        browser: null,
      } satisfies ActionIntent,
      { place, retried },
    )

  return { controller, click, state: () => controller.snapshot(owner)?.state }
}

test('stop invalidates an in-flight check before any dispatch, even if it later says yes', async () => {
  for (const which of [1, 2, 3]) {
    let calls = 0
    let writes = 0
    let enter!: (signal: AbortSignal) => void
    let release!: () => void
    const inside = new Promise<AbortSignal>((resolve) => {
      enter = resolve
    })
    const later = new Promise<void>((resolve) => {
      release = resolve
    })
    const r = await rig({
      reviewAction: async (_intent, signal) => {
        if (++calls === which) {
          enter(signal)
          await later
        }

        return { kind: 'allowed' }
      },
      dispatch: async () => {
        writes++

        return 'verified'
      },
    })
    const action = r.click('stop')
    const signal = await inside

    await r.controller.shutdown()
    assert.equal(signal.aborted, true)
    release()
    assert.notEqual((await action).status, 'completed')
    assert.equal(writes, 0)
  }
})

test('20 of 20 clicks go out when none of them can be confirmed', async () => {
  let sent = 0
  const r = await rig({
    dispatch: async (_observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent++

      return unconfirmed
    },
  })
  const grant = r.controller.grant()

  for (let n = 0; n < 20; n++) {
    const result = await r.click('click-' + String(n))

    assert.equal(result.status, 'failed')
    assert.equal(result.error, 'verification_failed')
    assert.equal(result.uncertainExecution, true, 'a click nobody confirmed is never called done')
  }
  assert.equal(sent, 20)
  assert.deepEqual(r.controller.grant(), grant, 'the session stays the same')
})

test('a control that is not found does not stop the next one', async () => {
  let missing = true
  const r = await rig()
  const resolved = await rig({
    resolve: async (intent) => {
      if (missing) return null

      return {
        intent: { ...intent, target: { ...intent.target, snapshotId: 'found' } },
        elementToken: 'token',
        identity: 'window and control',
        geometryExpiresAt: performance.now() + 1000,
        redactedSummary: 'Click Send in Notes',
        lock: null,
      }
    },
  })
  const failed = await resolved.click('missing')

  assert.ok(failed.status === 'failed')
  assert.equal(failed.error, 'target_changed')
  assert.equal(failed.uncertainExecution, false)
  assert.equal(resolved.state(), 'idle', 'who asked looks again; the panel shows no error')
  missing = false
  assert.equal((await resolved.click('present')).status, 'completed')
  assert.equal(resolved.state(), 'idle')
  assert.equal((await r.click('plain')).status, 'completed')
})

test('a window that cannot be read while its page changes is an error only when nobody tries again', async () => {
  for (const retried of [true, false]) {
    let changing = true
    const r = await rig({
      reviewAction: async () => (changing ? { kind: 'comm_error' } : { kind: 'allowed' }),
    })
    const states: (string | undefined)[] = []

    r.controller.subscribe(({ state }) => void states.push(state))
    const first = await r.click('first', undefined, retried)

    assert.equal(first.status === 'failed' && first.error, 'comm_error')
    assert.equal(first.uncertainExecution, false)
    assert.equal(states.includes('error'), !retried)
    changing = false
    assert.equal((await r.click('again', undefined, retried)).status, 'completed')
  }
})

test('steps waiting behind a failure do not run on a screen they were not planned for', async () => {
  let release!: () => void
  let sent = 0
  const held = new Promise<void>((resolve) => {
    release = resolve
  })
  const r = await rig({
    dispatch: async (_observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent++
      await held

      return unconfirmed
    },
  })
  const first = r.click('first')
  const second = r.click('second')

  release()
  assert.equal((await first).status, 'failed')
  assert.notEqual((await second).status, 'completed')
  assert.equal(sent, 1)
})

test('an executor that cannot be released pauses the session instead of letting another step out', async () => {
  let sent = 0
  const r = await rig({
    settle: async () => false,
    dispatch: async (_observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent++

      return 'unknown'
    },
  })

  assert.equal((await r.click('first')).uncertainExecution, true)
  assert.equal(r.state(), 'paused_human')
  assert.equal((await r.click('second')).status, 'failed')
  assert.equal(sent, 1)
})

test('a slow executor that is released lets the next step out', async () => {
  const order: string[] = []
  const r = await rig({
    settle: async () => {
      order.push('settled')

      return true
    },
    dispatch: async (_observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      order.push('sent')

      return order.length === 1 ? 'unknown' : 'verified'
    },
  })

  await r.click('first')
  assert.equal((await r.click('second')).status, 'completed')
  assert.deepEqual(order, ['sent', 'settled', 'sent'])
})

/** Reads take as long as a slow app needs. The first one may end already too old to act on. */
async function slowClick(options: {
  agesMs: number[]
  mark?: boolean
  similar?: boolean
  frontTitle?: string
  checks?: Partial<
    Pick<
      Parameters<typeof createActionRunner>[0],
      'admit' | 'review' | 'monotonicNow' | 'front' | 'look'
    >
  >
}) {
  let reads = 0
  let writes = 0
  const monotonicNow = options.checks?.monotonicNow ?? (() => performance.now())
  const windowAt = (id: string): AxSnapshot => ({
    snapshot_id: id,
    observedAt: monotonicNow() - (options.agesMs[reads - 1] ?? 0),
    pid: target.appPid,
    window_id: target.windowId,
    frontmost: true,
    surfaceIdentity: 'window',
    windowFrame: frame,
    displayId: target.displayId,
    scale: target.scale,
    appName: target.appName,
    windowTitle: 'Notes',
    nodes: [
      {
        index: 1,
        parent_index: null,
        depth: 0,
        role: 'AXButton',
        label: 'Send',
        frame: { x: 10, y: 10, width: 60, height: 20 },
        element_token: id + ':1',
      },
    ],
  })
  const runner = createActionRunner({
    browser: {} as never,
    current: () => true,
    front: () => ({ windowId: target.windowId, windowTitle: options.frontTitle ?? 'Notes' }),
    admit: () => ({ kind: 'allowed' }),
    ...options.checks,
    resolver: createAxResolver(async () => assert.fail('one local match is enough')),
    snapshot: async () => windowAt('read-' + String(++reads)),
    highlight: async () => (options.mark === false ? null : new Promise(() => {})),
    prepare: async () => ({
      child: {} as ChildProcessWithoutNullStreams,
      write: async () => {
        writes++

        return 'sent'
      },
      verify: async () => 'verified',
      discard() {},
    }),
  })
  const r = await rig({
    resolve: runner.resolve,
    observe: runner.observe,
    monotonicNow,
    dispatch: async (observed, signal, beforeWrite) => {
      const prepared = await runner.prepareDispatch(observed, signal)

      return prepared && (await beforeWrite(prepared.canWrite)) ? prepared.send() : 'not_dispatched'
    },
  })

  return {
    result: await r.click('slow', placeOf(windowAt('first'))),
    reads: () => reads,
    writes: () => writes,
  }
}

/** A look that starts a helper takes this long on a hosted Mac, and the running one far less. */
const STARTED_LOOK_MS = 135

test('a position with little time left is written when the title check asks the running helper', async () => {
  let clock = 10_000
  let checking = false
  const notes = { windowId: target.windowId, windowTitle: 'Notes' }
  const startedLook = () => {
    clock += STARTED_LOOK_MS
  }
  const { result, writes } = await slowClick({
    agesMs: [800],
    checks: {
      monotonicNow: () => clock,
      front: () => {
        checking = true
        startedLook()

        return notes
      },
      look: async () => {
        checking = true

        return notes
      },
      // The direct permission right after the title check always starts a helper of its own.
      admit: () => {
        if (checking) startedLook()

        return { kind: 'allowed' }
      },
    },
  })

  assert.equal(result.status, 'completed')
  assert.equal(writes(), 1)
})

test('the last title check asks the running helper, and a changed window stops the write', async () => {
  const { result, writes } = await slowClick({
    agesMs: [0],
    checks: {
      front: () => ({ windowId: target.windowId, windowTitle: 'Notes' }),
      look: async () => ({ windowId: target.windowId, windowTitle: 'Another document' }),
    },
  })

  assert.equal(result.status, 'failed')
  assert.equal(writes(), 0)
})

test('the last title check compares the front window with the one observed, not a later look', async () => {
  for (const frontTitle of ['Notes', 'Another document']) {
    const { result, writes } = await slowClick({ agesMs: [900, 0], frontTitle })

    assert.equal(result.status, frontTitle === 'Notes' ? 'completed' : 'failed')
    assert.equal(writes(), frontTitle === 'Notes' ? 1 : 0)
  }
})

test('a change in the same window during the last guard check stops the send', async () => {
  let checking = false
  let unchanged = true
  let writes = 0
  const r = await rig({
    observe: async (intent) => ({
      intent: { ...intent, target: { ...intent.target, snapshotId: 'new' } },
      identity: 'window and control',
      geometryExpiresAt: performance.now() + 1000,
      redactedSummary: 'Click Send in Notes',
      lock: null,
      place: () => 'original',
      still: () => unchanged,
    }),
    reviewAction: async () => {
      if (checking) unchanged = false

      return { kind: 'allowed' }
    },
    dispatch: async (_observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      writes++

      return 'verified'
    },
  })

  r.controller.subscribe(({ activity }) => {
    if (activity === 'dispatching') checking = true
  })
  const result = await r.click('send', 'original')

  assert.equal(unchanged, false)
  assert.equal(result.status, 'failed')
  assert.equal(result.error, 'target_changed')
  assert.equal(result.uncertainExecution, false)
  assert.equal(writes, 0)
})

test('slow launches do not consume the whole photo, and the final permission is still fresh', async () => {
  for (const last of ['allowed', 'comm_error'] as const) {
    let time = performance.now()
    let direct = 0
    let questions = 0
    const { result, writes } = await slowClick({
      agesMs: [350],
      checks: {
        monotonicNow: () => time,
        admit: () => {
          direct++
          time += 145

          return { kind: last }
        },
        review: async () => {
          questions++
          time += 5

          return { kind: 'allowed' }
        },
      },
    })

    assert.equal(result.status, last === 'allowed' ? 'completed' : 'failed')
    assert.equal(writes(), last === 'allowed' ? 1 : 0)
    assert.ok(questions >= 4)
    assert.ok(direct >= 1)
  }
})

test('a click does not wait for its mark on the screen', async () => {
  const { result, writes } = await slowClick({ agesMs: [] })

  assert.equal(result.status, 'completed')
  assert.equal(writes(), 1)
})

test('a click whose mark cannot be drawn does not go out', async () => {
  const { result, writes } = await slowClick({ agesMs: [], mark: false })

  assert.equal(result.status, 'failed')
  assert.equal(writes(), 0)
})

test('a read too old to act on is read again and matched, not cancelled', async () => {
  const { result, reads, writes } = await slowClick({ agesMs: [900] })

  assert.equal(result.status, 'completed')
  assert.equal(writes(), 1)
  assert.ok(reads() >= 2)
})

test('an app that never answers in time ends the step without a click', async () => {
  const { result, writes } = await slowClick({ agesMs: Array.from({ length: 9 }, () => 900) })

  assert.equal(result.status, 'failed')
  assert.equal(writes(), 0)
})

/** A click the executor could not confirm, on a window that shows `labels` one read after another. */
async function uncertainClick(options: {
  labels: string[]
  action?: 'click' | 'type_text'
  frontAfter?: number
}) {
  let reads = 0
  let sent = 0
  const label = () => options.labels[Math.min(reads, options.labels.length) - 1] ?? ''
  const runner = createActionRunner({
    browser: {} as never,
    current: () => true,
    admit: () => ({ kind: 'allowed' }),
    resolver: createAxResolver(async () => assert.fail('one local match is enough')),
    front: () => ({ windowId: (sent && options.frontAfter) || target.windowId }),
    snapshot: async () => {
      const id = 'read-' + String(++reads)
      const node = (index: number, role: string, text: string) => ({
        index,
        parent_index: null,
        depth: 0,
        role,
        label: text,
        frame: { x: 10, y: 10 + index * 40, width: 60, height: 20 },
        element_token: id + ':' + String(index),
      })

      return {
        snapshot_id: id,
        observedAt: performance.now(),
        pid: target.appPid,
        window_id: target.windowId,
        frontmost: true,
        surfaceIdentity: 'window',
        windowFrame: frame,
        displayId: target.displayId,
        scale: target.scale,
        appName: target.appName,
        windowTitle: 'Notes',
        nodes: [node(1, 'AXButton', 'Send'), node(2, 'AXStaticText', label())],
      } satisfies AxSnapshot
    },
    highlight: async () => () => true,
    describeSensitiveAction: () => 'Type in Notes',
    prepare: async () => ({
      child: {} as ChildProcessWithoutNullStreams,
      write: async () => {
        sent++
      },
      verify: async () => unconfirmed,
      discard() {},
    }),
  })
  const r = await rig({
    resolve: runner.resolve,
    observe: runner.observe,
    confirm: runner.confirm,
    dispatch: async (observed, signal, beforeWrite) => {
      const prepared = await runner.prepareDispatch(observed, signal)

      return prepared && (await beforeWrite(prepared.canWrite)) ? prepared.send() : 'not_dispatched'
    },
  })
  const result =
    options.action === 'type_text'
      ? await r.controller.run({
          requestId: 'typed',
          action: 'type_text',
          grant: r.controller.grant()!,
          target,
          args: { text: 'hello' },
          browser: null,
        })
      : await r.click('uncertain')

  return { result, sent: () => sent, state: r.state }
}

test('a click whose effect shows up later in the window is confirmed by it, and sent once', async () => {
  const { result, sent, state } = await uncertainClick({ labels: ['Draft', 'Draft', 'On its way'] })

  assert.equal(result.status, 'completed')
  assert.equal(result.observedSummary, 'content_changed')
  assert.equal(sent(), 1)
  assert.equal(state(), 'idle')
})

test('a click that opens another window is confirmed by that window', async () => {
  const { result } = await uncertainClick({ labels: ['Draft'], frontAfter: 7 })

  assert.equal(result.status, 'completed')
  assert.equal(result.observedSummary, 'window_changed')
})

test('a click with nothing to show for it is never called done, and is not sent again', async () => {
  for (const labels of [['Draft'], ['10:41', '10:42', '10:43']]) {
    const { result, sent } = await uncertainClick({ labels })

    assert.equal(result.status, 'failed')
    assert.equal(result.uncertainExecution, true)
    assert.equal(sent(), 1)
  }
})

test('typing is confirmed by its own field, never by something else that changed', async () => {
  const { result } = await uncertainClick({ labels: ['Draft', 'Saved'], action: 'type_text' })

  assert.equal(result.status, 'failed')
  assert.equal(result.observedSummary, 'no_change')
})
