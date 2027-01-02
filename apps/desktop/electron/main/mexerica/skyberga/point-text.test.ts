// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { validateInkRequest } from '../../../../../../packages/skyberga/src/v1.5.ts'

import { POINT_MS, pointAtText } from './point-text.ts'
import { createQuickHostHooks } from './quick-host.ts'

import type { OcrLabel } from './label-match.ts'

type Core = Parameters<typeof pointAtText>[0]
type Arrow = { op: 'arrow'; x1: number; y1: number; x2: number; y2: number; label?: string }
type Outline = { op: 'box' | 'ellipse'; x: number; y: number; w: number; h: number }
type Rect = OcrLabel['rect']

function rig(width = 800, height = 600) {
  const surface = { identity: 'w', appPid: 7, windowId: 3 }
  const state = {
    mode: 'show',
    live: true,
    gate: 'allowed',
    windowId: 3,
    reads: 0,
    onRead: () => {},
    quick: { enabled: true, instant: true, ink: true },
    labels: [{ text: 'Salvar', windowId: 3, rect: { x: 300, y: 200, width: 60, height: 20 } }] as
      OcrLabel[] | null,
  }
  const drawn: { request: Record<string, unknown>; holdMs: unknown }[] = []
  const grant = () => ({ sessionId: 's1', generation: 1, mode: state.mode })
  const core = {
    values: () => ({ enabled: true, quick: state.quick, userApps: [] }),
    current: () => state.live,
    controller: { grant, signalFor: () => new AbortController().signal },
    runtime: { checkCapture: () => ({ kind: state.gate, surface }) },
    lookInFront: async () => ({
      ...surface,
      windowFrame: { x: 100, y: 50, width, height },
    }),
    ocr: async () => {
      state.reads++
      state.onRead()

      return state.labels
        ? { ok: true, observationId: 'o', labels: state.labels }
        : { ok: false, error: 'quick_unsupported' }
    },
    ink: {
      issue: async () => ({
        frameId: 'f'.repeat(32),
        windowId: state.windowId,
        frameSize: { width, height },
      }),
      submit: async (
        request: Record<string, unknown>,
        _: unknown,
        _turn: unknown,
        holdMs: unknown,
      ) => {
        drawn.push({ request, holdMs })

        return { ok: true, drawnIds: (request.ops as unknown[]).map((_, index) => String(index)) }
      },
    },
  } as unknown as Core

  return { core, state, drawn }
}

test('points at the words inside the window, in Show me too, long enough to read', async () => {
  const { core, drawn } = rig()

  assert.equal(await pointAtText(core, 'onde está Salvar?'), true)
  assert.equal(await pointAtText(core, 'circula Salvar'), true)
  const [first, second] = drawn.map(({ request }) => request.ops as Record<string, unknown>[])

  assert.deepEqual(first?.[0], { op: 'box', x: 194, y: 144, w: 72, h: 32 })
  assert.equal(first?.[1]?.op, 'arrow')
  assert.equal(first?.[1]?.label, 'Salvar')
  assert.equal(second?.[0]?.op, 'ellipse')
  assert.equal(drawn[0]?.holdMs, POINT_MS)
})

function words(text: string, x: number, y: number, width: number, height = 20): OcrLabel {
  return { text, windowId: 3, rect: { x: x + 100, y: y + 50, width, height } }
}

test('a read-only arrow prefers the named control and never falls back to a sentence', async () => {
  const { core, drawn, state } = rig()
  const prompt = 'mostre onde clico para salvar'
  const annotation = {
    allowed: () => true,
    expected: { identity: 'w', appPid: 7, windowId: 3 },
    frame: { x: 100, y: 50, width: 800, height: 600 },
    labels: [words('Salvar', 300, 200, 60)],
  }

  state.labels = [words('Relatório pronto para salvar', 20, 40, 180)]
  assert.equal(await pointAtText(core, prompt, annotation), true)
  assert.equal(state.reads, 0)
  const [outline, arrow] = drawn[0]!.request.ops as [Outline, Arrow & { straight: boolean }]

  assert.deepEqual(outline, { op: 'box', x: 294, y: 194, w: 72, h: 32 })
  assert.equal(arrow.straight, false)
  assert.equal(arrow.label, undefined)
  assert.equal(await pointAtText(core, prompt, { ...annotation, labels: [] }), false)
  assert.equal(drawn.length, 1)
})

test('moving the window after reading the named control invalidates its geometry', async () => {
  const { core, drawn } = rig()

  assert.equal(
    await pointAtText(core, 'mostre onde clico para salvar', {
      allowed: () => true,
      expected: { identity: 'w', appPid: 7, windowId: 3 },
      frame: { x: 120, y: 50, width: 800, height: 600 },
      labels: [words('Salvar', 300, 200, 60)],
    }),
    false,
  )
  assert.equal(drawn.length, 0)
})

test('routes a curved arrow above the target when another button is alongside it', async () => {
  const { core, drawn } = rig(390, 205)
  const labels = [words('Revisar', 151, 157, 78, 28), words('Salvar', 265, 157, 95, 28)]

  assert.equal(
    await pointAtText(core, 'mostre onde clico para salvar', {
      allowed: () => true,
      expected: { identity: 'w', appPid: 7, windowId: 3 },
      frame: { x: 100, y: 50, width: 390, height: 205 },
      labels,
    }),
    true,
  )
  const [, arrow] = drawn[0]!.request.ops as [Outline, Arrow]

  assert.equal(arrow.op, 'arrow')
  assert.ok(arrow.y1 < arrow.y2)
  assert.ok(arrow.y2 < 157)
})

test('never outlines a control covered by the floating bar', async () => {
  const { core, drawn } = rig()

  assert.equal(
    await pointAtText(core, 'mostre onde clico para salvar', {
      allowed: () => true,
      expected: { identity: 'w', appPid: 7, windowId: 3 },
      frame: { x: 100, y: 50, width: 800, height: 600 },
      labels: [words('Salvar', 300, 200, 60)],
      hud: () => ({ x: 380, y: 242, width: 120, height: 48 }),
    }),
    false,
  )
  assert.equal(drawn.length, 0)
})

test('a note and its curved arrow are submitted together near the requested control', async () => {
  const { core, drawn } = rig(390, 205)
  const labels = [words('Revisar', 151, 157, 78, 28), words('Salvar', 265, 157, 95, 28)]

  assert.equal(
    await pointAtText(core, 'mostre onde clico para salvar', {
      allowed: () => true,
      expected: { identity: 'w', appPid: 7, windowId: 3 },
      frame: { x: 100, y: 50, width: 390, height: 205 },
      labels,
      note: 'Clique aqui para salvar',
    }),
    true,
  )
  const ops = drawn[0]?.request.ops as { op: string; text?: string }[]

  assert.deepEqual(
    ops.map(({ op }) => op),
    ['box', 'arrow', 'text'],
  )
  assert.equal(ops[2]?.text, 'Clique aqui para salvar')
})

function arrowPillOverlap(arrow: Arrow, target: Rect, width: number, height: number) {
  if (!arrow.label) return 0
  const w = Math.min(260, Math.max(56, Array.from(arrow.label).length * 7.5 + 22))
  const x = Math.min(Math.max(4, arrow.x1), Math.max(4, width - w - 4))
  const y = Math.min(Math.max(4, arrow.y1 - 24), Math.max(4, height - 26))

  return (
    Math.max(0, Math.min(x + w, target.x + target.width) - Math.max(x, target.x)) *
    Math.max(0, Math.min(y + 24, target.y + target.height) - Math.max(y, target.y))
  )
}

test('a label at the top never covers the words the arrow points at', async () => {
  const { core, state, drawn } = rig(900, 580)

  state.labels = [words('Observações', 240, 7, 103)]
  assert.equal(await pointAtText(core, 'onde está Observações?'), true)
  const ops = drawn[0]!.request.ops as [Outline, Arrow]

  assert.equal(ops.length, 2)
  assert.equal(arrowPillOverlap(ops[1], { x: 240, y: 7, width: 103, height: 20 }, 900, 580), 0)
  assert.equal(ops[1].label, undefined)
})

test('four matches keep one outline and arrow each, without four copies of the same label', async () => {
  const { core, state, drawn } = rig(900, 580)
  const corners = [
    [3, 7],
    [792, 7],
    [3, 552],
    [792, 552],
  ] as const

  state.labels = corners.map(([x, y]) => words('Opções gerais', x, y, 105))
  assert.equal(await pointAtText(core, 'circula Opções gerais'), true)
  const request = drawn[0]!.request
  const ops = request.ops as [Outline, Arrow, Outline, Arrow, Outline, Arrow, Outline, Arrow]

  assert.equal(ops.length, 8)
  assert.equal(drawn[0]!.holdMs, 6000)
  assert.equal(validateInkRequest(request).ok, true)
  for (const [i, [x, y]] of corners.entries()) {
    const outline = ops[i * 2]! as Outline
    const arrow = ops[i * 2 + 1]! as Arrow

    assert.equal(outline.op, 'box')
    assert.ok(outline.x <= x && outline.x + outline.w >= x + 105)
    assert.ok(outline.y <= y && outline.y + outline.h >= y + 20)
    assert.equal(arrow.op, 'arrow')
    assert.equal(arrow.label, undefined)
  }
  state.labels.push(words('Opções gerais', 350, 240, 105))
  assert.equal(await pointAtText(core, 'circula Opções gerais'), false)
  assert.equal(drawn.length, 1)
})

test('a circle encloses every corner of a long line and its arrow stops outside the outline', async () => {
  const { core, state, drawn } = rig(900, 580)
  const text = 'Preferências de exportação do relatório semanal'

  state.labels = [words(text, 320, 200, 360)]
  assert.equal(await pointAtText(core, `circula ${text}`), true)
  const [ellipse, arrow] = drawn[0]!.request.ops as [Outline, Arrow]
  const rx = ellipse.w / 2
  const ry = ellipse.h / 2
  const cx = ellipse.x + rx
  const cy = ellipse.y + ry

  assert.equal(ellipse.op, 'ellipse')
  for (const x of [320, 680])
    for (const y of [200, 220]) assert.ok(((x - cx) / rx) ** 2 + ((y - cy) / ry) ** 2 < 1)
  assert.equal(arrow.op, 'arrow')
  assert.ok(
    arrow.x2 <= ellipse.x - 4 ||
      arrow.x2 >= ellipse.x + ellipse.w + 4 ||
      arrow.y2 <= ellipse.y - 4 ||
      arrow.y2 >= ellipse.y + ellipse.h + 4,
  )
})

test('nearby matches stay distinct even if a large ellipse or arrow would reach the next one', async () => {
  const { core, state, drawn } = rig(900, 580)

  state.labels = [words('Opções gerais', 210, 200, 105), words('Opções gerais', 337, 200, 105)]
  assert.equal(await pointAtText(core, 'circula Opções gerais'), true)
  const [first, firstArrow, second, secondArrow] = drawn[0]!.request.ops as [
    Outline,
    Arrow,
    Outline,
    Arrow,
  ]

  assert.equal(first.op, 'box')
  assert.equal(second.op, 'box')
  assert.equal(firstArrow.op, 'arrow')
  assert.equal(secondArrow.op, 'arrow')
  assert.equal(firstArrow.label, undefined)
  assert.equal(secondArrow.label, undefined)
  assert.ok(Math.max(firstArrow.x1, firstArrow.x2) < first.x)
  assert.ok(Math.min(secondArrow.x1, secondArrow.x2) > second.x + second.w)
})

test('losing the permission during the reading stops the next one and the drawing', async () => {
  for (const labels of [[], rig().state.labels]) {
    const { core, state, drawn } = rig()

    state.labels = labels
    state.onRead = () => {
      state.gate = 'protected'
    }
    assert.equal(await pointAtText(core, 'onde está Salvar?'), false)
    assert.equal(state.reads, 1)
    assert.equal(drawn.length, 0)
  }
})

test('reads nothing without permission and draws nothing it did not find', async () => {
  const cases: [string, Partial<ReturnType<typeof rig>['state']>, number][] = [
    ['instant commands off', { quick: { enabled: true, instant: false, ink: true } }, 0],
    ['drawings off', { quick: { enabled: true, instant: true, ink: false } }, 0],
    ['background', { mode: 'background' }, 0],
    ['session over', { live: false }, 0],
    ['protected window', { gate: 'protected' }, 0],
    ['reader refused', { labels: null }, 2],
    ['not on screen', { labels: [] }, 2],
    ['another window came to the front', { windowId: 4 }, 1],
  ]

  for (const [name, change, reads] of cases) {
    const { core, state, drawn } = rig()

    Object.assign(state, change)
    assert.equal(await pointAtText(core, 'onde está Salvar?'), false, name)
    assert.equal(state.reads, reads, name)
    assert.equal(drawn.length, 0, name)
  }
  const shown = rig()

  shown.state.labels = []
  assert.equal(await pointAtText(shown.core, 'mostra Salvar'), false)
  assert.equal(shown.state.reads, 1)
  const other = rig()

  assert.equal(await pointAtText(other.core, 'explica esta tela'), false)
  assert.equal(other.state.reads, 0)
})

test('"again" after pointing is answered in the panel and never reaches the Bot', async () => {
  const { core, drawn } = rig()
  const hooks = createQuickHostHooks(core as Parameters<typeof createQuickHostHooks>[0])

  assert.deepEqual(await hooks.onQuickText('onde está Salvar?'), {
    handled: true,
    ok: true,
    intent: 'point',
  })
  assert.deepEqual(await hooks.onQuickText('de novo'), {
    handled: true,
    ok: false,
    intent: 'control',
    error: 'quick_not_repeated',
  })
  assert.equal(drawn.length, 1)
})
