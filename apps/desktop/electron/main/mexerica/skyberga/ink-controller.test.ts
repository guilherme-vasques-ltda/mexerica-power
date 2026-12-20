// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createInkController } from './ink-controller.ts'

import type { SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { InkOverlayOp, InkSurfaceFacts } from './ink-controller.ts'

const GRANT: SkybergaGrant = {
  sessionId: 'sess-1',
  generation: 1,
  userId: 'user-1',
  deviceId: 'mac-1',
  conversationId: 'conv-1',
  mode: 'show',
}

function makeController(overrides: Partial<InkSurfaceFacts> = {}) {
  const sent: InkOverlayOp[][] = []
  const clears: string[] = []
  const userClearEvents: { cleared: number; modelMessage: string }[] = []
  let activeCount = 0

  const state: InkSurfaceFacts = {
    enabled: true,
    paused: false,
    screenLocked: false,
    protectedApp: false,
    ownHud: false,
    activeGrant: GRANT,
    windowBounds: { x: 100, y: 50, width: 1000, height: 600 },
    displayId: 'display-1',
    negotiatedVersion: '1.5',
    resolveTarget: (ref) =>
      ref === '#save'
        ? { bounds: { x: 300, y: 200, width: 120, height: 36 }, allowed: true }
        : ref === '#protected'
          ? { bounds: { x: 10, y: 10, width: 50, height: 20 }, allowed: false }
          : null,
    ...overrides,
  }

  const controller = createInkController({
    facts: () => state,
    overlay: {
      async ink(ops) {
        sent.push([...ops])
        const drawnIds = ops.flatMap((op) => ('id' in op && op.op !== 'erase' ? [op.id] : []))
        const cleared = ops.some((op) => op.op === 'clear') ? activeCount : 0

        if (cleared > 0) activeCount = 0
        activeCount += drawnIds.length

        return { ok: true, drawnIds, erased: 0, cleared }
      },
      async clearInk(reason) {
        clears.push(reason)
        const cleared = activeCount

        activeCount = 0

        return { cleared }
      },
    },
    onUserClear: (event) => userClearEvents.push(event),
  })

  return { controller, state, sent, clears, userClearEvents }
}

test('draws arrows, targets and cards with coordinate mapping and notifies model on user clear', async () => {
  const { controller, sent, userClearEvents } = makeController()
  const result = await controller.submit(
    {
      frameId: 'f1',
      frameSize: { width: 1000, height: 600 },
      ops: [
        { op: 'arrow', id: 'a1', target: '#save', label: 'Click Save', keep: true },
        { op: 'card', id: 'c1', x: 100, y: 100, text: 'Save your changes' },
      ],
    },
    GRANT,
  )

  assert.equal(result.ok, true)
  if (result.ok) {
    assert.deepEqual(result.drawnIds, ['a1', 'c1'])
    assert.match(result.modelMessage, /drawn=2 \[a1, c1\]/)
  }
  assert.equal(sent.length, 1)
  const [arrowOp, cardOp] = sent[0]!

  assert.equal(arrowOp?.op, 'arrow')
  assert.equal(cardOp?.op, 'card')
  if (cardOp?.op === 'card') {
    assert.equal(cardOp.x, 200)
    assert.equal(cardOp.y, 150)
  }

  const cleared = await controller.clear('user')

  assert.equal(cleared.cleared, 2)
  assert.equal(userClearEvents.length, 1)
  assert.match(userClearEvents[0]!.modelMessage, /cleared 2 screen annotations/)
  assert.deepEqual(controller.budget(), { keepCount: 0, visibleCount: 0 })
})

test('permission matrix: blocks disabled flag, 1.4 peer, missing grant, paused, locked, protected app, own HUD and secret text', async () => {
  const req = { ops: [{ op: 'label', target: '#save', text: 'Click Save' }] }

  const disabled = await makeController({ enabled: false }).controller.submit(req, GRANT)

  assert.equal(disabled.ok, false)
  if (!disabled.ok) assert.equal(disabled.error, 'ink_unavailable')

  const v14Peer = await makeController({ negotiatedVersion: '1.4' }).controller.submit(req, GRANT)

  assert.equal(v14Peer.ok, false)
  if (!v14Peer.ok) assert.equal(v14Peer.error, 'ink_unavailable')

  const noGrant = await makeController().controller.submit(req, null)

  assert.equal(noGrant.ok, false)
  if (!noGrant.ok) assert.equal(noGrant.error, 'policy_denied')

  const paused = await makeController({ paused: true }).controller.submit(req, GRANT)

  assert.equal(paused.ok, false)
  if (!paused.ok) assert.equal(paused.error, 'ink_paused')

  const locked = await makeController({ screenLocked: true }).controller.submit(req, GRANT)

  assert.equal(locked.ok, false)
  if (!locked.ok) assert.equal(locked.error, 'computer_screen_locked')

  const protectedApp = await makeController({ protectedApp: true }).controller.submit(req, GRANT)

  assert.equal(protectedApp.ok, false)
  if (!protectedApp.ok) assert.equal(protectedApp.error, 'ink_target_not_allowed')

  const ownHud = await makeController({ ownHud: true }).controller.submit(req, GRANT)

  assert.equal(ownHud.ok, false)
  if (!ownHud.ok) assert.equal(ownHud.error, 'ink_target_not_allowed')

  const protectedTarget = await makeController().controller.submit(
    { ops: [{ op: 'box', target: '#protected' }] },
    GRANT,
  )

  assert.equal(protectedTarget.ok, false)
  if (!protectedTarget.ok) assert.equal(protectedTarget.error, 'ink_target_not_allowed')

  const secret = await makeController().controller.submit(
    { ops: [{ op: 'card', target: '#save', text: 'Digite sua senha agora' }] },
    GRANT,
  )

  assert.equal(secret.ok, false)
  if (!secret.ok) assert.equal(secret.error, 'ink_secret_request')
})
