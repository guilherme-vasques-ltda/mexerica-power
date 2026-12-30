// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { clickHere, clicksHere, createPointed } from './click-here.ts'
import { isClosedCommand } from './voice/closed.ts'
import { evaluateVoiceUtterance } from './voice/veto.ts'

import type { AxQuery, AxSnapshot } from './ax-resolver.ts'

const grant = {
  userId: 'fixture-owner',
  conversationId: 'fixture-chat',
  deviceId: 'fixture-mac',
  sessionId: 'fixture-session',
  generation: 1,
  mode: 'act' as 'act' | 'show',
}

test('only words that name nothing are about what is under the mouse', () => {
  for (const [text, button] of [
    ['clica nisso', 'left'],
    ['Clica aí.', 'left'],
    ['clique neste botão', 'left'],
    ['click this', 'left'],
    ['click on that link', 'left'],
    ['clica com o botão direito aqui', 'right'],
    ['right-click here', 'right'],
    ['clica duas vezes nisso', 'double'],
  ] as const) {
    assert.equal(clicksHere(text), button, text)
    assert.equal(isClosedCommand(text), true, text)
    assert.equal(evaluateVoiceUtterance(text).kind, 'direct', text)
  }
  for (const text of ['clica em Salvar', 'clica', 'click this and then save', 'clica aqui não'])
    assert.equal(clicksHere(text), null, text)
})

const node = (index: number, role: string, label: string, x: number, depth = 1) => ({
  index,
  parent_index: depth ? 0 : null,
  depth,
  role,
  label,
  enabled: true,
  frame: depth ? { x, y: 100, width: 80, height: 30 } : { x: 0, y: 0, width: 800, height: 600 },
  element_token: `snap:${String(index)}`,
})
const snapshot: AxSnapshot = {
  snapshot_id: 'snap',
  pid: 7,
  window_id: 1,
  frontmost: true,
  observedAt: 0,
  surfaceIdentity: 'fixture-window',
  windowFrame: { x: 0, y: 0, width: 800, height: 600 },
  displayId: '1',
  scale: 1,
  appName: 'Fixture',
  windowTitle: 'Fixture',
  nodes: [
    node(0, 'AXWindow', 'Fixture', 0, 0),
    node(1, 'AXButton', 'Abrir', 100),
    node(2, 'AXButton', 'Abrir', 300),
    node(3, 'AXSecureTextField', 'Senha', 500),
  ],
}
const query = (requestId: string): AxQuery => ({
  grant,
  requestId,
  action: 'click',
  floor: 'approval',
  role: 'AXWindow',
  label: '',
})

test('the control under the mouse is chosen among others with the same name', async () => {
  const pointed = createPointed(() => assert.fail('no model is asked'))
  const { signal } = new AbortController()
  const at = (x: number, y = 110) =>
    pointed.at('here', { x, y }, () => pointed.resolver.resolve(snapshot, query('here'), signal))
  const second = await at(320)

  assert.ok('target' in second)
  assert.equal(second.target.token, 'snap:2')
  assert.equal(second.risk, 'approval')
  // An empty part of the window, a password field and a place outside it.
  for (const place of [await at(320, 400), await at(520), await at(2000)])
    assert.deepEqual(place, { error: 'target_not_found' })
  // Any other step is still found by its name, also after this one is over.
  const named = await pointed.resolver.resolve(snapshot, query('here'), signal)

  assert.ok('target' in named)
  assert.equal(named.target.token, 'snap:0')
})

function rig(result: object = { status: 'completed' }) {
  const state = {
    mode: 'act' as 'act' | 'show',
    session: 'idle',
    gate: 'allowed',
    instant: true,
    late: 0,
    fronts: [] as (string | null)[],
    cursor: { x: 320, y: 110 },
    metadata: 'fixture-window',
    current: true,
    pending: true,
    denied: 0,
  }
  const sent: { action: string; args: object }[] = []
  const over: string[] = []
  const window = { windowId: 1, appPid: 7, identity: 'fixture-window' }
  const now = () => ({ ...grant, mode: state.mode })
  const core = {
    values: () => ({ enabled: true, quick: { enabled: true, instant: state.instant } }),
    controller: {
      grant: now,
      snapshot: () => ({ state: state.session }),
      signalFor: () => new AbortController().signal,
    },
    current: () => state.current,
    lookInFront: async () => {
      const identity = state.fronts.length ? state.fronts.shift()! : window.identity

      return identity && { ...window, identity, appName: 'Safari', bundleId: 'com.apple.Safari' }
    },
    driver: {
      metadata: () => ({
        ...window,
        identity: state.metadata,
        displayId: '1',
        scale: 1,
        windowFrame: snapshot.windowFrame,
        appName: 'Fixture',
      }),
    },
    pointed: createPointed(() => assert.fail('no model is asked')),
    runtime: {
      checkCapture: () => ({
        kind: state.late-- > 0 ? 'comm_error' : state.denied-- > 0 ? 'policy_denied' : state.gate,
        surface: window,
      }),
      submit: async (intent: { action: string; args: object }) => {
        sent.push(intent)

        return result
      },
      finishTurn: (_grant: unknown, turnId: string) => {
        over.push(turnId)
      },
    },
  }

  return {
    state,
    sent,
    over,
    ask: (text: string) =>
      clickHere(
        core as unknown as Parameters<typeof clickHere>[0],
        text,
        async () => ({ ...state.cursor }),
        () => state.pending,
      ),
  }
}

test('it is one ordinary click, and says what to do when there is nothing there', async () => {
  const f = rig()

  assert.equal(await f.ask('explica isso'), null)
  assert.deepEqual(await f.ask('clica nisso'), { handled: true, ok: true, intent: 'click_label' })
  assert.deepEqual(
    f.sent.map(({ action, args }) => [action, args]),
    [['click', { button: 'left' }]],
  )
  assert.equal(f.over.length, 1)
  for (const [error, code] of [
    ['target_not_found', 'quick_point_first'],
    ['policy_denied', 'quick_protected_app'],
    ['cancelled', 'quick_review_cancelled'],
  ] as const) {
    const said = await rig({ status: 'failed', error }).ask('clica nisso')

    assert.ok(said?.handled && !said.ok)
    assert.equal(said.error, code)
  }
})

test('it clicks nothing in Show me, paused, over a protected app or with the commands off', async () => {
  for (const [change, error] of [
    [{ mode: 'show' }, 'quick_not_allowed'],
    [{ session: 'paused_human' }, 'quick_paused'],
    [{ gate: 'policy_denied' }, 'quick_protected_app'],
    [{ instant: false }, null],
  ] as const) {
    const f = rig()

    Object.assign(f.state, change)
    const said = await f.ask('clica nisso')

    assert.equal(said?.handled && !said.ok ? said.error : said, error)
    assert.equal(f.sent.length, 0)
  }
})

test('a window that does not answer at first is asked again, and only a few times', async () => {
  const slow = rig()

  slow.state.late = 2
  assert.equal((await slow.ask('clica nisso'))?.handled, true)
  assert.equal(slow.sent.length, 1)

  const silent = rig()

  silent.state.late = 10
  assert.deepEqual(await silent.ask('clica nisso'), {
    handled: true,
    ok: false,
    intent: 'click_label',
    error: 'quick_point_first',
  })
  assert.equal(silent.sent.length, 0)
  assert.equal(silent.state.late, 7)
})

test('the click is not sent to a window that took the place of the first one', async () => {
  for (const fronts of [['fixture-window', 'other'], ['other'], ['fixture-window', null], [null]]) {
    const moved = rig()

    moved.state.late = 1
    moved.state.fronts = fronts
    const result = await moved.ask('clica nisso')

    assert.equal(result?.handled && result.ok, false)
    assert.equal(moved.sent.length, 0)
  }
})

test('only the pending click at the original cursor and tab may survive the wait', async () => {
  for (const changed of [
    { cursor: { x: 120, y: 110 } },
    { metadata: 'other-tab' },
    { instant: false },
    { pending: false },
    { current: false },
    { session: 'paused_human' },
  ]) {
    const r = rig()

    r.state.late = 1
    const asked = r.ask('clica nisso')

    await new Promise((resolve) => setImmediate(resolve))
    Object.assign(r.state, changed)
    await asked
    assert.equal(r.sent.length, 0, JSON.stringify(changed))
  }
})

test('the gate may recover but a click already submitted is never repeated', async () => {
  const r = rig({ status: 'failed', error: 'policy_denied' })

  r.state.denied = 1
  const result = await r.ask('clica nisso')

  assert.ok(result?.handled && !result.ok && result.error === 'quick_protected_app')
  assert.equal(r.sent.length, 1)
})
