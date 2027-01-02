// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { parseInstantCommand } from './instant.ts'
import { createQuickHostHooks } from './quick-host.ts'
import { paceOf } from './scroll-words.ts'
import { isClosedCommand } from './voice/closed.ts'
import { evaluateVoiceUtterance } from './voice/veto.ts'
import { refused, toolDone } from '../../skyberga/live/live-transport.ts'

import type { LiveDirectStep, StillThere } from './live-actions.ts'
import type { Surface } from './safety-gate.ts'
import type { ToolOutcome } from '../../skyberga/live/live-transport.ts'

const settle = (ms = 5) => new Promise((resolve) => setTimeout(resolve, ms))

test('asking to go on until told to stop is one command, in both languages', () => {
  for (const [text, direction] of [
    ['continua rolando até eu falar pare', 'down'],
    ['Continua rolando até eu falar "pare".', 'down'],
    ['rola até eu mandar parar', 'down'],
    ['vai descendo', 'down'],
    ['continua subindo até eu dizer para', 'up'],
    ['rola para cima sem parar', 'up'],
    ['keep scrolling until I say stop', 'down'],
    ['keep scrolling up', 'up'],
    ['scroll down until I tell you to stop', 'down'],
  ] as const) {
    const intent = parseInstantCommand(text)

    assert.ok(intent?.kind === 'scroll' && intent.keep, text)
    assert.equal(intent.direction, direction, text)
    assert.equal(isClosedCommand(text), true, text)
    assert.notEqual(evaluateVoiceUtterance(text).kind, 'vetoed', text)
    assert.notEqual(evaluateVoiceUtterance(text).kind, 'local_control', text)
  }
  for (const text of ['rola para baixo', 'scroll down', 'desce'])
    assert.ok(!(parseInstantCommand(text) as { keep?: true }).keep, text)
  for (const text of ['continua rolando até achar o preço', 'keep scrolling until you see a cat'])
    assert.equal(parseInstantCommand(text), null, text)
  assert.equal(paceOf('Mais rápido.'), 1)
  assert.equal(paceOf('slow down'), -1)
  assert.equal(paceOf('mais rápido que ontem'), null)
})

function rig(answer: () => ToolOutcome = () => toolDone, snapshot = () => ({ state: 'idle' })) {
  const grant = {
    userId: 'fixture-owner',
    conversationId: 'fixture-chat',
    deviceId: 'fixture-mac',
    sessionId: 'fixture-session',
    generation: 1,
    mode: 'act',
  }
  const window = {
    windowId: 1,
    appPid: 7,
    identity: 'fixture-window',
    appName: 'Safari',
    bundleId: 'com.apple.Safari',
    pages: ['https://example.org/'],
  }
  const live = new AbortController()
  const state = {
    step: null as string | null,
    hold: false,
    pauses: 0,
    front: window,
    look: undefined as Promise<void> | undefined,
  }
  const amounts: number[] = []
  const keys: string[] = []
  let go: (() => void) | undefined
  const core = {
    values: () => ({ enabled: true, quick: { enabled: true, instant: true }, userApps: [] }),
    active: () => grant,
    current: () => true,
    controller: {
      grant: () => grant,
      snapshot,
      signalFor: () => live.signal,
    },
    lookInFront: async () => {
      await state.look

      return state.front
    },
    runtime: {
      checkCapture: () => ({ kind: 'allowed', surface: state.front }),
      quickInput: async () => 'sent',
    },
    ink: { clear: () => ({ cleared: 0 }) },
    work: {
      activity: () => state,
      step(step: string | null, { hold = false } = {}) {
        state.step = step
        state.hold = hold
      },
      pause() {
        state.pauses++
      },
      paused: () => false,
      async checkpoint(from: typeof grant, signal: AbortSignal) {
        if (go)
          await new Promise<void>((resolve) => {
            go = resolve
          })

        return signal.aborted ? null : { grant: from, lookAgain: false }
      },
    },
  }
  const hooks = createQuickHostHooks(
    core as unknown as Parameters<typeof createQuickHostHooks>[0],
    undefined,
    { resolve: async () => null, open: async () => {} },
    'darwin',
    { change: async () => 'done', undo: async () => null },
    async (step: LiveDirectStep, _grant, _signal, there?: StillThere) => {
      if (!(await there?.(state.front as Surface))) return refused('target_changed')
      if (step.action === 'keys') keys.push(step.keys)
      if (step.action === 'window_scroll')
        amounts.push(step.direction === 'up' ? -step.amount : step.amount)

      return answer()
    },
  )

  return {
    hooks,
    state,
    amounts,
    keys,
    hold() {
      go = () => {}
    },
    release() {
      const next = go

      go = undefined
      next?.()
    },
  }
}

test('it scrolls on by itself, and "pare" ends it without leaving the session paused', async () => {
  const f = rig()
  const result = await f.hooks.onQuickText('continua rolando até eu falar pare')

  assert.deepEqual(result, { handled: true, ok: true, intent: 'scroll' })
  assert.equal(f.state.hold, true)
  await settle(800)
  assert.ok(f.amounts.length >= 2, String(f.amounts.length))
  await f.hooks.control('pause')
  const count = f.amounts.length

  assert.equal(f.state.step, null)
  await settle(500)
  assert.equal(f.amounts.length, count)
  assert.equal(f.state.pauses, 0)
  // With nothing scrolling, the same word pauses the session as always.
  await f.hooks.control('pause')
  assert.equal(f.state.pauses, 1)
})

test('starting an annotation stops the old continuous scroll before drawing', async () => {
  const f = rig()

  assert.deepEqual(await f.hooks.onQuickText('continua rolando até eu falar pare'), {
    handled: true,
    ok: true,
    intent: 'scroll',
  })
  assert.equal(f.state.hold, true)
  f.hooks.forget({ blockRepeat: true })
  assert.equal(f.state.step, null)
  const count = f.amounts.length

  await settle(500)
  assert.equal(f.amounts.length, count)
})

test('what is asked while it still looks at the window keeps the scroll from starting', async () => {
  for (const next of ['cancela', 'explique esta página', 'próxima aba']) {
    const f = rig()
    let seen = () => {}

    f.state.look = new Promise((resolve) => {
      seen = resolve
    })
    const asked = f.hooks.onQuickText('continua rolando até eu falar pare')

    await settle(20)
    const other = f.hooks.onQuickText(next)

    await settle(20)
    seen()
    const result = await asked

    await other
    assert.equal(result.handled && result.ok, false, next)
    await settle(500)
    assert.deepEqual(f.amounts, [], next)
    assert.equal(f.state.step, null, next)
  }
})

test('"mais rápido" and "mais devagar" change the pace, only while it scrolls', async () => {
  const f = rig()

  assert.deepEqual(await f.hooks.onQuickText('mais rápido'), { handled: false })
  await f.hooks.onQuickText('keep scrolling up')
  await f.hooks.onQuickText('faster')
  await settle(450)
  assert.deepEqual(f.amounts.slice(0, 2), [-3, -6])
  await f.hooks.onQuickText('mais devagar')
  await f.hooks.onQuickText('mais devagar')
  await settle(300)
  assert.equal(f.amounts.at(-1), -2)
  await f.hooks.onQuickText('pare')
  assert.equal(f.state.step, null)
})

test('one scroll the Mac missed does not end it, and several in a row do', async () => {
  let asked = 0
  const slow = rig(() => (++asked % 2 ? refused('target_changed') : toolDone))

  assert.deepEqual(await slow.hooks.onQuickText('keep scrolling until I say stop'), {
    handled: true,
    ok: true,
    intent: 'scroll',
  })
  assert.equal(asked, 2)
  assert.notEqual(slow.state.step, null)
  await slow.hooks.onQuickText('stop')
  const lost = rig(() => refused('target_changed'))

  assert.deepEqual(await lost.hooks.onQuickText('keep scrolling until I say stop'), {
    handled: true,
    ok: false,
    intent: 'scroll',
    error: 'quick_stale_target',
  })
  assert.equal(lost.amounts.length, 3)
  await settle()
  assert.equal(lost.state.step, null)
})

test('it ends by itself at the end of the page, in another window and when a step takes over', async () => {
  const end = rig(() => refused('unconfirmed'))

  await end.hooks.onQuickText('continua rolando')
  await settle(800)
  assert.equal(end.amounts.length, 2)
  assert.equal(end.state.step, null)

  const moved = rig()

  await moved.hooks.onQuickText('continua rolando')
  moved.state.front = { ...moved.state.front, windowId: 2, identity: 'another-window' }
  await settle(450)
  assert.equal(moved.amounts.length, 1)
  assert.equal(moved.state.step, null)

  const taken = rig()

  await taken.hooks.onQuickText('continua rolando')
  taken.state.step = 'Clicando em Salvar'
  await settle(450)
  assert.equal(taken.amounts.length, 1)
  assert.equal(taken.state.step, 'Clicando em Salvar')
})

test('a protected place is refused, and a pause waits for Continue', async () => {
  const locked = await rig(() => refused('locked')).hooks.onQuickText('continua rolando')

  assert.ok(locked.handled && !locked.ok)
  assert.equal(locked.error, 'quick_protected_app')

  const f = rig()

  await f.hooks.onQuickText('continua rolando')
  f.hold()
  await settle(450)
  assert.equal(f.amounts.length, 1)
  f.release()
  await settle(100)
  assert.equal(f.amounts.length, 2)
  // What is asked next is done instead; the volume may change meanwhile.
  await f.hooks.onQuickText('aumenta o volume')
  assert.notEqual(f.state.step, null)
  await f.hooks.onQuickText('explique esta página')
  assert.equal(f.state.step, null)
})

test('while the Bot is acting, the request is left for it', async () => {
  const f = rig()

  f.state.step = 'Digitando…'
  assert.deepEqual(await f.hooks.onQuickText('continua rolando'), { handled: false })
  assert.deepEqual(f.amounts, [])
  assert.equal(f.state.step, 'Digitando…')
})

test('"fecha a aba" closes one tab of the browser in front, and nothing outside a browser', async () => {
  for (const text of ['fecha a aba', 'close this tab']) {
    const f = rig()

    assert.deepEqual(await f.hooks.onQuickText(text), { handled: true, ok: true, intent: 'tab' })
    assert.deepEqual(f.keys, ['cmd+w'])
  }
  const same = rig(() => refused('unconfirmed'))

  assert.deepEqual(await same.hooks.onQuickText('fechar aba'), {
    handled: true,
    ok: true,
    intent: 'tab',
  })
  const locked = await rig(() => refused('locked')).hooks.onQuickText('fecha a aba')

  assert.ok(locked.handled && !locked.ok)
  assert.equal(locked.error, 'quick_protected_app')
  const editor = rig()

  editor.state.front = {
    ...editor.state.front,
    appName: 'TextEdit',
    bundleId: 'com.apple.TextEdit',
  }
  assert.deepEqual(await editor.hooks.onQuickText('fecha a aba'), { handled: false })
  assert.deepEqual(editor.keys, [])
  for (const text of ['fecha a aba do banco', 'fecha todas as abas', 'close all tabs'])
    assert.equal(parseInstantCommand(text), null, text)
})

test('close waits for the click and only then sends one shortcut to the same tab', async () => {
  for (const change of ['none', 'tab', 'app', 'page', 'pause', 'other request']) {
    let state = 'acting'
    const f = rig(
      () => refused('unconfirmed'),
      () => ({ state, action: 'click' }),
    )
    const front = f.state.front
    const result = f.hooks.onQuickText('fecha a aba')

    await settle()
    assert.deepEqual(f.keys, [])
    if (change === 'tab') f.state.front = { ...front, identity: 'another tab' }
    if (change === 'app') f.state.front = { ...front, appPid: 42 }
    if (change === 'page') f.state.front = { ...front, pages: ['https://example.com/'] }
    if (change === 'other request') await f.hooks.onQuickText('explique esta página')
    state = change === 'pause' ? 'paused_human' : 'error'
    const outcome = await result

    assert.ok(outcome.handled)
    assert.equal(outcome.ok, change === 'none')
    assert.deepEqual(f.keys, change === 'none' ? ['cmd+w'] : [])
  }
})
