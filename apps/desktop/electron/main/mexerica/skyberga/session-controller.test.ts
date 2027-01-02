// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { createHash } from 'node:crypto'
import { EventEmitter, once } from 'node:events'
import { isActionResult, isSessionSnapshot } from '../../../../../../packages/skyberga/src/v1.3.ts'
import type {
  ActionIntent,
  OverlayTarget,
  SessionSnapshot,
} from '../../../../../../packages/skyberga/src/v1.3.ts'

import { SkybergaSessionController } from './session-controller.ts'
import type { SessionDependencies } from './session-controller.ts'

import { describeSensitiveAction } from './action-description.ts'
import { SafetyGate } from './safety-gate.ts'
import { createActionRunner } from './action-runner.ts'
import { createAxResolver } from './ax-resolver.ts'
import type { AxSnapshot } from './ax-resolver.ts'
import { decodeDriverAx } from './driver-window.ts'
import { createBrowserSupervisor } from './browser-supervisor.ts'
import type { ChildProcessWithoutNullStreams } from 'node:child_process'

const owner = { deviceId: 'desk', userId: 'user', conversationId: 'chat' }
const target: OverlayTarget = {
  windowId: 1,
  appPid: 2,
  displayId: 'display',
  bounds: { x: 8, y: 8, width: 100, height: 50 },
  scale: 2,
  snapshotId: 'initial',
  appName: 'Calculator',
  redactedWindowTitle: null,
  semantic: {
    role: 'AXButton',
    redactedLabel: 'Add',
    hierarchy: ['window'],
    relativeBounds: { x: 5, y: 2, width: 10, height: 8 },
  },
}
const flush = () => new Promise<void>((resolve) => setImmediate(resolve))
const windowIdentity = { windowId: target.windowId, appPid: target.appPid, identity: 'window-1' }

function rig(overrides: Partial<SessionDependencies> = {}) {
  let seq = 0
  let time = 10_000
  let nextTimer = 0
  const timers = new Map<number, { date: number; work: () => void }>()
  const crops: Uint8Array[] = []
  const forwarded: string[] = []
  const controller = new SkybergaSessionController({
    enabled: () => true,
    show: async () => () => true,
    blockingReason: () => null,
    captureGate: () => ({ kind: 'allowed', surface: windowIdentity }),
    actionGate: () => ({ kind: 'allowed' }),
    observe: async (intent) => {
      const n = ++seq

      return {
        intent: { ...intent, target: { ...intent.target, snapshotId: 'snap-' + n } },
        elementToken: 'token-' + n,
        identity: 'actual app window and AX element',
        geometryExpiresAt: performance.now() + 1000,
        redactedSummary: 'Click Add in Calculator',
      }
    },
    dispatch: async (_observation, _signal, beforeWrite) =>
      (await beforeWrite()) ? 'verified' : 'not_dispatched',
    interrupt: async () => true,
    capturePointing: async (recipient) => {
      const bytes = Uint8Array.from([1, 2, 3])

      crops.push(bytes)

      return {
        bytes,
        selection: {
          windowId: target.windowId,
          appPid: target.appPid,
          displayId: target.displayId,
          bounds: target.bounds,
          scale: target.scale,
          selectionId: 'sel-' + crops.length,
          createdAt: time,
          recipientName: recipient.name,
          redactionCount: 1,
          ax: null,
          cropPreviewRef: 'crop-probe',
          confirmation: 'pending',
        },
      }
    },
    confirmCrop: (recipient, bytes) => {
      forwarded.push(recipient.id + ':' + bytes.join(','))
    },
    now: () => time,
    setTimer: (work, delay) => {
      const id = ++nextTimer

      timers.set(id, { date: time + delay, work })

      return id
    },
    clearTimer: (id) => {
      timers.delete(Number(id))
    },
    ...overrides,
  })
  const scope = () => {
    const current = controller.snapshot(owner)!

    return { sessionId: current.sessionId, generation: current.generation }
  }

  controller.subscribe((snapshot) => assert.equal(isSessionSnapshot(snapshot), true))
  const command = (type: string, extra = {}) =>
    controller.command(owner, { ...scope(), type, ...extra })
  const start = () =>
    controller.command(owner, { type: 'start', conversationId: owner.conversationId })
  const intent = (requestId = 'req', action: 'show' | 'click' = 'click'): ActionIntent =>
    action === 'show'
      ? { requestId, action, grant: controller.grant()!, target, args: {}, browser: null }
      : {
          requestId,
          action,
          grant: controller.grant()!,
          target,
          args: { button: 'left' },
          browser: null,
        }
  const advance = (delta: number) => {
    time += delta
    for (const [id, timer] of timers) {
      if (timer.date <= time) {
        timers.delete(id)
        timer.work()
      }
    }
  }
  const ticket = () => {
    const pending = controller.snapshot(owner)

    assert.equal(pending?.state, 'awaiting_approval')

    return pending.approval.ticketId
  }

  return { controller, start, command, scope, intent, advance, ticket, crops, forwarded }
}

test('start is show, locks the device and never discloses a competing session', async () => {
  const { controller, start, scope, command, intent } = rig()
  const first = await start()

  assert.ok(first.ok)
  assert.equal(first.snapshot.mode, 'show')
  const other = { ...owner, conversationId: 'other' }

  assert.deepEqual(await controller.command(other, { type: 'start', conversationId: 'other' }), {
    ok: false,
    error: 'busy_session',
  })
  assert.equal(controller.snapshot(other), null)
  assert.deepEqual(await controller.command(other, { ...scope(), type: 'stop' }), {
    ok: false,
    error: 'policy_denied',
  })
  assert.equal((await controller.run(intent('show-1', 'show'))).status, 'completed')
  assert.equal(controller.snapshot(owner)?.state, 'observing')
  assert.ok((await command('setMode', { mode: 'act' })).ok)
  assert.ok(scope().generation > first.snapshot.generation)
  assert.equal(controller.snapshot(owner)?.mode, 'act')
  const stopped = await command('stop')

  assert.ok(stopped.ok && stopped.snapshot.state === 'stopped')
  assert.equal(stopped.snapshot.summary.shown, 1)
  await flush()
  const next = await controller.command(other, { type: 'start', conversationId: 'other' })

  assert.ok(next.ok)
  assert.equal(next.snapshot.mode, 'show')
  assert.ok(next.snapshot.generation > stopped.snapshot.generation)
})

test('mode changes, takeover, Secure Input and tap loss require explicit healthy resume', async () => {
  let blocker: ReturnType<SessionDependencies['blockingReason']> = null
  const r = rig({
    blockingReason: () => blocker,
    recover: async () => {
      blocker = null

      return true
    },
  })

  await r.start()
  const stale = r.scope()

  await r.command('setMode', { mode: 'act' })
  await flush()
  r.controller.handleGuardEvent(
    { ...stale, timestamp: 1, type: 'takeover', source: 'eventTap' },
    'keyboard',
  )
  assert.equal(r.controller.snapshot(owner)?.state, 'idle')
  for (const [type, source, reason] of [
    ['takeover', 'eventTap', 'takeover'],
    ['secureInput', 'secureInput', 'secureInput'],
    ['tapLost', 'eventTap', 'tapLost'],
  ] as const) {
    blocker = reason
    r.controller.handleGuardEvent({ ...r.scope(), timestamp: 1, type, source })
    await flush()
    const paused = r.controller.snapshot(owner)

    assert.ok(paused?.state === 'paused_human' && !paused.canResume)
    assert.equal(paused.pauseReason, reason)
    assert.deepEqual(await r.command('resume'), {
      ok: false,
      error: { takeover: 'busy_human', secureInput: 'secure_input', tapLost: 'tap_lost' }[reason],
    })
    if (reason !== 'tapLost') blocker = null
    await r.controller.recoverForResume()
    const ready = r.controller.snapshot(owner)

    assert.deepEqual(ready, { ...paused, revision: paused.revision + 1, canResume: true })
    r.controller.refreshResumeAvailability()
    assert.deepEqual(r.controller.snapshot(owner), ready)
    const resume = await r.command('resume')

    assert.ok(resume.ok)
    assert.equal(resume.snapshot.state, 'idle')
    assert.ok(resume.snapshot.generation > paused!.generation)
  }
})

test('a key of the person right before the write ends the step with nothing sent, and nothing pauses', async () => {
  let sent = 0
  const r: ReturnType<typeof rig> = rig({
    dispatch: async (_observation, _signal, beforeWrite) => {
      r.controller.sharedInput.touch()
      if (!(await beforeWrite())) return 'not_dispatched'
      sent++

      return 'verified'
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const result = r.controller.run(r.intent())

  await flush()
  assert.ok((await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })).ok)
  const reply = await result

  assert.ok(isActionResult(reply) && reply.status === 'failed')
  assert.equal(reply.error, 'busy_human')
  assert.equal(reply.uncertainExecution, false)
  assert.equal(sent, 0)
  assert.notEqual(r.controller.snapshot(owner)?.state, 'paused_human')
})

test('post-approval reobservation uses a new AX token and never exposes it to the HUD', async () => {
  const sent: string[] = []
  const r = rig({
    dispatch: async (observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent.push(observation.elementToken!)

      return 'verified'
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const result = r.controller.run(r.intent())

  await flush()
  const snapshot = r.controller.snapshot(owner)

  assert.ok(!JSON.stringify(snapshot).includes('token-1'))
  assert.ok(!JSON.stringify(snapshot).includes('actual app'))
  assert.deepEqual(sent, [])
  assert.ok((await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })).ok)
  const reply = await result

  assert.ok(isActionResult(reply))
  assert.equal(reply.status, 'completed')
  assert.deepEqual(sent, ['token-2'])
})

test('the same Chrome request reaches both sides of approval and does not follow another job', async () => {
  const pending = new AbortController()
  const read: unknown[] = []
  const sent: string[] = []
  const r = rig({
    observe: async (intent, _signal, byPerson) => {
      read.push(byPerson)

      return {
        intent: { ...intent, target: { ...intent.target, snapshotId: `snap-${read.length}` } },
        identity: 'same control',
        elementToken: `token-${read.length}`,
        geometryExpiresAt: performance.now() + 1000,
        redactedSummary: 'Click Add in Calculator',
        ...(byPerson && { pageStill: () => !byPerson.signal.aborted }),
      }
    },
    dispatch: async (observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent.push(observation.intent.requestId)

      return 'verified'
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const { sessionId, generation } = r.scope()
  const byPerson = { messageId: 'first-message', sessionId, generation, signal: pending.signal }
  const first = r.controller.run(r.intent('first'), { byPerson })

  await flush()
  pending.abort()
  assert.ok((await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })).ok)
  const denied = await first

  assert.ok('error' in denied)
  assert.equal(denied.error, 'target_changed')
  assert.equal(read.length, 2)
  assert.equal(read[0], byPerson)
  assert.equal(read[1], byPerson)
  assert.deepEqual(sent, [])

  const second = r.controller.run(r.intent('second'))

  await flush()
  assert.ok((await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })).ok)
  assert.equal((await second).status, 'completed')
  assert.deepEqual(read.slice(2), [undefined, undefined])
  assert.deepEqual(sent, ['second'])
})

test('a changed Chrome control after approval never reaches either dispatcher', async () => {
  let observed = 0
  const r = rig({
    observe: async (intent) => {
      const n = ++observed

      return {
        intent: { ...intent, target: { ...intent.target, snapshotId: `snap-${n}` } },
        identity: 'same native accessibility control',
        elementToken: `token-${n}`,
        geometryExpiresAt: performance.now() + 1000,
        redactedSummary: 'Click Add in Calculator',
        pageClick: {
          tag: `browser-witness-${n}`,
          send: async () => assert.fail('do not send through Chrome'),
          stop: async () => true,
        },
      }
    },
    dispatch: async () => assert.fail('do not enter either dispatcher'),
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const result = r.controller.run(r.intent())

  await flush()
  assert.ok(!JSON.stringify(r.controller.snapshot(owner)).includes('browser-witness'))
  assert.ok((await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })).ok)
  const denied = await result

  assert.ok('error' in denied)
  assert.equal(denied.error, 'target_changed')
  assert.equal(observed, 2)
})

for (const variant of ['snapshot', 'semantic', 'identity', 'expiry'] as const) {
  test(`fresh approval rejects changed ${variant} before dispatch`, async () => {
    let count = 0
    const r = rig({
      observe: async (intent) => {
        count++

        return {
          intent: {
            ...intent,
            target: {
              ...intent.target,
              snapshotId: variant === 'snapshot' ? 'same' : 'snap-' + count,
              semantic:
                variant === 'semantic' && count === 2
                  ? { ...intent.target.semantic, redactedLabel: 'Different' }
                  : intent.target.semantic,
            },
          },
          elementToken: 'token-' + count,
          redactedSummary: 'Click Add in Calculator',
          geometryExpiresAt: performance.now() + 1000,
          identity: variant === 'identity' && count === 2 ? 'different local identity' : 'same',
        }
      },
      dispatch: async () => assert.fail('changed or expired ticket dispatched'),
    })

    await r.start()
    await r.command('setMode', { mode: 'act' })
    await flush()
    const result = r.controller.run(r.intent())

    await flush()
    if (variant === 'expiry') {
      r.advance(20_000)
    } else {
      await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
    }
    const reply = await result

    assert.equal(reply.verification, 'not_dispatched')
    assert.equal(reply.uncertainExecution, false)
    assert.equal(
      r.controller.snapshot(owner)?.state,
      variant === 'semantic' || variant === 'identity' ? 'idle' : 'error',
      'the session is not paused, and a screen that moved on is no error',
    )
    const stop = await r.command('stop')

    assert.ok(stop.ok && stop.snapshot.state === 'stopped')
    assert.equal(stop.snapshot.summary.approved, variant === 'expiry' ? 0 : 1)
  })
}

test('pointer takeover revokes approval and in-flight work before publishing pointing', async () => {
  let signal: AbortSignal | undefined
  let requests = 0
  const r = rig({
    dispatch: async (_observation, active, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      requests++
      signal = active

      return new Promise(() => {})
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const flight = r.controller.run(r.intent())

  await flush()
  await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
  await flush()
  const pending = r.controller.run(r.intent('pending'))

  r.controller.subscribe((snapshot) => {
    if (snapshot.state === 'pointing') assert.equal(signal?.aborted, true)
  })
  await r.command('beginPointing')
  assert.equal((await flight).uncertainExecution, true)
  assert.equal((await pending).verification, 'not_dispatched')
  assert.equal(requests, 1)
  await r.command('endPointing')
  assert.equal(r.controller.snapshot(owner)?.pauseReason, 'pointingEnded')
  const stopped = await r.command('stop')

  assert.ok(stopped.ok && stopped.snapshot.state === 'stopped')
  assert.deepEqual(stopped.snapshot.summary, {
    shown: 0,
    completed: 0,
    approved: 1,
    cancelled: 1,
    uncertain: 1,
  })
})

test('a request nobody answers ends alone: the next step runs without Continue, and a late yes does nothing', async () => {
  const sent: string[] = []
  const r = rig({
    dispatch: async (observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent.push(observation.intent.requestId)

      return 'verified'
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const { generation } = r.scope()
  const password = r.controller.run(r.intent('password'))

  await flush()
  const ticketId = r.ticket()

  r.advance(20_000)
  const result = await password

  assert.ok(result.status === 'failed')
  assert.equal(result.error, 'approval_expired')
  assert.equal(r.scope().generation, generation)
  const late = await r.command('respondApproval', { ticketId, decision: 'approve' })

  assert.deepEqual(late, { ok: false, error: 'approval_invalid' })
  assert.equal((await r.controller.run(r.intent('look', 'show'))).status, 'completed')
  const other = r.controller.run(r.intent('other'))

  await flush()
  assert.notEqual(r.ticket(), ticketId)
  await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
  assert.equal((await other).status, 'completed')
  assert.deepEqual(sent, ['other'])
})

test('the second request in a row nobody answers waits for Continue, and ignoring it sends nothing', async () => {
  const sent: string[] = []
  const r = rig({
    dispatch: async (observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      sent.push(observation.intent.requestId)

      return 'verified'
    },
  })
  const ask = async (requestId: string, decision?: 'approve') => {
    const step = r.controller.run(r.intent(requestId))

    await flush()
    if (decision) await r.command('respondApproval', { ticketId: r.ticket(), decision })
    else r.advance(20_000)

    return step
  }
  const state = () => r.controller.snapshot(owner)!

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  await ask('ignored-1')
  assert.equal(state().state, 'error')
  await ask('answered', 'approve')
  await ask('ignored-2')
  assert.equal(state().state, 'error', 'an answer starts the count again')
  const last = await ask('ignored-3')

  assert.ok(last.status === 'failed')
  assert.equal(last.error, 'approval_expired')
  assert.equal(last.uncertainExecution, false)
  assert.equal(state().pauseReason, 'approvalExpired')
  await flush()
  r.advance(60 * 60_000)
  assert.equal((await r.controller.run(r.intent('meanwhile', 'show'))).status, 'failed')
  assert.equal(state().state, 'paused_human', 'only the person takes it out of the pause')
  assert.deepEqual(sent, ['answered'])
  assert.ok((await r.command('resume')).ok)
  await ask('ignored-4')
  assert.equal(state().state, 'error', 'and Continue starts the count again')
  await ask('ignored-5')
  assert.equal(state().pauseReason, 'approvalExpired', 'so two more pause again')
  await flush()
  assert.ok((await r.command('resume')).ok)
  await ask('ignored-6')
  await r.command('stop')
  await flush()
  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  await ask('ignored-7')
  assert.equal(state().state, 'error', 'a new session starts its own count')
  assert.deepEqual(sent, ['answered'])
})

test('an approval past its time does not cross the write boundary even when its timer is late', async () => {
  let time = 10_000
  let writes = 0
  let arm!: () => void
  const armed = new Promise<void>((resolve) => {
    arm = resolve
  })
  const r = rig({
    now: () => time,
    setTimer: () => 0,
    dispatch: async (_observation, _signal, beforeWrite) => {
      await armed
      if (!(await beforeWrite())) return 'not_dispatched'
      writes++

      return 'verified'
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const step = r.controller.run(r.intent())

  await flush()
  await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
  await flush()
  time += 20_000
  arm()
  const result = await step

  assert.ok(result.status === 'failed')
  assert.equal(result.verification, 'not_dispatched')
  assert.equal(writes, 0)
})

test('a ticket that expires during watchdog arming never crosses the driver write boundary', async () => {
  let release!: () => void
  let writes = 0
  const arming = new Promise<void>((resolve) => {
    release = resolve
  })
  const r = rig({
    dispatch: async (_observation, _signal, beforeWrite) => {
      await arming
      if (!(await beforeWrite())) return 'not_dispatched'
      writes++

      return 'verified'
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const pending = r.controller.run(r.intent())

  await flush()
  await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
  await flush()
  r.advance(20_000)
  const result = await pending

  assert.equal(result.verification, 'not_dispatched')
  release()
  await flush()
  assert.equal(writes, 0)
  assert.equal(r.controller.snapshot(owner)?.pauseReason, 'approvalExpired')
})

test('an abandoned executor reply cannot strand a resumed generation', async () => {
  const r = rig({
    dispatch: async (_observation, _signal, beforeWrite) => {
      assert.equal(await beforeWrite(), true)

      return new Promise(() => {})
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const old = r.controller.run(r.intent())

  await flush()
  await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
  await flush()
  r.controller.handleGuardEvent({
    ...r.scope(),
    type: 'takeover',
    source: 'eventTap',
    timestamp: 9,
  })
  assert.equal((await old).uncertainExecution, true)
  await flush()
  assert.ok((await r.command('resume')).ok)
  assert.equal((await r.controller.run(r.intent('new-show', 'show'))).status, 'completed')
})

test('declining the card revokes the slot and prevents a late yes', async () => {
  const r = rig()

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const work = r.controller.run(r.intent())

  await flush()
  const ticketId = r.ticket()
  const scope = r.scope()

  await r.command('respondApproval', { ticketId, decision: 'deny' })
  assert.equal((await work).status, 'cancelled')
  assert.equal(r.controller.snapshot(owner)?.pauseReason, 'approvalDeclined')
  assert.deepEqual(
    await r.controller.command(owner, {
      ...scope,
      ticketId,
      type: 'respondApproval',
      decision: 'approve',
    }),
    { ok: false, error: 'stale_generation' },
  )
})

test('the preview is revoked synchronously on confirmation, recipient change and expiry', async () => {
  const r = rig()

  await r.start()
  r.controller.setPointingRecipient({ id: 'alice', name: 'Same display name' })
  for (const scenario of ['change', 'expire', 'decline', 'confirm']) {
    await r.command('beginPointing')
    await flush()
    assert.equal(await r.controller.capturePointing(), true)
    const preview = r.controller.snapshot(owner)

    assert.ok(preview?.state === 'confirming_crop')
    const { selectionId } = preview.selection

    if (scenario === 'change') {
      r.controller.setPointingRecipient({ id: 'bob', name: 'Same display name' })
      assert.equal(r.controller.readCropPreview(owner, 'crop-probe'), null)
    } else if (scenario === 'expire') {
      r.advance(59_999)
      assert.deepEqual(
        r.controller.readCropPreview(owner, 'crop-probe'),
        Uint8Array.from([1, 2, 3]),
      )
      r.advance(1)
      assert.equal(r.controller.readCropPreview(owner, 'crop-probe'), null)
    } else {
      const confirmed = r.command('confirmPointingCrop', {
        selectionId,
        confirmed: scenario === 'confirm',
      })

      assert.equal(r.controller.readCropPreview(owner, 'crop-probe'), null)
      assert.ok((await confirmed).ok)
    }
    assert.deepEqual(r.crops.at(-1), new Uint8Array(3))
    assert.equal(
      (await r.command('confirmPointingCrop', { selectionId, confirmed: true })).ok,
      false,
    )
    await flush()
    await r.command('resume')
  }
  assert.deepEqual(r.forwarded, ['bob:1,2,3'])
})

test('capture authorization precedes the crop and cleanup failure blocks resume', async () => {
  const r = rig({
    captureGate: () => ({ kind: 'policy_denied', status: 403 }),
    capturePointing: async () => assert.fail('forbidden surface captured'),
    interrupt: async () => false,
    recover: async () => false,
  })

  await r.start()
  r.controller.setPointingRecipient({ id: 'r', name: 'Recipient' })
  await r.command('beginPointing')
  await flush()
  assert.equal(await r.controller.capturePointing(), false)
  r.controller.endPointing()
  await flush()
  assert.deepEqual(await r.command('resume'), { ok: false, error: 'comm_error' })
})

test('B.1 rechecks restricted surfaces before attempting a second observation', async () => {
  let protectedSurface = false
  let observations = 0
  const r = rig({
    actionGate: () =>
      protectedSurface ? { kind: 'policy_denied', status: 403 } : { kind: 'allowed' },
    observe: async (intent) => {
      observations++

      return {
        intent,
        identity: 'original',
        redactedSummary: 'Click Add',
        geometryExpiresAt: performance.now() + 1000,
      }
    },
    dispatch: async () => assert.fail('protected app received input'),
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const pending = r.controller.run(r.intent())

  await flush()
  const ticketId = r.ticket()

  assert.equal(observations, 1)
  protectedSurface = true
  await r.command('respondApproval', { ticketId, decision: 'approve' })
  const result = await pending

  assert.equal(observations, 1)
  assert.equal(result.verification, 'not_dispatched')
  assert.equal(result.status, 'failed')
  assert.equal(result.error, 'policy_denied')
})

test('B.1 the initial resolving snapshot contains no overlay from the requested target', async () => {
  let release!: () => void
  const blockedObservation = new Promise<void>((resolve) => {
    release = resolve
  })
  const r = rig({
    observe: async () => {
      await blockedObservation

      return null
    },
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const pending = r.controller.run(r.intent())
  const resolving = r.controller.snapshot(owner)

  assert.equal(resolving?.state, 'observing')
  assert.equal(resolving?.activity, 'resolving')
  assert.equal(resolving?.overlay, null)
  release()
  assert.equal((await pending).verification, 'not_dispatched')
  assert.equal(r.controller.snapshot(owner)?.overlay, null)
})

test('B.1 surface changes invalidate the crop during capture and before confirmation', async () => {
  for (const changed of [{ windowId: 22, appPid: 7 }, { identity: 'different-local-window' }]) {
    const recipient = { id: 'target', name: 'Recipient' }
    let surface = windowIdentity
    const original = Buffer.from([1, 2, 3])
    const r = rig({
      captureGate: () => ({ kind: 'allowed', surface }),
      capturePointing: async (who, _signal, expected) => {
        assert.deepEqual(expected, windowIdentity)

        return {
          bytes: original,
          selection: {
            windowId: expected.windowId,
            appPid: expected.appPid,
            displayId: target.displayId,
            bounds: target.bounds,
            scale: target.scale,
            selectionId: 'selection',
            cropPreviewRef: 'crop-probe',
            recipientName: who.name,
            redactionCount: 0,
            createdAt: 10_000,
            ax: null,
            confirmation: 'pending',
          },
        }
      },
      confirmCrop: () => assert.fail('a crop from the old surface was forwarded'),
    })

    await r.start()
    r.controller.setPointingRecipient(recipient)
    await r.command('beginPointing')
    await flush()
    const capturing = r.controller.capturePointing()

    surface = { ...surface, ...changed }
    assert.equal(await capturing, false)
    assert.deepEqual([...original], [0, 0, 0])
    assert.equal(r.controller.snapshot(owner)?.selection, null)

    surface = windowIdentity
    original.set([1, 2, 3])
    await flush()
    await r.command('beginPointing')
    await flush()
    assert.equal(await r.controller.capturePointing(), true)
    surface = { ...surface, ...changed }
    assert.equal(
      (await r.command('confirmPointingCrop', { selectionId: 'selection', confirmed: true })).ok,
      false,
    )
    assert.equal(r.controller.snapshot(owner)?.selection, null)
    assert.deepEqual([...original], [0, 0, 0])
  }
})

test('B.1 a Buffer crop preview and confirmed payload keep their bytes after the source is wiped', async () => {
  const original = Buffer.from([11, 22, 33])
  let sent: Uint8Array | undefined
  const r = rig({
    capturePointing: async (recipient) => ({
      bytes: original,
      selection: {
        windowId: target.windowId,
        appPid: target.appPid,
        displayId: target.displayId,
        bounds: target.bounds,
        scale: target.scale,
        selectionId: 'selection',
        createdAt: 10_000,
        recipientName: recipient.name,
        redactionCount: 0,
        ax: null,
        cropPreviewRef: 'crop-probe',
        confirmation: 'pending',
      },
    }),
    confirmCrop: (_recipient, bytes) => {
      sent = bytes
    },
  })

  await r.start()
  r.controller.setPointingRecipient({ id: 'trusted', name: 'Recipient' })
  await r.command('beginPointing')
  await flush()
  assert.equal(await r.controller.capturePointing(), true)
  const preview = r.controller.readCropPreview(owner, 'crop-probe')

  assert.ok(preview)
  assert.ok(
    (await r.command('confirmPointingCrop', { selectionId: 'selection', confirmed: true })).ok,
  )

  assert.deepEqual([...preview], [11, 22, 33])
  assert.deepEqual([...sent!], [11, 22, 33])
  assert.deepEqual([...original], [0, 0, 0])
})

test('unavailable crop delivery wipes both buffers and never acknowledges a send', async () => {
  let payload: Uint8Array | undefined
  const r = rig({
    confirmCrop: (_, bytes) => {
      payload = bytes
      throw new Error('Crop delivery unavailable')
    },
  })

  await r.start()
  r.controller.setPointingRecipient({ id: 'chat', name: 'Recipient' })
  await r.command('beginPointing')
  await flush()
  assert.equal(await r.controller.capturePointing(), true)
  const result = await r.command('confirmPointingCrop', { selectionId: 'sel-1', confirmed: true })

  assert.deepEqual(result, { ok: false, error: 'comm_error' })
  assert.deepEqual(payload, new Uint8Array(3))
  assert.deepEqual(r.crops[0], new Uint8Array(3))
  assert.equal(r.controller.readCropPreview(owner, 'crop-probe'), null)
})

test('an uncaptioned crop reaches delivery only on confirmation', async () => {
  const sent: (true | undefined)[] = []
  const r = rig({
    confirmCrop: (_, bytes, { cropOnly }) => {
      sent.push(cropOnly)
      bytes.fill(0)
    },
  })

  await r.start()
  r.controller.setPointingRecipient({ id: 'chat', name: 'Recipient' })
  await r.command('beginPointing')
  await flush()
  assert.equal(await r.controller.capturePointing(), true)
  assert.deepEqual(sent, [])
  assert.ok(
    (
      await r.command('confirmPointingCrop', {
        selectionId: 'sel-1',
        confirmed: true,
        cropOnly: true,
      })
    ).ok,
  )
  assert.deepEqual(sent, [true])
})

test('stopping after consent aborts the new crop delivery generation and refuses a late ack', async () => {
  let sending!: AbortSignal
  let finish!: () => void
  const r = rig({
    confirmCrop: async (_, bytes, { grant, signal }) => {
      assert.equal(grant.generation, r.scope().generation)
      sending = signal
      await new Promise<void>((resolve) => {
        finish = resolve
      })
      bytes.fill(0)
    },
  })

  await r.start()
  r.controller.setPointingRecipient({ id: 'chat', name: 'Recipient' })
  await r.command('beginPointing')
  await flush()
  assert.equal(await r.controller.capturePointing(), true)
  const original = r.scope()

  const delivery = r.command('confirmPointingCrop', { selectionId: 'sel-1', confirmed: true })

  assert.equal(r.scope().generation, original.generation + 1)
  assert.equal(sending.aborted, false)
  await r.command('stop')
  assert.equal(sending.aborted, true)
  finish()
  assert.deepEqual(await delivery, { ok: false, error: 'cancelled' })
})

test('a late guard recovery cannot republish a stopped pause', async () => {
  let finish!: (ok: boolean) => void
  let signal!: AbortSignal
  const r = rig({
    blockingReason: () => 'tapLost',
    recover: (current) => {
      signal = current

      return new Promise<boolean>((resolve) => {
        finish = resolve
      })
    },
  })

  await r.start()
  await r.command('pause')
  await flush()
  const pending = r.controller.recoverForResume()

  await r.command('stop')
  const stopped = r.controller.snapshot(owner)

  assert.ok(stopped?.state === 'stopped' && signal.aborted)
  finish(true)
  await pending
  assert.deepEqual(r.controller.snapshot(owner), stopped)
})

async function checkNativeApproval(mode: 'act' | 'background', action: 'click' | 'type_text') {
  const text = 'Olá, São Paulo!'
  const events: string[] = []
  let current = () => true
  let seq = 0
  const browser = createBrowserSupervisor({
    driver: () => {
      throw new Error('native click cannot start Chrome')
    },
    current: () => true,
    attachment: () => null,
    hasProfileConsent: () => false,
  })
  const gate = new SafetyGate({
    enabled: () => true,
    currentGrant: () => ctl.controller.grant(),
    health: () => ({ tapActive: true, secureInput: false, human: false }),
    surface: () => ({
      ...windowIdentity,
      appName: target.appName,
      bundleId: 'test.fixture',
      windowTitle: 'Real window',
      focused: mode === 'act',
      category: 'ordinary',
    }),
    browserAllowed: () => false,
    hadSurfaceRead: () => false,
    consumeExecApproval: () => false,
  })
  const runner = createActionRunner({
    describeSensitiveAction,
    browser,
    current: () => current(),
    admit: (intent) => gate.action(intent),
    resolver: createAxResolver(async () => {
      throw new Error('one local match is sufficient')
    }),
    snapshot: async (intent) => {
      const frame = intent.target.bounds
      const id = 'resolved-' + String(++seq)

      events.push('observe:' + id)

      return {
        snapshot_id: id,
        observedAt: performance.now(),
        pid: intent.target.appPid,
        window_id: intent.target.windowId,
        windowFrame: frame,
        frontmost: true,
        surfaceIdentity: 'real-window',
        displayId: intent.target.displayId,
        scale: intent.target.scale,
        appName: intent.target.appName,
        windowTitle: 'PayPal Checkout',
        nodes: [
          {
            index: 0,
            parent_index: null,
            depth: 0,
            frame,
            role: intent.target.semantic.role,
            label: intent.target.semantic.redactedLabel,
            automation_id: 'fixture-add',
            element_token: id + ':0',
          },
        ],
      } satisfies AxSnapshot
    },
    highlight: async () => {
      events.push('highlight', 'elapsed')

      return () => true
    },
    prepare: async (_intent, call, _signal, _deadline, controlIdentity) => {
      assert.equal(call.tool, action)
      if (action === 'type_text') assert.equal(call.args.text, text)
      assert.equal(call.args.element_token, 'resolved-2:0')
      assert.equal(
        controlIdentity?.identifier,
        createHash('sha256').update('fixture-add').digest('hex'),
      )
      events.push('prepare')

      return {
        child: {} as ChildProcessWithoutNullStreams,
        write: async () => {
          events.push('write')

          return 'receipt'
        },
        verify: async (receipt) => {
          assert.equal(receipt, 'receipt')
          events.push('verify')

          return 'verified'
        },
        discard() {},
      }
    },
  })
  const ctl = rig({
    actionGate: (intent) => gate.action(intent),
    resolve: runner.resolve,
    observe: runner.observe,
    dispatch: async (observed, signal, beforeWrite) => {
      const prepared = await runner.prepareDispatch(observed, signal)

      return prepared && (await beforeWrite()) ? prepared.send() : 'not_dispatched'
    },
  })

  await ctl.start()
  await ctl.command('setMode', { mode })
  await flush()
  current = () => ctl.controller.grant()?.mode === mode
  const click = ctl.intent()
  const result = ctl.controller.run(
    action === 'click'
      ? click
      : {
          ...click,
          browser: null,
          action,
          args: { text },
          target: { ...target, semantic: { ...target.semantic, role: 'AXTextField' } },
        },
  )

  await flush()
  assert.deepEqual(events, ['observe:resolved-1'])
  if (action === 'type_text') {
    const snapshot = ctl.controller.snapshot(owner)

    assert.ok(snapshot?.state === 'awaiting_approval')
    assert.match(snapshot.approval.redactedSummary, /Inserir 15 caracteres/)
    assert.ok(!JSON.stringify(snapshot).includes(text))
  }
  await ctl.command('respondApproval', { ticketId: ctl.ticket(), decision: 'approve' })
  assert.equal((await result).status, 'completed')
  assert.deepEqual(events, [
    'observe:resolved-1',
    'observe:resolved-2',
    'highlight',
    'elapsed',
    'prepare',
    'write',
    'verify',
  ])
}

test('Wave C prepares one atomic call on the fresh AX token after the ticket and verifies its effect', () =>
  checkNativeApproval('act', 'click'))

for (const mode of ['background', 'act'] as const) {
  test(mode + ' typing requires a redacted approval before the fresh AX write', () =>
    checkNativeApproval(mode, 'type_text'),
  )
}

test('session revocation survives account changes and resets only for a new session', async () => {
  const saved = { source: 'openrouter', consent: true, availability: 'available' } as const
  const r = rig({ decisionSettings: () => saved })

  await r.start()
  assert.deepEqual(r.controller.snapshot(owner)?.decision, saved)
  const epoch = r.controller.decisionConsentRevision()

  await r.command('configureDecision', { source: 'openrouter', consent: false })
  assert.ok(r.controller.decisionConsentRevision() > epoch)
  r.controller.refreshDecisionSettings()
  assert.equal(r.controller.snapshot(owner)?.decision.consent, false)
  await r.command('stop')
  await flush()
  await r.start()
  assert.equal(r.controller.snapshot(owner)?.decision.consent, true)
})

test('changing source after a provider failure keeps a valid error snapshot', async () => {
  let source: 'byok' | 'openrouter' = 'byok'
  const r = rig({
    decisionSettings: () => ({ source, consent: true, availability: 'available' }),
    resolve: async () => ({ decisionFailure: 'missing_key' }),
  })

  await r.start()
  await r.controller.run(r.intent('failed', 'show'))
  const failed = r.controller.snapshot(owner)

  assert.equal(failed?.error, 'byok_unavailable')
  source = 'openrouter'
  r.controller.refreshDecisionSettings()
  const changed = r.controller.snapshot(owner)

  assert.ok(isSessionSnapshot(changed))
  assert.equal(changed.jevSource, source)
  assert.equal(changed.error, 'comm_error')
  assert.equal(changed.generation, failed?.generation)
})

test('an uncertain target asks the person which one and reports a code every server knows', async () => {
  for (const error of ['target_ambiguous', 'target_not_found'] as const) {
    const ctl = rig({ resolve: async () => ({ error }) })

    await ctl.start()
    const result = await ctl.controller.run(ctl.intent('twins', 'show'))
    const snapshot = ctl.controller.snapshot(owner)

    assert.equal(result.status, 'failed')
    assert.equal(result.error, 'target_changed')
    assert.equal(result.verification, 'not_dispatched')
    assert.equal(result.uncertainExecution, false)
    assert.ok(isSessionSnapshot(snapshot))
    assert.equal(snapshot.state, 'error')
    assert.equal(snapshot.error, error)
  }
})

test('resolution failures preserve the configured provider and publish a valid IPC v2 error', async () => {
  for (const [source, incoming, expected] of [
    ['cloud', 'byok_unavailable', 'cloud_unavailable'],
    ['byok', 'budget_exhausted', 'byok_unavailable'],
  ] as const) {
    const ctl = rig({ resolve: async () => ({ error: incoming }) })

    await ctl.start()
    await ctl.command('configureDecision', { source, consent: true })
    const result = await ctl.controller.run(ctl.intent('resolver-failure', 'show'))

    assert.equal(result.status, 'failed')
    assert.equal(result.error, expected)
    const snapshot = ctl.controller.snapshot(owner)

    assert.equal(snapshot?.state, 'error')
    assert.equal(snapshot.error, expected)
  }
})

for (const source of ['openrouter', 'byok', 'gemini', 'openai'] as const) {
  for (const reason of ['missing_key', 'invalid_key', 'offline'] as const) {
    test(
      'B3 publishes a current error after an ambiguous AX decision: ' + source + '/' + reason,
      async () => {
        let decisions = 0
        const resolver = createAxResolver(async ({ candidates }) => {
          decisions++
          assert.equal(candidates.length, 2)

          return { ok: false, reason }
        })
        const r = rig({
          decisionSettings: () => ({ source, consent: true, availability: 'available' }),
          resolve: async (intent, signal) => {
            const ax: AxSnapshot = {
              snapshot_id: 'ax',
              pid: target.appPid,
              window_id: target.windowId,
              frontmost: true,
              observedAt: performance.now(),
              surfaceIdentity: 'window-1',
              windowFrame: { x: 0, y: 0, width: 400, height: 300 },
              displayId: target.displayId,
              scale: 2,
              appName: target.appName,
              windowTitle: 'Calculator',
              nodes: [1, 2].map((index) => ({
                index,
                parent_index: null,
                depth: 0,
                role: 'AXButton',
                label: 'Add',
                frame: { x: 50 * index, y: 20, width: 36, height: 30 },
                element_token: 'ax:' + String(index),
              })),
            }
            const outcome = await resolver.resolve(
              ax,
              {
                grant: intent.grant,
                requestId: intent.requestId,
                action: 'show',
                floor: 'allow',
                role: 'AXButton',
                label: 'Add',
              },
              signal,
            )

            if ('target' in outcome) assert.fail('ambiguous target was selected')

            return outcome
          },
        })

        await r.start()
        await r.command('configureDecision', { source, consent: true })
        assert.equal(r.controller.snapshot(owner)?.decision.availability, 'available')
        const intent = r.intent('ambiguous', 'show')
        const expected = {
          openrouter: 'comm_error',
          byok: 'byok_unavailable',
          gemini: 'gemini_' + (reason === 'offline' ? 'unavailable' : reason),
          openai: 'openai_' + (reason === 'offline' ? 'unavailable' : reason),
        }[source]
        const result = await r.controller.run(intent)
        const snapshot = r.controller.snapshot(owner)

        assert.equal(decisions, 1)
        assert.equal(result.status, 'failed')
        assert.equal(result.error, expected)
        assert.equal(result.uncertainExecution, false)
        assert.ok(isSessionSnapshot(snapshot))
        assert.equal(snapshot.state, 'error')
        assert.equal(snapshot.error, expected)
        assert.equal(snapshot.jevSource, source)
        if (source === 'gemini' || source === 'openai')
          assert.equal(snapshot.decision.availability, reason)
        assert.equal(snapshot.generation, intent.grant.generation)
        assert.equal(r.controller.grant()?.generation, snapshot.generation)
      },
    )
  }
}

test('B4 the HUD error retains validated negative AX evidence after approval', async () => {
  const evidence = { verified: false, via: 'ax-press', observedSummary: 'no_change' } as const
  const r = rig({
    dispatch: async (_observation, _signal, write) =>
      (await write()) ? { verification: 'unknown', evidence } : 'not_dispatched',
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const published: unknown[] = []

  r.controller.subscribe((snapshot) => published.push(snapshot))
  const pending = r.controller.run(r.intent())

  await flush()
  assert.ok((await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })).ok)
  const result = await pending
  const error = published.at(-1)

  assert.ok(isSessionSnapshot(error))
  assert.equal(error.state, 'error')
  assert.equal(error.error, 'verification_failed')
  assert.equal(error.verified, false)
  assert.equal(error.via, 'ax-press')
  assert.equal(error.observedSummary, 'no_change')
  assert.equal(result.uncertainExecution, true)
  assert.equal(error.generation, r.controller.grant()?.generation)
})

test('an executor that refused after the write was allowed sent nothing, and the next step runs', async () => {
  let refuse = true
  let settled = 0
  const r = rig({
    settle: async () => ++settled > 0,
    dispatch: async (_observation, _signal, write) =>
      (await write()) && !refuse ? 'verified' : 'not_dispatched',
  })
  const run = async (id: string) => {
    const pending = r.controller.run(r.intent(id))

    await flush()
    await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })

    return pending
  }

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const result = await run('refused')

  assert.equal(result.status, 'failed')
  assert.equal(result.verification, 'not_dispatched')
  assert.equal(result.uncertainExecution, false)
  assert.equal(settled, 1)
  refuse = false
  assert.equal((await run('again')).status, 'completed')
})

for (const source of ['gemini', 'openai'] as const) {
  test(
    source + ' publishes offline with a malformed decision failure and preserves it on refresh',
    async () => {
      const error = source === 'gemini' ? 'gemini_failed' : 'openai_failed'
      const r = rig({
        decisionSettings: () => ({ source, consent: true, availability: 'available' }),
        resolve: async () => ({ decisionFailure: error }),
      })

      await r.start()
      const published: SessionSnapshot[] = []
      const unsubscribe = r.controller.subscribe((snapshot) => published.push(snapshot))
      const result = await r.controller.run(r.intent('failed', 'show'))

      assert.equal(result.status, 'failed')
      assert.equal(result.error, error)
      r.controller.refreshDecisionSettings()
      unsubscribe()
      const snapshot = published.at(-1)

      assert.ok(isSessionSnapshot(snapshot))
      assert.equal(snapshot.state, 'error')
      assert.equal(snapshot.error, error)
      assert.equal(snapshot.decision.availability, 'offline')
      assert.equal(snapshot.generation, r.controller.grant()?.generation)
    },
  )
}

test('switching OpenRouter models publishes a new snapshot and invalidates pending decisions', async () => {
  let model: 'typesafe/jev-1.14' | 'google/gemini-decision-2' = 'typesafe/jev-1.14'
  const r = rig({
    decisionSettings: () => ({
      source: 'openrouter',
      consent: true,
      availability: 'available',
      model,
    }),
  })

  await r.start()
  const epoch = r.controller.decisionConsentRevision()

  model = 'google/gemini-decision-2'
  r.controller.refreshDecisionSettings()
  assert.equal(r.controller.snapshot(owner)?.decision.model, model)
  assert.ok(r.controller.decisionConsentRevision() > epoch)
})

test('in a session the person opened, their own mouse and keys never pause the Bot', async () => {
  const r = rig()

  assert.equal(r.controller.personStarted(), false)
  await r.start()
  assert.equal(r.controller.personStarted(), true)
  await r.command('setMode', { mode: 'act' })
  await flush()
  for (const reason of ['mouse', 'keyboard'] as const) {
    r.controller.handleGuardEvent(
      { ...r.scope(), timestamp: 1, type: 'takeover', source: 'eventTap' },
      reason,
    )
    await flush()
    assert.equal(r.controller.snapshot(owner)?.state, 'idle', reason)
  }
  assert.equal((await r.controller.run(r.intent('while-typing', 'show'))).status, 'completed')
})

test('a key of the person in the same window cuts that step alone, and one planned before they were done is not sent', async () => {
  let mono = 1000
  let writes = 0
  const events = new EventEmitter()
  const writing = once(events, 'writing')
  const seen: string[] = []
  const r = rig({
    monotonicNow: () => mono,
    observe: async (intent) => ({
      intent: { ...intent, target: { ...intent.target, snapshotId: 'snap-' + seen.push('look') } },
      elementToken: 'token-' + seen.length,
      identity: 'same window',
      geometryExpiresAt: mono + 1000,
      redactedSummary: 'Click Add in Calculator',
    }),
    dispatch: async (_observation, _signal, beforeWrite) => {
      if (!(await beforeWrite())) return 'not_dispatched'
      if (++writes > 1) return 'verified'
      const cut = once(events, 'cut')

      events.emit('writing')
      await cut

      return 'unknown'
    },
    settle: async () => true,
  })

  await r.start()
  await r.command('setMode', { mode: 'act' })
  await flush()
  const { generation } = r.scope()
  const first = r.controller.run(r.intent('first'))

  await flush()
  await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
  await writing
  r.controller.handleGuardEvent(
    { ...r.scope(), timestamp: 1, type: 'takeover', source: 'eventTap' },
    'keyboard',
  )
  events.emit('cut')
  const result = await first

  assert.ok(result.status === 'failed')
  assert.equal(result.error, 'busy_human')
  assert.equal(result.uncertainExecution, true)
  assert.equal(r.controller.snapshot(owner)?.state, 'idle')
  assert.equal(r.scope().generation, generation)

  const looks = seen.length
  const second = r.controller.run(r.intent('second'))

  await flush()
  assert.equal(seen.length, looks)
  assert.equal(writes, 1)
  mono += 2000
  const waited = await second

  // The person may have moved to another conversation in this window: it has to look again.
  assert.ok(waited.status === 'failed')
  assert.equal(waited.error, 'busy_human')
  assert.equal(waited.uncertainExecution, false)
  assert.equal(seen.length, looks)
  assert.equal(writes, 1)
  assert.equal(r.controller.snapshot(owner)?.state, 'idle')

  const third = r.controller.run(r.intent('third'))

  await flush()
  await r.command('respondApproval', { ticketId: r.ticket(), decision: 'approve' })
  assert.equal((await third).status, 'completed')
  assert.ok(seen.length > looks)
  assert.equal(writes, 2)
})

test('input another process synthesises, the pointing chord and Stop still pause or end it', async () => {
  for (const reason of [undefined, 'pointing'] as const) {
    const r = rig()

    await r.start()
    await r.command('setMode', { mode: 'act' })
    await flush()
    r.controller.handleGuardEvent(
      { ...r.scope(), timestamp: 1, type: 'takeover', source: 'eventTap' },
      reason,
    )
    await flush()
    const paused = r.controller.snapshot(owner)

    assert.ok(paused?.state === 'paused_human', String(reason))
    assert.equal(paused.pauseReason, reason ?? 'takeover')
  }
  const r = rig()

  await r.start()
  await r.command('stop')
  assert.equal(r.controller.snapshot(owner)?.state, 'stopped')
  assert.equal(r.controller.personStarted(), false)
})

test('a missing safety signal or a password field never reads as "you are using the Mac"', async () => {
  let blocker: ReturnType<SessionDependencies['blockingReason']> = null
  const r = rig({ blockingReason: () => blocker })

  await r.start()
  for (const [reason, error] of [
    ['tapLost', 'tap_lost'],
    ['secureInput', 'secure_input'],
    ['disconnected', 'comm_error'],
    ['takeover', 'busy_human'],
  ] as const) {
    blocker = reason
    assert.deepEqual(await r.command('setMode', { mode: 'act' }), { ok: false, error }, reason)
    assert.deepEqual(await r.command('beginPointing'), { ok: false, error }, reason)
    blocker = null
    await r.command('setMode', { mode: 'act' })
    await flush()
    blocker = reason
    const result = await r.controller.run(r.intent(`blocked-${reason}`, 'show'))

    assert.equal(result.status === 'failed' ? result.error : result.status, error)
    blocker = null
    await r.command('setMode', { mode: 'show' })
    await flush()
  }
})

test('a blocker that appears while a step is under way keeps its own cause', async () => {
  for (const [reason, error] of [
    ['tapLost', 'tap_lost'],
    ['secureInput', 'secure_input'],
    ['disconnected', 'comm_error'],
    ['takeover', 'busy_human'],
  ] as const) {
    let blocker: ReturnType<SessionDependencies['blockingReason']> = null
    const r = rig({
      blockingReason: () => blocker,
      observe: async (intent) => {
        blocker = reason

        return {
          intent,
          elementToken: 'token',
          identity: 'actual app window and AX element',
          geometryExpiresAt: performance.now() + 1000,
          redactedSummary: 'Show Calculator',
        }
      },
    })

    await r.start()
    const result = await r.controller.run(r.intent(`late-${reason}`, 'show'))

    assert.equal(result.status === 'failed' ? result.error : result.status, error, reason)
  }
})

test('a session opens in the mode main remembers, else Show me, and a choice is told to main', async () => {
  const chosen: string[] = []
  const acting = rig({ startMode: () => 'act', modeChosen: (mode) => void chosen.push(mode) })
  const opened = await acting.start()

  assert.ok(opened.ok)
  assert.equal(opened.snapshot.mode, 'act')
  assert.equal(acting.controller.grant()?.mode, 'act')

  await acting.command('setMode', { mode: 'background' })
  assert.deepEqual(chosen, ['background'])

  for (const mode of [undefined, 'show', 'background'] as const) {
    const showing = rig(mode ? { startMode: () => mode } : {})
    const shown = await showing.start()

    assert.ok(shown.ok)
    assert.equal(shown.snapshot.mode, mode ?? 'show')
  }
})

/** Everything a snapshot says, without its random ids and hashes: one may hold any four digits. */
const withoutRandom = (snapshot: SessionSnapshot) =>
  JSON.stringify(snapshot, (key, value: unknown) =>
    ['sessionId', 'ticketId', 'argsHash', 'targetHash'].includes(key) ? undefined : value,
  )

type LockCase = {
  name: string
  appName: string
  bundleId: string
  windowTitle: string
  role: string
  /** What the screen really says, before main redacts it. */
  label: string
  /** What the model asked for. */
  query: string
  url?: string
  /** What the person's own browser says it shows. */
  page?: string
  forbidden?: boolean
}

/** From the driver's raw AX payload through decode, the resolver's redaction and the runner to the card. */
async function lockedRun(c: LockCase, decision: 'approve' | 'deny' = 'deny') {
  const written: string[] = []
  let seq = 0
  const gate = new SafetyGate({
    enabled: () => true,
    currentGrant: () => ctl.controller.grant(),
    health: () => ({ tapActive: true, secureInput: false, human: false }),
    surface: () => ({
      ...windowIdentity,
      appName: c.appName,
      bundleId: c.bundleId,
      windowTitle: c.windowTitle,
      focused: true,
      category: 'ordinary',
    }),
    browserAllowed: () => false,
    browserPage: () => c.page ?? null,
    hadSurfaceRead: () => false,
    consumeExecApproval: () => false,
    userForbiddenApps: () => (c.forbidden ? [c.bundleId] : []),
  })
  // The isolated browser's own gate is not under test here; the page URL comes from its binding.
  const admit = c.url ? () => ({ kind: 'allowed' as const }) : (i: ActionIntent) => gate.action(i)
  const prepared = (requestId: string) => ({
    child: {} as ChildProcessWithoutNullStreams,
    write: async () => written.push(requestId),
    verify: async () => 'verified' as const,
    discard() {},
  })
  const runner = createActionRunner({
    describeSensitiveAction,
    browser: { beforeWrite: () => true } as unknown as ReturnType<typeof createBrowserSupervisor>,
    current: () => true,
    admit,
    resolver: createAxResolver(async () => {
      throw new Error('one local match is sufficient')
    }),
    snapshot: async (intent) => {
      const { x, y, width: w, height: h } = intent.target.bounds
      const id = 'lock-' + String(++seq)

      return decodeDriverAx(
        {
          pid: intent.target.appPid,
          window_id: intent.target.windowId,
          snapshot_id: id,
          total_element_count: 1,
          elements: [
            {
              element_index: 0,
              depth: 0,
              role: c.role,
              label: c.label,
              frame: { x, y, w, h },
              automation_id: 'field',
              element_token: id + ':0',
            },
          ],
        },
        intent.target,
        {
          frontmost: true,
          surfaceIdentity: 'real-window',
          displayId: intent.target.displayId,
          scale: intent.target.scale,
          windowFrame: intent.target.bounds,
          windowTitle: c.windowTitle,
          appName: c.appName,
          bundleId: c.bundleId,
        },
        performance.now(),
      )
    },
    highlight: async () => () => true,
    prepare: async (intent) => prepared(intent.requestId),
    prepareBrowserAction: (intent) => prepared(intent.requestId),
  })

  const ctl = rig({
    actionGate: admit,
    resolve: runner.resolve,
    observe: runner.observe,
    dispatch: async (observed, signal, beforeWrite) => {
      const ready = await runner.prepareDispatch(observed, signal)

      return ready && (await beforeWrite()) ? ready.send() : 'not_dispatched'
    },
  })

  await ctl.start()
  await ctl.command('setMode', { mode: 'act' })
  await flush()
  const base = ctl.intent(c.name)
  const aimed = {
    ...base,
    target: { ...target, semantic: { ...target.semantic, role: c.role, redactedLabel: c.query } },
  }
  const work = ctl.controller.run(
    c.url
      ? ({
          ...aimed,
          action: 'browser_click',
          args: {},
          browser: {
            target_id: 'target-1',
            tab_id: 'tab-1',
            url: c.url,
            origin: new URL(c.url).origin,
            mutation_allowed: true,
            profile: { authenticated: false },
          },
        } as ActionIntent)
      : aimed,
  )

  const progress = { ended: false }
  const end = () => {
    progress.ended = true
  }

  work.then(end, end)
  await flush()
  await flush()
  // A busy machine takes more turns of the event loop to reach the card.
  while (!progress.ended && ctl.controller.snapshot(owner)?.state !== 'awaiting_approval')
    await flush()
  const snapshot = ctl.controller.snapshot(owner)

  if (snapshot?.state === 'awaiting_approval')
    await ctl.command('respondApproval', { ticketId: snapshot.approval.ticketId, decision })

  return { result: await work, snapshot, written }
}

test('the fixed lock is judged on the real observation, before redaction, with the trusted bundle id (MEP-1220)', async () => {
  const plain = {
    appName: 'TextEdit',
    bundleId: 'com.apple.TextEdit',
    windowTitle: 'Notas',
    role: 'AXButton',
  }
  const ordinary = await lockedRun({ ...plain, name: 'ordinary', label: 'Salvar', query: 'Salvar' })

  assert.equal(ordinary.result.status, 'completed')
  assert.notEqual(ordinary.snapshot?.state, 'awaiting_approval')
  assert.deepEqual(ordinary.written, ['ordinary'])
  const browsing = await lockedRun({
    ...plain,
    name: 'browsing',
    label: 'Buscar',
    query: 'Buscar',
    url: 'https://example.com/paypal.com',
  })

  assert.equal(browsing.result.status, 'completed')
  assert.deepEqual(browsing.written, ['browsing'])
  const locked: [LockCase, 'password' | 'vault' | 'payment', string][] = [
    [
      {
        ...plain,
        name: 'password',
        role: 'AXTextField',
        label: 'Senha: hunter2-xyz',
        query: 'Senha',
      },
      'password',
      'hunter2',
    ],
    [
      {
        ...plain,
        name: 'vault',
        windowTitle: 'Cofre de ana@example.com',
        label: 'Copiar',
        query: 'Copiar',
      },
      'vault',
      'ana@example.com',
    ],
    [
      {
        ...plain,
        name: 'code',
        role: 'AXTextField',
        label: 'One-time code sent to bia@example.com',
        query: 'code',
      },
      'vault',
      'bia@example.com',
    ],
    [
      {
        ...plain,
        name: 'card',
        role: 'AXTextField',
        label: 'Card number 4111 1111 1111 1111',
        query: 'Card number',
      },
      'payment',
      '4111',
    ],
    [
      {
        ...plain,
        name: 'bundle',
        appName: 'Loja',
        bundleId: 'com.mercadopago.wallet',
        windowTitle: 'Resumo',
        label: 'Continuar',
        query: 'Continuar',
      },
      'payment',
      'mercadopago',
    ],
    [
      {
        ...plain,
        name: 'domain',
        appName: 'Google Chrome',
        bundleId: 'com.google.Chrome',
        windowTitle: 'Resumo',
        label: 'Pagar',
        query: 'Pagar',
        url: 'https://www.paypal.com/checkoutnow',
      },
      'payment',
      'checkoutnow',
    ],
  ]

  for (const label of [
    'Comprar agora',
    'Finalizar compra',
    'Place your order',
    'Confirmar pagamento',
    'Concluir compra',
    'Confirm purchase',
    'Confirmar transferência',
    'Pagar',
    'Transferir',
  ])
    locked.push([
      {
        ...plain,
        name: 'pay-' + String(locked.length),
        appName: 'Google Chrome',
        bundleId: 'com.google.Chrome',
        windowTitle: 'Loja de ana@example.com',
        page: 'https://loja.example/checkout',
        label,
        query: label,
      },
      'payment',
      'ana@example.com',
    ])
  for (const [c, lock, raw] of locked) {
    const { result, snapshot, written } = await lockedRun(c)

    assert.ok(snapshot?.state === 'awaiting_approval', c.name)
    assert.equal(snapshot.approval.lock, lock, c.name)
    assert.ok(isSessionSnapshot(snapshot), c.name)
    assert.ok(!withoutRandom(snapshot).includes(raw), c.name)
    assert.equal(result.status, 'cancelled', c.name)
    assert.deepEqual(written, [], c.name)
  }
  const approved = await lockedRun(locked[1]![0], 'approve')

  assert.equal(approved.result.status, 'completed')
  assert.deepEqual(approved.written, ['vault'])
  const secure = await lockedRun({
    ...plain,
    name: 'secure',
    role: 'AXSecureTextField',
    label: 'Senha',
    query: '',
  })

  assert.notEqual(secure.snapshot?.state, 'awaiting_approval')
  assert.notEqual(secure.result.status, 'completed')
  assert.deepEqual(secure.written, [])
  const protectedApp = await lockedRun({ ...locked[4]![0], name: 'protected', forbidden: true })

  assert.notEqual(protectedApp.snapshot?.state, 'awaiting_approval')
  assert.equal(protectedApp.result.status, 'failed')
  assert.deepEqual(protectedApp.written, [])
})
