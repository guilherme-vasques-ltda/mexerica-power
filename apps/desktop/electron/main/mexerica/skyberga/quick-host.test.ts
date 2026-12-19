// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import test from 'node:test'

import { createQuickHostHooks } from './quick-host.ts'

const coreType = (value: unknown) => value as Parameters<typeof createQuickHostHooks>[0]

test('production host refuses unimplemented label clicks and navigation before any session or screen read', async () => {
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

  for (const text of ['clica em Salvar', 'rola para baixo', 'próxima aba', 'procura na página']) {
    const result = await hooks.onQuickText?.(text)

    assert.ok(result?.handled && !result.ok, text)
    assert.equal(result.error, 'quick_unsupported')
  }
  assert.deepEqual(await hooks.onQuickText?.('explique esta página'), { handled: false })
})

test('production host refuses to open a link when the original grant or window changed during loading', async () => {
  const initial = {
    userId: 'fixture-owner',
    conversationId: 'fixture-chat',
    deviceId: 'fixture-mac',
    sessionId: 'fixture-session',
    generation: 1,
    mode: 'act',
  }

  for (const change of ['session', 'window', 'flag', 'cancel', 'none'] as const) {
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
        runtime: {
          checkCapture: () => ({
            kind: 'allowed',
            surface: { windowId, appPid: 7, identity: 'fixture-window' },
          }),
        },
      }),
      async () => {
        await Promise.resolve()
        if (change === 'session') current = { ...current, generation: 2 }
        if (change === 'window') windowId = 2
        if (change === 'flag') enabled = false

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
      assert.equal(result.error, 'quick_stale_target')
    }
  }
})

type Fixture = {
  mode?: 'act' | 'show'
  session?: boolean
  gate?: string
  app?: { name: string; bundleId: string; sensitive: boolean; ownApp: boolean } | null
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
      runtime: {
        checkCapture: () =>
          fixture.gate
            ? { kind: fixture.gate }
            : { kind: 'allowed', surface: { windowId: 1, appPid: 7, identity: 'fixture-window' } },
      },
    }),
    () => assert.fail('opening an app never loads the link opener'),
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

test('open app launches the resolved installed app by bundle id', async () => {
  const { hooks, calls } = openAppHost()
  const result = await hooks.onQuickText?.('abre o Safari')

  assert.deepEqual(result, { handled: true, ok: true, intent: 'open_app' })
  assert.deepEqual(calls, { resolved: ['Safari'], opened: ['com.apple.Safari'] })
})

test('open app refuses protected apps and Mexerica itself without launching anything', async () => {
  for (const app of [
    { name: 'Passwords', bundleId: 'com.apple.Passwords', sensitive: true, ownApp: false },
    { name: 'Mexerica', bundleId: 'computer.mexerica.desktop', sensitive: false, ownApp: true },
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

test('open app refuses without a session, in Show me mode or when the app is not installed', async () => {
  const cases: [Fixture, string][] = [
    [{ session: false }, 'quick_not_allowed'],
    [{ mode: 'show' }, 'quick_not_allowed'],
    [{ app: null }, 'quick_target_missing'],
  ]

  for (const [fixture, error] of cases) {
    const { hooks, calls } = openAppHost(fixture)
    const result = await hooks.onQuickText?.('abre o Safari')

    assert.ok(result?.handled && !result.ok)
    assert.equal(result.error, error)
    assert.deepEqual(calls.opened, [])
  }
})
