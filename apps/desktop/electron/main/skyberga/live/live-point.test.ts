// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// Live as one agent: it points at a control with a short note, says on the step line what it is
// doing, and turns a refusal into a plain sentence in the app language.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { validateInkRequest } from '../../../../../../packages/skyberga/src/v1.5.ts'
import type { OverlayTarget, SkybergaGrant } from '../../../../../../packages/skyberga/src/v1.5.ts'
import { createCaptionHub } from './live-captions.ts'
import { LIVE_INDICATOR_COPY } from './live-indicator-copy.ts'
import type { Locale } from './live-indicator-copy.ts'
import { createLivePoint, pointOps } from './live-point.ts'
import type { LivePointSeen } from './live-point.ts'
import { makeLiveSnapshot } from './live-snapshot.ts'
import { LIVE_STEP_COPY, liveStepText } from './live-step-copy.ts'
import type { LiveStepLine } from './live-step-copy.ts'
import { actionOutcome, createLiveToolBridge } from './live-tool-bridge.ts'
import { POINT_NOTE_MAX } from './live-tools-schema.ts'
import { TOOL_REFUSALS } from './live-transport.ts'
import type { ToolOutcome } from './live-transport.ts'

const windowBounds = { x: 100, y: 50, width: 800, height: 600 }
const target: OverlayTarget = {
  appPid: 10,
  windowId: 20,
  appName: 'Notes',
  redactedWindowTitle: null,
  snapshotId: 'front',
  bounds: windowBounds,
  scale: 1,
  displayId: 'screen',
  semantic: { role: 'AXWindow', redactedLabel: '', hierarchy: [], relativeBounds: windowBounds },
}
const control: OverlayTarget = {
  ...target,
  bounds: { x: 400, y: 250, width: 80, height: 24 },
  semantic: {
    role: 'AXButton',
    redactedLabel: 'Enviar',
    hierarchy: ['AXWindow'],
    relativeBounds: { x: 300, y: 200, width: 80, height: 24 },
  },
}

/** Session snapshots as the session controller would publish them. */
function feed() {
  const listeners = new Set<(snapshot: LivePointSeen) => void>()

  return {
    subscribe(listener: (snapshot: LivePointSeen) => void) {
      listeners.add(listener)

      return () => listeners.delete(listener)
    },
    highlight(overlay: OverlayTarget, generation = 1) {
      for (const listener of listeners)
        listener({
          sessionId: 'session',
          generation,
          state: 'observing',
          activity: 'highlighting',
          overlay,
        })
    },
  }
}

function rig(mode: SkybergaGrant['mode'], submit: () => ToolOutcome = () => ({ ok: true })) {
  const grant: SkybergaGrant = {
    userId: 'u',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode,
  }
  const snapshot = makeLiveSnapshot(
    grant,
    1,
    {
      provider: 'gemini_live',
      credentialSource: 'byok',
      voiceEnabled: true,
      videoEnabled: false,
      maxFps: 0,
    },
    { speaking: false, muted: false, connecting: false, pause: null },
    { framesSent: 0, lastBargeInMs: 0 },
  )
  const sent: { action: string; label: string }[] = []
  const lines: LiveStepLine[] = []
  const drawn: { request: unknown; turnId: string }[] = []
  const sessions = feed()
  const point = createLivePoint({
    ink: {
      issue: async (_grant, turnId) => ({
        frameId: 'frame' + turnId.replaceAll('-', ''),
        windowId: target.windowId,
        frameSize: { width: 800, height: 600 },
      }),
      submit: async (request, _grant, turnId) => {
        drawn.push({ request, turnId })

        return {
          ok: true,
          drawnIds: ['ink-1', 'ink-2'],
          verbs: ['box', 'arrow'],
          erased: 0,
          cleared: 0,
          modelMessage: '',
        }
      },
    },
    sessions,
  })
  const bridge = createLiveToolBridge({
    context: () => ({ grant, allowAct: true, target }),
    submit: async (intent) => {
      sent.push({ action: intent.action, label: intent.target.semantic.redactedLabel })
      if (intent.action === 'show') point.forget()
      const outcome = submit()

      // The session controller highlights the control it resolved, then the show completes.
      if (outcome.ok && intent.action === 'show') sessions.highlight(control)

      return outcome
    },
    step: (_grant, line) => lines.push(line),
    point: point.draw,
    sketch: point.sketch,
  })
  let id = 0
  const call = (tool: 'show' | 'act' | 'draw', input: object) =>
    bridge(snapshot, grant, { id: 'c' + String(++id), tool, input }, new AbortController().signal)

  return { call, sent, lines, drawn }
}

for (const mode of ['show', 'act'] as const)
  test(`Live points at a control with a short note in ${mode === 'show' ? 'Show' : 'Act'}`, async () => {
    const r = rig(mode)

    assert.deepEqual(
      await r.call('show', { role: 'AXButton', label: 'Enviar', note: 'pode clicar aqui' }),
      { ok: true },
    )
    assert.deepEqual(r.sent, [{ action: 'show', label: 'Enviar' }])
    assert.equal(r.drawn.length, 1)
    const input = validateInkRequest(r.drawn[0]!.request)

    assert.ok(input.ok)
    assert.equal(input.request.windowId, 20)
    assert.deepEqual(
      input.request.ops.map((op) => op.op),
      ['box', 'arrow'],
    )
    assert.deepEqual(input.request.ops[0], { op: 'box', x: 300, y: 200, w: 80, h: 24 })
    assert.equal((input.request.ops[1] as { label?: string }).label, 'pode clicar aqui')
    assert.deepEqual(r.lines, [
      { kind: 'doing', doing: 'point', label: 'Enviar' },
      { kind: 'done' },
    ])
    // Without a note, show only highlights: no ink.
    assert.deepEqual(await r.call('show', { role: 'AXButton', label: 'Enviar' }), { ok: true })
    assert.equal(r.drawn.length, 1)
    assert.deepEqual(r.lines.at(-2), { kind: 'doing', doing: 'show', label: 'Enviar' })
  })

test('a protected app gets no ink, and the step line says why in plain words', async () => {
  const r = rig('show', () => actionOutcome({ status: 'failed', error: 'forbidden_surface' }))

  assert.deepEqual(await r.call('show', { role: 'AXButton', label: 'Pagar', note: 'aqui' }), {
    ok: false,
    reason: 'protected_app',
  })
  assert.equal(r.drawn.length, 0)
  assert.deepEqual(r.lines.at(-1), { kind: 'failed', reason: 'protected_app' })
  assert.equal(liveStepText(r.lines.at(-1)!, 'pt-BR'), 'Este app ou campo é protegido.')
})

test('a note that is long, empty or carries control or direction characters is refused', async () => {
  const r = rig('act')
  const bad = [
    'x'.repeat(POINT_NOTE_MAX + 1),
    '',
    ' aqui',
    'aqui\nali',
    'aqui\u0007',
    'aqui\u0085',
    'aqui\u202eila',
    'aqui\u2028',
    42,
  ]

  for (const note of bad)
    assert.deepEqual(
      await r.call('show', { role: 'AXButton', label: 'Enviar', note }),
      { ok: false, reason: 'invalid_request' },
      JSON.stringify(note),
    )
  assert.deepEqual(await r.call('act', { role: 'AXButton', label: 'Enviar', note: 'aqui' }), {
    ok: false,
    reason: 'invalid_request',
  })
  assert.equal(r.sent.length, 0)
  assert.equal(r.drawn.length, 0)
  assert.deepEqual(
    await r.call('show', { role: 'AXButton', label: 'Enviar', note: '🍊'.repeat(POINT_NOTE_MAX) }),
    { ok: true },
  )
})

test('the step line shows what runs, then the result, and never what is typed', async () => {
  const r = rig('act')
  const hub = createCaptionHub(() => true)
  const seen: string[] = []
  const grant = {
    userId: 'u',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'act',
  } as const

  hub.subscribe((caption) => {
    assert.equal(caption.kind, 'step')
    seen.push(caption.text)
  })
  const secret = 'senha 4111 1111 1111 1111'

  assert.deepEqual(
    await r.call('act', { role: 'AXTextField', label: 'Assunto', action: 'type', text: secret }),
    { ok: true },
  )
  assert.deepEqual(await r.call('act', { role: 'AXButton', label: 'Enviar' }), { ok: true })
  for (const line of r.lines) hub.step(grant, liveStepText(line, 'pt-BR'))
  assert.deepEqual(seen, ['Digitando…', 'Pronto', 'Clicando em Enviar', 'Pronto'])
  assert.ok(!seen.join(' ').includes('4111'))
})

test('a label with a card number or an email reaches the step line redacted', () => {
  const text = liveStepText(
    { kind: 'doing', doing: 'click', label: 'Pagar 4111 1111 1111 1111 ana@exemplo.com' },
    'pt-BR',
  )

  assert.ok(text.startsWith('Clicando em Pagar'))
  assert.ok(!text.includes('4111') && !text.includes('ana@'), text)
  assert.equal(liveStepText({ kind: 'doing', doing: 'click', label: '\u0007' }, 'en'), 'Clicking')
})

test('every locale says each step, the result and every refusal', () => {
  const locales = Object.keys(LIVE_INDICATOR_COPY) as Locale[]

  assert.deepEqual(Object.keys(LIVE_STEP_COPY).sort(), [...locales].sort())
  for (const locale of locales) {
    const words = LIVE_STEP_COPY[locale]

    assert.deepEqual(Object.keys(words.failed).sort(), [...TOOL_REFUSALS].sort(), locale)
    for (const reason of TOOL_REFUSALS) {
      const text = liveStepText({ kind: 'failed', reason }, locale)

      assert.ok(text.length > 0 && !text.includes('_'), `${locale} ${reason}`)
    }
    for (const [doing, template] of Object.entries(words.doing)) {
      const text = liveStepText({ kind: 'doing', doing: doing as 'click', label: 'Enviar' }, locale)

      assert.ok(!text.includes('{'), `${locale} ${doing}`)
      assert.equal(text.includes('Enviar'), template.includes('{label}'), `${locale} ${doing}`)
    }
    assert.ok(liveStepText({ kind: 'done' }, locale).length > 0)
  }
  assert.equal(
    liveStepText({ kind: 'doing', doing: 'point', label: 'Enviar' }, 'pt-BR'),
    'Apontando…',
  )
  assert.equal(
    liveStepText({ kind: 'failed', reason: 'show_mode' }, 'pt-BR'),
    'Esta sessão só mostra. Mude para Agir.',
  )
})

test('pointing draws nothing without a highlighted control, a ticket, or the same window', async () => {
  const grant: SkybergaGrant = {
    userId: 'u',
    conversationId: 'chat',
    deviceId: 'mac',
    sessionId: 'session',
    generation: 1,
    mode: 'show',
  }
  let drawn = 0
  const make = (windowId: number | null) => {
    const sessions = feed()
    const point = createLivePoint({
      ink: {
        issue: async () =>
          windowId === null
            ? null
            : { frameId: 'f1', windowId, frameSize: { width: 800, height: 600 } },
        submit: async () => {
          drawn++

          return {
            ok: true,
            drawnIds: ['ink-1'],
            verbs: [],
            erased: 0,
            cleared: 0,
            modelMessage: '',
          }
        },
      },
      sessions,
    })

    return { sessions, point }
  }
  const nothing = make(20)

  assert.equal(await nothing.point.draw(grant, 'aqui', 't1'), false)
  nothing.sessions.highlight(control, 2)
  assert.equal(await nothing.point.draw(grant, 'aqui', 't1'), false, 'another generation')
  nothing.sessions.highlight(control)
  nothing.point.forget()
  assert.equal(await nothing.point.draw(grant, 'aqui', 't1'), false, 'forgotten')
  for (const windowId of [null, 99]) {
    const r = make(windowId)

    r.sessions.highlight(control)
    assert.equal(await r.point.draw(grant, 'aqui', 't1'), false, String(windowId))
  }
  assert.equal(drawn, 0)
  const ok = make(20)

  ok.sessions.highlight(control)
  assert.equal(await ok.point.draw(grant, 'aqui', 't1'), true)
  assert.equal(drawn, 1)
  ok.point.dispose()
  ok.point.forget()
  ok.sessions.highlight(control)
  assert.equal(await ok.point.draw(grant, 'aqui', 't1'), false, 'disposed')
})

test('the arrow stays inside the window frame at every edge', () => {
  const frame = { width: 800, height: 600 }

  for (const bounds of [
    { x: 0, y: 0, width: 30, height: 20 },
    { x: 780, y: 590, width: 100, height: 60 },
    { x: -50, y: -10, width: 40, height: 40 },
  ]) {
    const ops = pointOps(bounds, frame, 'aqui')

    assert.ok(validateInkRequest({ frameId: 'f1', windowId: 20, frameSize: frame, ops }).ok)
  }
})

test('Live draws freely over the window in front, on the picture it saw', async () => {
  const r = rig('show')
  const shapes = [
    { shape: 'circle', points: [300, 250, 100, 500] },
    { shape: 'arrow', points: [0, 0, 1000, 1000], text: 'aqui' },
    { shape: 'pen', points: [0, 500, 500, 500, 1000, 250] },
    { shape: 'text', points: [1000, 1000], text: 'Comece por aqui' },
  ]

  assert.deepEqual(await r.call('draw', { shapes }), { ok: true })
  assert.deepEqual(r.sent, [], 'drawing never goes through an action')
  const input = validateInkRequest(r.drawn[0]!.request)

  assert.ok(input.ok, input.ok ? '' : input.detail)
  assert.deepEqual(input.request.ops, [
    { op: 'ellipse', x: 80, y: 150, w: 160, h: 150 },
    { op: 'arrow', x1: 0, y1: 0, x2: 800, y2: 600, label: 'aqui' },
    {
      op: 'stroke',
      points: [
        { x: 0, y: 300 },
        { x: 400, y: 300 },
        { x: 800, y: 150 },
      ],
    },
    { op: 'text', x: 800, y: 600, text: 'Comece por aqui' },
  ])
  assert.deepEqual(r.lines, [{ kind: 'doing', doing: 'draw', label: '' }, { kind: 'done' }])
})

test('a malformed drawing is refused whole and nothing reaches the screen', async () => {
  const r = rig('act')
  const box = { shape: 'box', points: [1, 1, 2, 2] }

  for (const shapes of [
    [],
    Array(9).fill(box),
    [{ shape: 'star', points: [1, 1, 2, 2] }],
    [{ shape: 'box', points: [1, 1, 2] }],
    [{ shape: 'box', points: [1, 1, 2, 1001] }],
    [{ shape: 'box', points: [1, 1, 2, 2], url: 'x' }],
    [{ shape: 'text', points: [1, 1] }],
    [{ shape: 'text', points: [1, 1], text: 'a\u202eb' }],
    [box, { shape: 'pen', points: [1, 1] }],
  ])
    assert.deepEqual(await r.call('draw', { shapes }), { ok: false, reason: 'invalid_request' })
  assert.equal(r.drawn.length, 0)
})
