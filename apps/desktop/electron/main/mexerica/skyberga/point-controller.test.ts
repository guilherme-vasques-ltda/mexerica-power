// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import type {
  PointPinCommand,
  PointReplyCommand,
  SkybergaGrant,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import {
  isPointPinResult,
  isPointReplyResult,
} from '../../../../../../packages/skyberga/src/v1.2.ts'
import { SafetyGate } from './safety-gate.ts'
import type { Surface } from './safety-gate.ts'
import { SkybergaSessionController } from './session-controller.ts'
import type { PointBounds } from './point-capture.ts'
import type { PointWindow } from './point-reply.ts'

const owner = { deviceId: 'desk', userId: 'person', conversationId: 'chat' }
const region = { x: 30, y: 50, width: 50, height: 60 }
const windowBounds = { x: 0, y: 0, width: 250, height: 300 }
const window: PointWindow = { appPid: 21, windowId: 32, surfaceIdentity: 'window-epoch' }

function rig() {
  let time = 10_000
  let next = 0
  let secureInput = false
  let tapActive = true
  let permission = true
  let userForbidden: string[] = []
  let mandatory: string[] = []
  let surface: Surface | null = {
    ...window,
    identity: window.surfaceIdentity,
    appName: 'Finder',
    bundleId: 'com.apple.finder',
    windowTitle: 'Documents',
    category: 'ordinary',
    focused: true,
  }
  let crop: ((bounds: PointBounds, signal: AbortSignal) => Promise<Uint8Array | null>) | undefined
  let duringPastePreparation: (() => void) | undefined
  const buffers: Uint8Array[] = []
  const copied: string[] = []
  const dispatched: string[] = []
  const opened: string[] = []
  let observations = 0
  const timers = new Map<number, { due: number; run: () => void }>()
  const gate = new SafetyGate({
    enabled: () => true,
    currentGrant: () => controller.grant(),
    health: () => ({ tapActive, secureInput, human: false }),
    surface: () => surface,
    userForbiddenApps: () => userForbidden,
    mandatoryApps: () => mandatory,
    browserAllowed: () => false,
    hadSurfaceRead: () => false,
    consumeExecApproval: () => false,
  })

  const controller: SkybergaSessionController = new SkybergaSessionController({
    enabled: () => true,
    blockingReason: () => null,
    captureGate: (grant) => gate.capture(grant),
    actionGate: (intent) => gate.action(intent),
    observe: async () => null,
    dispatch: async () => 'not_dispatched',
    interrupt: async () => true,
    capturePointing: async () => null,
    confirmCrop() {},
    now: () => time,
    monotonicNow: () => time,
    setTimer: (run, delay) => {
      timers.set(++next, { due: time + delay, run })

      return next
    },
    clearTimer: (timer) => timers.delete(Number(timer)),
    pointPinCapture: {
      locate: async (_grant, _expected, requested) => {
        observations++

        return {
          bounds: requested ?? region,
          windowBounds,
          appName: ' Finder ',
          elementLabel: 'Save',
          geometryExpiresAt: time + 1000,
        }
      },
      crop: async (_grant, _expected, bounds, signal) => {
        if (crop) return crop(bounds, signal)
        const bytes = Buffer.from([8, 7, 6])

        buffers.push(bytes)

        return bytes
      },
    },
    pointReplyActions: {
      copy: (text) => copied.push(text),
      pasteFacts: () => {
        const live = gate.pointPasteTarget()

        return live && { ...live, allowed: live.allowed && permission }
      },
      preparePaste: async (text) => {
        duringPastePreparation?.()

        return () => {
          dispatched.push(text)

          return true
        }
      },
      openConversation: ({ conversationId, replyId }) =>
        opened.push(conversationId + ':' + replyId),
    },
  })
  const scope = () => {
    const { sessionId, generation } = controller.grant() as SkybergaGrant

    return { sessionId, generation }
  }

  return {
    controller,
    buffers,
    copied,
    dispatched,
    opened,
    scope,
    timers,
    observations: () => observations,
    start: () => controller.command(owner, { type: 'start', conversationId: owner.conversationId }),
    command: (type: 'stop' | 'pause', withScope = scope()) =>
      controller.command(owner, { ...withScope, type }),
    snapshot: () => controller.snapshot(owner)!,
    pin: async (
      input: Pick<PointPinCommand, 'type'> & { bounds?: PointBounds; pinId?: string },
      withScope = scope(),
    ) => {
      const result = await controller.pointPins(owner, { ...withScope, ...input })

      assert.ok(isPointPinResult(result))

      return result
    },
    reply: async (action: PointReplyCommand['action'], replyId = 'reply', withScope = scope()) => {
      const result = await controller.pointReply(owner, { ...withScope, replyId, action })

      assert.ok(isPointReplyResult(result))

      return result
    },
    crop: (adapter: typeof crop) => {
      crop = adapter
    },
    duringPastePreparation: (work: () => void) => {
      duringPastePreparation = work
    },
    surface: (patch: Partial<Surface> | null) => {
      surface = patch && { ...surface!, ...patch }
    },
    mandatory: (values: string[]) => {
      mandatory = values
    },
    forbidden: (values: string[]) => {
      userForbidden = values
    },
    secure: (enabled: boolean) => {
      secureInput = enabled
    },
    tap: (enabled: boolean) => {
      tapActive = enabled
    },
    permission: (enabled: boolean) => {
      permission = enabled
    },
    advance: (delta: number) => {
      time += delta
      for (const [id, timer] of timers)
        if (timer.due <= time) {
          timers.delete(id)
          timer.run()
        }
    },
  }
}

test('five pins preserve captures, remove renumbers them and exposes only detached previews', async () => {
  const r = rig()

  await r.start()
  const old = r.scope()

  r.controller.beginPointing()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(await r.pin({ type: 'addAxPin' }, old), { ok: false, error: 'stale_generation' })
  assert.deepEqual(await r.pin({ type: 'addRegionPin', bounds: { ...region, width: 15 } }), {
    ok: false,
    error: 'invalid_command',
  })
  r.controller.setPointDragRegion(r.scope(), region)
  assert.deepEqual(r.snapshot().dragRegion, region)
  assert.equal((await r.pin({ type: 'addAxPin' })).ok, true)
  assert.equal(r.snapshot().dragRegion, undefined)
  for (let i = 0; i < 4; i++)
    assert.equal((await r.pin({ type: 'addRegionPin', bounds: region })).ok, true)
  assert.deepEqual(await r.pin({ type: 'addAxPin' }), { ok: false, error: 'pin_limit' })
  assert.equal(r.observations(), 5)
  assert.deepEqual(
    r.snapshot().pins?.map((pin) => pin.index),
    [1, 2, 3, 4, 5],
  )
  const removed = r.snapshot().pins![1]!
  const copy = r.controller.readCropPreview(owner, removed.cropRef!)!

  assert.equal((await r.pin({ type: 'removePin', pinId: removed.pinId })).ok, true)
  assert.deepEqual(
    r.snapshot().pins?.map((pin) => pin.index),
    [1, 2, 3, 4],
  )
  assert.equal(r.controller.readCropPreview(owner, removed.cropRef!), null)
  assert.deepEqual([...copy], [8, 7, 6])
  assert.deepEqual([...r.buffers[1]!], [0, 0, 0])
  assert.deepEqual(await r.pin({ type: 'removePin', pinId: removed.pinId }), {
    ok: false,
    error: 'pin_not_found',
  })
  assert.ok((await r.pin({ type: 'clearPins' })).ok)
  assert.equal(r.snapshot().pins, undefined)
  assert.ok(r.buffers.every((bytes) => bytes.every((byte) => byte === 0)))
  assert.equal(r.timers.size, 0)
})

test('protected apps and Secure Input reject both kinds of pin before an AX read or pixel capture', async () => {
  const r = rig()

  await r.start()
  r.controller.beginPointing()
  await new Promise<void>((resolve) => setImmediate(resolve))
  for (const state of [
    () => r.surface({ bundleId: 'com.apple.keychainaccess' }),
    () => {
      r.surface({ bundleId: 'com.apple.finder' })
      r.forbidden(['com.apple.finder'])
    },
    () => {
      r.forbidden([])
      r.mandatory(['com.apple.finder'])
    },
    () => {
      r.mandatory([])
      r.secure(true)
    },
  ]) {
    state()
    assert.deepEqual(await r.pin({ type: 'addAxPin' }), { ok: false, error: 'policy_denied' })
    assert.deepEqual(await r.pin({ type: 'addRegionPin', bounds: region }), {
      ok: false,
      error: 'policy_denied',
    })
    assert.equal(r.controller.setPointDragRegion(r.scope(), region), false)
  }
  assert.equal(r.observations(), 0)
  assert.equal(r.buffers.length, 0)
})

test('changed or revoked target clears bytes from in-flight capture before publishing a pin', async () => {
  const r = rig()

  await r.start()
  r.controller.beginPointing()
  await new Promise<void>((resolve) => setImmediate(resolve))
  let resolve!: (bytes: Uint8Array) => void
  const capture = new Promise<Uint8Array>((accept) => {
    resolve = accept
  })
  const bytes = Buffer.from([1, 2, 3])

  r.crop(() => capture)
  const pending = r.pin({ type: 'addRegionPin', bounds: region })

  await new Promise<void>((resolve) => setImmediate(resolve))
  r.surface({ identity: 'other-window' })
  resolve(bytes)
  assert.deepEqual(await pending, { ok: false, error: 'target_changed' })
  assert.deepEqual([...bytes], [0, 0, 0])
  assert.equal(r.snapshot().pins, undefined)
})

for (const ending of ['expire', 'pause', 'stop'] as const) {
  test(ending + ' zeroes pin images and revokes their preview handles', async () => {
    const r = rig()

    await r.start()
    r.controller.beginPointing()
    await new Promise<void>((resolve) => setImmediate(resolve))
    assert.ok((await r.pin({ type: 'addAxPin' })).ok)
    const ref = r.snapshot().pins![0]!.cropRef!

    r.advance(59_999)
    assert.deepEqual([...(r.controller.readCropPreview(owner, ref) ?? [])], [8, 7, 6])
    if (ending === 'expire') r.advance(1)
    else await r.command(ending)
    assert.equal(r.controller.readCropPreview(owner, ref), null)
    assert.deepEqual([...r.buffers[0]!], [0, 0, 0])
    assert.equal(r.snapshot().pins, undefined)
    assert.equal(r.timers.size, 0)
  })
}

test('inline actions use the current reply text and conversation, never renderer input', async () => {
  const r = rig()

  await r.start()
  assert.equal(
    r.controller.setPointReply(
      r.scope(),
      { id: 'reply', text: 'a plain reply', createdAt: 10000, canPasteToTarget: true },
      window,
    ),
    true,
  )
  assert.equal((await r.reply('copy')).ok, true)
  assert.equal((await r.reply('open_conversation')).ok, true)
  assert.equal((await r.reply('paste_to_target')).ok, true)
  assert.deepEqual(r.copied, ['a plain reply'])
  assert.deepEqual(r.dispatched, ['a plain reply'])
  assert.deepEqual(r.opened, ['chat:reply'])
  assert.deepEqual(await r.reply('copy', 'different'), {
    ...r.scope(),
    replyId: 'different',
    action: 'copy',
    ok: false,
    reason: 'stale_reply',
  })
  const previous = r.scope()

  r.controller.beginPointing()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.deepEqual(await r.reply('paste_to_target', 'reply', previous), {
    ...previous,
    replyId: 'reply',
    action: 'paste_to_target',
    ok: false,
    reason: 'stale_generation',
  })
})

test('inline paste blocks every typed target failure without writing the clipboard or dispatching input', async () => {
  const r = rig()

  await r.start()
  const answer = { id: 'reply', text: 'a plain reply', createdAt: 10000, canPasteToTarget: true }

  assert.equal(r.controller.setPointReply(r.scope(), answer, window), true)
  const expectReason = async (reason: string) => {
    assert.deepEqual(await r.reply('paste_to_target'), {
      ...r.scope(),
      replyId: 'reply',
      action: 'paste_to_target',
      ok: false,
      reason,
    })
  }

  r.surface({ bundleId: 'com.apple.keychainaccess' })
  await expectReason('target_protected')
  r.surface({ bundleId: 'com.apple.finder' })
  r.secure(true)
  await expectReason('sensitive_input')
  r.secure(false)
  r.surface({ identity: 'other' })
  await expectReason('window_changed')
  r.surface({ identity: window.surfaceIdentity })
  r.permission(false)
  await expectReason('paste_not_allowed')
  r.permission(true)
  r.tap(false)
  await expectReason('paste_not_allowed')
  r.tap(true)
  r.duringPastePreparation(() => r.surface({ windowId: 999 }))
  await expectReason('window_changed')
  r.surface(null)
  await expectReason('target_unavailable')
  assert.deepEqual(r.copied, [])
  assert.deepEqual(r.dispatched, [])
})

test('Secure Input admission revokes pins and aborts a pending capture without a guard event', async () => {
  const r = rig()

  await r.start()
  r.controller.beginPointing()
  await new Promise<void>((resolve) => setImmediate(resolve))
  assert.equal((await r.pin({ type: 'addAxPin' })).ok, true)
  const before = r.snapshot()
  const ref = before.pins![0]!.cropRef!
  let finishCrop!: (bytes: Uint8Array) => void
  let captureSignal: AbortSignal | undefined

  r.crop(
    (_bounds, signal) =>
      new Promise((resolve) => {
        captureSignal = signal
        finishCrop = resolve
      }),
  )
  const pending = r.pin({ type: 'addRegionPin', bounds: region })

  await new Promise<void>((resolve) => setImmediate(resolve))

  r.secure(true)
  assert.deepEqual(await r.pin({ type: 'addAxPin' }), { ok: false, error: 'policy_denied' })
  assert.equal(r.snapshot().pins, undefined)
  assert.ok(r.snapshot().revision > before.revision)
  assert.equal(r.timers.size, 0)
  assert.equal(captureSignal?.aborted, true)
  r.secure(false)
  const late = Buffer.from([1, 2, 3])

  finishCrop(late)
  assert.deepEqual(await pending, { ok: false, error: 'cancelled' })
  assert.deepEqual([...late], [0, 0, 0])
  assert.deepEqual([...r.buffers[0]!], [0, 0, 0])
  assert.equal(r.controller.readCropPreview(owner, ref), null)
})
