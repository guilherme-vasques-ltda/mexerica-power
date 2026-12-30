// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { POINT_MS, pointAtText } from './point-text.ts'
import { createQuickHostHooks } from './quick-host.ts'

import type { OcrLabel } from './label-match.ts'

type Core = Parameters<typeof pointAtText>[0]

function rig() {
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
      windowFrame: { x: 100, y: 50, width: 800, height: 600 },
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
        frameSize: { width: 800, height: 600 },
      }),
      submit: async (
        request: Record<string, unknown>,
        _: unknown,
        _turn: unknown,
        holdMs: unknown,
      ) => {
        drawn.push({ request, holdMs })

        return { ok: true }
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
