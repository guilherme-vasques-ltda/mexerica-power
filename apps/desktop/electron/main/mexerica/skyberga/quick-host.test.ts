// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { registerOwnOrigins } from '../../../mexerica/own-desktop.ts'
import { createQuickHostHooks } from './quick-host.ts'

import type { ResolvedQuickApp } from './quick-runner-types.ts'

const coreType = (value: unknown) => value as Parameters<typeof createQuickHostHooks>[0]

test('production host passes unimplemented label clicks to the model before any session or screen read', async () => {
  const forbidden = () => assert.fail('an unavailable command touched the desktop')
  const hooks = createQuickHostHooks(
    coreType({
      values: () => ({
        enabled: true,
        quick: { enabled: true, instant: true, instantInShow: true },
      }),
      controller: { grant: forbidden },
      driver: { surface: forbidden },
      capture: forbidden,
      runtime: { checkCapture: forbidden },
    }),
    forbidden,
  )

  assert.deepEqual(await hooks.onQuickText?.('clica em Salvar'), { handled: false })
  assert.deepEqual(await hooks.onQuickText?.('explique esta página'), { handled: false })
})

test('production host refuses to open a link when the grant, the window or the rules changed during loading', async (t) => {
  t.after(() => registerOwnOrigins(() => []))
  const initial = {
    userId: 'fixture-owner',
    conversationId: 'fixture-chat',
    deviceId: 'fixture-mac',
    sessionId: 'fixture-session',
    generation: 1,
    mode: 'act',
  }

  for (const change of [
    'session',
    'window',
    'flag',
    'cancel',
    'gate',
    'none',
    'destination',
  ] as const) {
    let gate = 'allowed'
    let current = initial
    let windowId = 1
    let enabled = true
    let opens = 0
    const hooks = createQuickHostHooks(
      coreType({
        values: () => ({ enabled: true, quick: { enabled: true, instant: enabled } }),
        active: () => current,
        current: (grant: typeof initial) => grant.generation === current.generation,
        controller: {
          grant: () => current,
          snapshot: () => ({ state: 'idle' }),
        },
        driver: { probe: async () => ({ windowId, appPid: 7, identity: 'fixture-window' }) },
        runtime: { checkOpen: () => ({ kind: gate }) },
      }),
      async () => {
        await Promise.resolve()
        if (change === 'gate') gate = 'comm_error'
        if (change === 'session') current = { ...current, generation: 2 }
        if (change === 'window') windowId = 2
        if (change === 'flag') enabled = false
        if (change === 'destination') registerOwnOrigins(() => ['https://example.invalid'])

        return {
          async openExternal() {
            opens++
          },
        }
      },
    )
    const pending = hooks.onQuickText?.('abre https://example.invalid/')

    if (change === 'cancel') await hooks.onQuickText?.('cancel')
    const result = await pending

    if (change === 'none') {
      assert.equal(opens, 1)
      assert.ok(result?.handled && result.ok)
    } else {
      assert.equal(opens, 0)
      assert.ok(result?.handled && !result.ok)
      assert.equal(
        result.error,
        change === 'destination' ? 'quick_protected_app' : 'quick_stale_target',
      )
    }
  }
})

type Fixture = {
  mode?: 'act' | 'show'
  session?: boolean
  gate?: string
  app?: ResolvedQuickApp | 'ambiguous' | null
  openExternal?: (url: string) => Promise<void>
  /** Nothing in front: the desk, or only a full-screen menu. */
  emptyDesk?: boolean
}

function openAppHost(fixture: Fixture = {}) {
  const grant = {
    userId: 'fixture-owner',
    conversationId: 'fixture-chat',
    deviceId: 'fixture-mac',
    sessionId: 'fixture-session',
    generation: 1,
    mode: fixture.mode ?? 'act',
  }
  const calls = { resolved: [] as string[], opened: [] as string[] }
  const app =
    fixture.app === undefined
      ? { name: 'Safari', bundleId: 'com.apple.Safari', sensitive: false, ownApp: false }
      : fixture.app
  const hooks = createQuickHostHooks(
    coreType({
      values: () => ({ enabled: true, quick: { enabled: true, instant: true }, userApps: [] }),
      active: () => grant,
      current: () => true,
      controller: {
        grant: () => (fixture.session === false ? null : grant),
        snapshot: () => ({ state: 'idle' }),
      },
      driver: {
        probe: async () =>
          fixture.emptyDesk ? null : { windowId: 1, appPid: 7, identity: 'fixture-window' },
      },
      runtime: { checkOpen: () => ({ kind: fixture.gate ?? 'allowed' }) },
    }),
    async () =>
      fixture.openExternal
        ? { openExternal: fixture.openExternal }
        : assert.fail('opening an app never loads the link opener'),
    {
      async resolve(name) {
        calls.resolved.push(name)

        return app
      },
      async open(target) {
        calls.opened.push(target.bundleId)
      },
    },
  )

  return { hooks, calls }
}

test('an app and a site open with no window in front', async () => {
  const opened: string[] = []
  const app = openAppHost({ emptyDesk: true })
  const site = openAppHost({
    emptyDesk: true,
    app: null,
    openExternal: async (url) => void opened.push(url),
  })

  assert.deepEqual(await app.hooks.onQuickText('abre o Safari'), {
    handled: true,
    ok: true,
    intent: 'open_app',
  })
  assert.deepEqual(app.calls.opened, ['com.apple.Safari'])
  const result = await site.hooks.onQuickText('open YouTube')

  assert.ok(result.handled && result.ok)
  assert.deepEqual(opened, ['https://www.youtube.com/'])
})

test('open app refuses protected apps and Mexerica itself without launching anything', async () => {
  for (const app of [
    { name: 'Passwords', bundleId: 'com.apple.Passwords', sensitive: true, ownApp: false },
    { name: 'Mexerica', bundleId: 'computer.mexerica.desktop', sensitive: false, ownApp: true },
    {
      name: 'Journal',
      bundleName: 'Vault',
      bundleId: 'com.example.diary',
      sensitive: false,
      ownApp: false,
    },
  ]) {
    const { hooks, calls } = openAppHost({ app })
    const result = await hooks.onQuickText?.(`abre o ${app.name}`)

    assert.ok(result?.handled && !result.ok)
    assert.equal(result.error, 'quick_protected_app')
    assert.deepEqual(calls.opened, [])
  }
})

test('open app refuses while the front window is protected, the person is typing or input is secure', async () => {
  for (const [gate, error] of [
    ['policy_denied', 'quick_protected_app'],
    ['busy_human', 'quick_paused'],
    ['comm_error', 'quick_unsupported'],
  ] as const) {
    const { hooks, calls } = openAppHost({ gate })
    const result = await hooks.onQuickText?.('abre o Safari')

    assert.ok(result?.handled && !result.ok, gate)
    assert.equal(result.error, error)
    assert.deepEqual(calls.opened, [])
  }
})

test('open app refuses without a session, or in Show me mode', async () => {
  const cases: [Fixture, string][] = [
    [{ session: false }, 'quick_not_allowed'],
    [{ mode: 'show' }, 'quick_not_allowed'],
  ]

  for (const [fixture, error] of cases) {
    const { hooks, calls } = openAppHost(fixture)
    const result = await hooks.onQuickText?.('abre o Safari')

    assert.ok(result?.handled && !result.ok)
    assert.equal(result.error, error)
    assert.deepEqual(calls.opened, [])
  }
})

test('an app that is not found, or two that fit, leave the whole request to the model', async () => {
  for (const app of [null, 'ambiguous'] as const)
    for (const text of ['abre as faturas de maio', 'open Quarterly Planner']) {
      const { hooks, calls } = openAppHost({ app })

      assert.deepEqual(await hooks.onQuickText(text), { handled: false }, text)
      assert.deepEqual(calls.opened, [])
    }
})

test('a known site opens at its fixed address only when no app has that name', async () => {
  const opened: string[] = []
  const openExternal = async (url: string) => void opened.push(url)

  for (const text of ['abre o YouTube', 'open YouTube', 'Abra o you tube.']) {
    const { hooks } = openAppHost({ app: null, openExternal })
    const result = await hooks.onQuickText(text)

    assert.ok(result.handled && result.ok, text)
    assert.equal(result.intent, 'open_url')
  }
  assert.deepEqual(opened, Array(3).fill('https://www.youtube.com/'))

  const installed = openAppHost({
    app: { name: 'YouTube', bundleId: 'com.example.tube', sensitive: false, ownApp: false },
  })

  await installed.hooks.onQuickText('abre o YouTube')
  assert.deepEqual(installed.calls.opened, ['com.example.tube'])

  const unsure = openAppHost({ app: 'ambiguous' })

  assert.deepEqual(await unsure.hooks.onQuickText('abre o YouTube'), { handled: false })

  const guarded = openAppHost({ app: null, gate: 'policy_denied' })
  const refused = await guarded.hooks.onQuickText('abre o YouTube')

  assert.ok(refused.handled && !refused.ok)
  assert.equal(refused.error, 'quick_protected_app')
})

test('Quick opens only ordinary web destinations', async (t) => {
  registerOwnOrigins(() => ['https://private.example.test'])
  t.after(() => registerOwnOrigins(() => []))
  let opens = 0
  const { hooks } = openAppHost({
    app: null,
    openExternal: async () => {
      opens++
    },
  })

  const allowed = await hooks.onQuickText('abre https://public.example.test/')

  assert.ok(allowed.handled && allowed.ok)
  for (const url of [
    'https://private.example.test/',
    'https://bank.example.test/',
    'https://vault.bitwarden.com/',
    'https://www.paypal.com/',
  ]) {
    const result = await hooks.onQuickText(`abre ${url}`)

    assert.equal(result.handled && !result.ok && result.error, 'quick_protected_app')
  }
  assert.equal(opens, 1)
})

type InputFixture = {
  mode?: 'act' | 'show'
  instantInShow?: boolean
  session?: boolean
  gate?: string
  outcome?: 'sent' | 'refused' | 'unknown'
  platform?: NodeJS.Platform
  afterFind?: (screen: FindScreen) => void
  /** What came of putting back the last text Skyberga replaced. */
  undone?: 'done' | 'none' | 'changed' | 'unsure'
}

type FindScreen = {
  focus: 'document' | 'find_field' | 'text_field'
  selection: string
  text: string
}

function inputHost(fixture: InputFixture = {}) {
  const grant = {
    userId: 'fixture-owner',
    conversationId: 'fixture-chat',
    deviceId: 'fixture-mac',
    sessionId: 'fixture-session',
    generation: 1,
    mode: fixture.mode ?? 'act',
  }
  const window = { windowId: 1, appPid: 7, identity: 'fixture-window' }
  const sent: unknown[] = []
  const screen: FindScreen = { focus: 'document', selection: 'Total', text: 'Total: 42' }
  const hooks = createQuickHostHooks(
    coreType({
      values: () => ({
        enabled: true,
        quick: { enabled: true, instant: true, instantInShow: fixture.instantInShow ?? false },
        userApps: [],
      }),
      active: () => grant,
      current: () => true,
      controller: {
        grant: () => (fixture.session === false ? null : grant),
        snapshot: () => ({ state: 'idle' }),
        signalFor: () => new AbortController().signal,
      },
      lookInFront: async () => ({
        ...window,
        bundleId: 'com.apple.Safari',
        appName: 'Safari',
        windowTitle: 'Fixture',
        focused: true,
        category: 'ordinary',
      }),
      settings: { undo: async () => null },
      undo: {
        last: () => -Infinity,
        async putBack(_signal: unknown, write: (input: unknown) => Promise<string>) {
          if (fixture.undone === 'done') await write({ action: 'put_back', text: 'antes' })

          return fixture.undone ?? null
        },
      },
      runtime: {
        checkCapture: () =>
          fixture.gate ? { kind: fixture.gate } : { kind: 'allowed', surface: window },
        quickInput: async (_grant: unknown, input: { keys?: string }, target: unknown) => {
          sent.push({ input, target })
          if (input.keys === 'cmd+f') fixture.afterFind?.(screen)

          return fixture.outcome ?? 'sent'
        },
      },
    }),
    () => assert.fail('keys never load the link opener'),
    { resolve: async () => null, open: async () => {} },
    fixture.platform ?? 'darwin',
  )

  return { hooks, sent, screen }
}

const fixtureTarget = { appPid: 7, windowId: 1, surfaceIdentity: 'fixture-window' }

test('navigation commands send closed shortcuts and window scrolls to the admitted front window', async () => {
  for (const [text, intent, inputs] of [
    ['próxima aba', 'tab', [{ action: 'keys', keys: 'ctrl+tab' }]],
    ['volta', 'history', [{ action: 'keys', keys: 'cmd+[' }]],
    ['aumenta o zoom', 'zoom', [{ action: 'keys', keys: 'cmd+=' }]],
    ['rola para baixo', 'scroll', [{ action: 'window_scroll', direction: 'down', amount: 3 }]],
    ['scroll up a page.', 'scroll', [{ action: 'keys', keys: 'pageup' }]],
    ['busca na página', 'find', [{ action: 'keys', keys: 'cmd+f' }]],
  ] as const) {
    const { hooks, sent } = inputHost()

    assert.deepEqual(await hooks.onQuickText?.(text), { handled: true, ok: true, intent }, text)
    assert.deepEqual(
      sent,
      inputs.map((input) => ({ input, target: fixtureTarget })),
      text,
    )
  }
})

test('a local annotation makes the previous tab command unsafe to repeat', async () => {
  const { hooks, sent } = inputHost()

  assert.deepEqual(await hooks.onQuickText('próxima aba'), {
    handled: true,
    ok: true,
    intent: 'tab',
  })
  hooks.forget({ blockRepeat: true })
  assert.deepEqual(await hooks.onQuickText('de novo'), {
    handled: true,
    ok: false,
    intent: 'control',
    error: 'quick_not_repeated',
  })
  assert.equal(sent.length, 1)
})

test('navigation input refuses a protected app, secure input, the person typing and an uncertain send', async () => {
  for (const [fixture, error] of [
    [{ gate: 'policy_denied' }, 'quick_protected_app'],
    [{ gate: 'comm_error' }, 'quick_unsupported'],
    [{ gate: 'busy_human' }, 'quick_paused'],
    [{ outcome: 'refused' }, 'quick_stale_target'],
    [{ outcome: 'unknown' }, 'quick_unsupported'],
  ] as const) {
    const { hooks } = inputHost(fixture)
    const result = await hooks.onQuickText?.('próxima aba')

    assert.ok(result?.handled && !result.ok, JSON.stringify(fixture))
    assert.equal(result.error, error, JSON.stringify(fixture))
  }
})

test('undo puts back what Skyberga wrote, tells what it cannot undo, and is otherwise the one of the app', async () => {
  const app = inputHost()

  assert.deepEqual(await app.hooks.onQuickText('desfaz'), {
    handled: true,
    ok: true,
    intent: 'history',
  })
  assert.deepEqual(app.sent, [{ input: { action: 'keys', keys: 'cmd+z' }, target: fixtureTarget }])
  const back = inputHost({ undone: 'done' })

  for (const text of ['desfaz', 'de novo'])
    assert.deepEqual(await back.hooks.onQuickText(text), {
      handled: true,
      ok: true,
      intent: 'history',
      notice: 'quick_undone',
    })
  assert.deepEqual(back.sent, [
    { input: { action: 'put_back', text: 'antes' }, target: fixtureTarget },
    { input: { action: 'put_back', text: 'antes' }, target: fixtureTarget },
  ])
  for (const undone of ['none', 'changed', 'unsure'] as const) {
    const { hooks, sent } = inputHost({ undone })

    assert.deepEqual(await hooks.onQuickText('undo'), {
      handled: true,
      ok: false,
      intent: 'history',
      error: `quick_undo_${undone}`,
    })
    assert.deepEqual(sent, [], 'the shortcut of the app is not pressed')
  }
  for (const fixture of [
    { mode: 'show' },
    { gate: 'policy_denied' },
    { session: false },
  ] as const) {
    const { hooks, sent } = inputHost({ ...fixture, undone: 'done' })
    const result = await hooks.onQuickText('desfaz')

    assert.ok(result.handled && !result.ok)
    assert.deepEqual(sent, [])
  }
})

test('navigation input refuses without a session, in Show me mode, off macOS and beyond 10 lines', async () => {
  const cases: [InputFixture, string, string][] = [
    [{ session: false }, 'próxima aba', 'quick_not_allowed'],
    [{ mode: 'show' }, 'próxima aba', 'quick_not_allowed'],
    [{ mode: 'show', instantInShow: true }, 'próxima aba', 'quick_not_allowed'],
    [{ platform: 'linux' }, 'próxima aba', 'quick_unsupported'],
    [{}, 'rola para baixo 15', 'quick_unsupported'],
  ]

  for (const [fixture, text, error] of cases) {
    const { hooks, sent } = inputHost(fixture)
    const result = await hooks.onQuickText?.(text)

    assert.ok(result?.handled && !result.ok, JSON.stringify(fixture))
    assert.equal(result.error, error, JSON.stringify(fixture))
    assert.deepEqual(sent, [])
  }
})

test('find with a term opens find only and says the term was not written, whatever has focus', async () => {
  const cases: [string, InputFixture['afterFind']][] = [
    [
      'find field focused',
      (screen) => {
        screen.focus = 'find_field'
      },
    ],
    ['focus unchanged on selected document text', () => {}],
    [
      'find field focuses late',
      (screen) => {
        setTimeout(() => {
          screen.focus = 'find_field'
        }, 5)
      },
    ],
    [
      'plain text field with a selection',
      (screen) => Object.assign(screen, { focus: 'text_field' }),
    ],
  ]

  for (const [label, afterFind] of cases) {
    const { hooks, sent, screen } = inputHost({ afterFind })
    const before = { selection: screen.selection, text: screen.text }
    const result = await hooks.onQuickText?.('busca por fatura')

    await new Promise((resolve) => setTimeout(resolve, 10))
    assert.deepEqual(
      result,
      { handled: true, ok: false, intent: 'find', error: 'quick_find_term_not_written' },
      label,
    )
    assert.deepEqual(
      sent,
      [{ input: { action: 'keys', keys: 'cmd+f' }, target: fixtureTarget }],
      label,
    )
    assert.deepEqual({ selection: screen.selection, text: screen.text }, before, label)
  }
})

test('find with a term reports the real refusal when find could not open', async () => {
  const { hooks } = inputHost({ gate: 'policy_denied' })
  const result = await hooks.onQuickText?.('busca por fatura')

  assert.ok(result?.handled && !result.ok)
  assert.equal(result.error, 'quick_protected_app')
})

test('stop, continue and end do the same said and written, and "continue" alone is conversation', async () => {
  const calls: string[] = []
  let paused = false
  const grant = { sessionId: 's', generation: 1, mode: 'act' }
  const hooks = createQuickHostHooks(
    coreType({
      values: () => ({ enabled: true, quick: { enabled: true, instant: false }, userApps: [] }),
      active: () => grant,
      controller: {
        grant: () => grant,
        snapshot: () => ({ state: paused ? 'paused_human' : 'idle' }),
      },
      work: {
        paused: () => paused,
        pause: () => {
          paused = true
          calls.push('pause')
        },
        resume: async () => {
          paused = false
          calls.push('resume')

          return true
        },
      },
      stop: () => void calls.push('stop'),
    }),
  )
  const done = { handled: true, ok: true, intent: 'control' }

  assert.equal(await hooks.control('resume'), false)
  assert.deepEqual(await hooks.onQuickText('continua'), { handled: false })
  assert.deepEqual(calls, [])
  assert.equal(await hooks.control('pause'), true)
  assert.equal(await hooks.control('resume'), true)
  assert.deepEqual(await hooks.onQuickText('pare'), done)
  assert.deepEqual(await hooks.onQuickText('continue'), done)
  assert.deepEqual(await hooks.onQuickText('encerrar'), done)
  assert.deepEqual(calls, ['pause', 'resume', 'pause', 'resume', 'stop'])
})

const WORDS: Record<string, string> = {
  'volume up': 'up',
  'volume down': 'down',
  'muted on': 'mute',
  'muted off': 'unmute',
}

test('volume needs no window in front, and "again" repeats only the command just before it', async () => {
  const volume: string[] = []
  let sessionId = 's1'
  let mode = 'act'
  let works: boolean | 'throws' = true
  let paused = false
  let instant = true
  const grant = () => ({ sessionId, generation: 1, mode })
  const hooks = createQuickHostHooks(
    coreType({
      values: () => ({
        enabled: true,
        quick: { enabled: true, instant, instantInShow: true },
        userApps: [],
      }),
      active: grant,
      controller: {
        grant,
        snapshot: () => ({ state: 'idle' }),
        signalFor: () => new AbortController().signal,
      },
      driver: { surface: () => assert.fail('the volume reads no window') },
      ink: { clear: async () => ({ cleared: 0 }) },
      work: {
        pause: () => {
          paused = true
        },
        paused: () => paused,
        resume: async () => {
          paused = false

          return true
        },
      },
    }),
    undefined,
    undefined,
    'darwin',
    {
      change: async (step) => {
        volume.push(WORDS[`${step.setting} ${step.value}`]!)
        if (works === 'throws') throw new Error('broken')

        return works ? 'done' : 'not_found'
      },
      undo: async () => null,
    },
  )
  const done = { handled: true, ok: true, intent: 'volume' }

  assert.deepEqual(await hooks.onQuickText('de novo'), { handled: false })
  assert.deepEqual(await hooks.onQuickText('aumenta o volume'), done)
  assert.deepEqual(await hooks.onQuickText('De novo.'), done)
  assert.deepEqual(await hooks.onQuickText('again'), done)
  assert.deepEqual(volume, ['up', 'up', 'up'])
  // Something else came in between, or it is another session.
  await hooks.onQuickText('explica esta tela')
  assert.deepEqual(await hooks.onQuickText('de novo'), { handled: false })
  await hooks.onQuickText('turn it down')
  sessionId = 's2'
  assert.deepEqual(await hooks.onQuickText('de novo'), { handled: false })
  works = false
  const refused = await hooks.onQuickText('mute')

  assert.equal(refused.handled && !refused.ok && refused.error, 'quick_unsupported')
  // The Bot never gets "again" after a command that failed: it would repeat its own last task.
  const refusal = { handled: true, ok: false, intent: 'control', error: 'quick_not_repeated' }

  assert.deepEqual(await hooks.onQuickText('de novo'), refusal)
  assert.deepEqual(await hooks.onQuickText('again'), refusal)
  mode = 'show'
  // Also with light navigation allowed in Show me.
  const show = await hooks.onQuickText('mute')

  assert.equal(show.handled && !show.ok && show.error, 'quick_not_allowed')
  assert.deepEqual(volume, ['up', 'up', 'up', 'down', 'mute'])
  mode = 'act'
  volume.length = 0
  // Pausing and continuing, by voice or in writing, leaves nothing to repeat.
  works = true
  for (const words of [null, 'para']) {
    await hooks.onQuickText('mute')
    if (words) await hooks.onQuickText(words)
    else await hooks.control('pause')
    await hooks.control('resume')
    assert.deepEqual(await hooks.onQuickText('de novo'), refusal)
  }
  assert.deepEqual(volume, ['mute', 'mute'])
  // One that breaks, or is still going, is not repeated either.
  works = 'throws'
  await assert.rejects(hooks.onQuickText('unmute'))
  assert.deepEqual(await hooks.onQuickText('de novo'), refusal)
  works = true
  const going = hooks.onQuickText('turn it up')

  assert.deepEqual(await hooks.onQuickText('de novo'), refusal)
  await going
  assert.deepEqual(volume.splice(0), ['mute', 'mute', 'unmute', 'up'])
  // Pausing while one is still going: its late answer is nothing to repeat.
  const late = hooks.onQuickText('mute')

  await hooks.control('pause')
  await hooks.control('resume')
  await late
  assert.deepEqual(await hooks.onQuickText('de novo'), refusal)
  // A message to the conversation, written or sent by voice, takes the place of the command.
  for (const message of ['explica esta tela', null]) {
    await hooks.onQuickText('mute')
    if (message) await hooks.onQuickText(message)
    else hooks.forget()
    assert.deepEqual(await hooks.onQuickText('de novo'), { handled: false })
  }
  const forgotten = hooks.onQuickText('mute')

  hooks.forget()
  await forgotten
  assert.deepEqual(await hooks.onQuickText('de novo'), { handled: false })
  // A pause alone, without continuing, already ends what could be repeated.
  await hooks.onQuickText('mute')
  await hooks.onQuickText('para')
  assert.deepEqual(await hooks.onQuickText('de novo'), refusal)
  await hooks.control('resume')
  // A repetition that nothing here takes is refused, never handed to the Bot.
  await hooks.onQuickText('mute')
  instant = false
  assert.deepEqual(await hooks.onQuickText('de novo'), refusal)
  instant = true
  for (const words of ['mudo', 'sem som', 'tá sem som', 'mais alto', 'mais baixo'])
    assert.deepEqual(await hooks.onQuickText(words), { handled: false }, words)
  assert.deepEqual(volume, Array(6).fill('mute'))
})
