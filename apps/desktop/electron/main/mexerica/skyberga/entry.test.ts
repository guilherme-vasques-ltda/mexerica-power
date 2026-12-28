// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { skybergaFixtures } from '../../../../../../packages/skyberga/src/fixtures.ts'
import { createSkybergaPreloadApi } from '../../../preload-parts/skyberga.ts'
import {
  attachSkyberga,
  skybergaCapabilities,
  skybergaConnectionChanged,
  skybergaEnabled,
  skybergaLocked,
  withSkyberga,
} from './entry.ts'
import { preferences } from './preferences.ts'
import { desktopRequest } from './session-link.ts'
import type { createSkybergaRuntime } from './runtime.ts'
import { SETTINGS_IPC } from './settings-wire.ts'

test('Skyberga defaults on on Mac, requires opt-in on Windows and honors the override', (t) => {
  const previous = process.env.MEXERICA_SKYBERGA_ENABLED

  t.after(() => {
    if (previous === undefined) delete process.env.MEXERICA_SKYBERGA_ENABLED
    else process.env.MEXERICA_SKYBERGA_ENABLED = previous
  })
  delete process.env.MEXERICA_SKYBERGA_ENABLED
  for (const platform of ['win32', 'linux', 'darwin'] as const) {
    for (const flag of [undefined, ''])
      assert.equal(skybergaEnabled(platform, flag), platform === 'darwin')
    for (const flag of ['true', '1', 'TRUE', 'yes', 'ON'])
      assert.equal(skybergaEnabled(platform, flag), platform !== 'linux')
    for (const flag of ['false', '0', 'FALSE', 'invalid'])
      assert.equal(skybergaEnabled(platform, flag), false)
  }
})
test('only an explicit local X11 session can opt into Linux controls', () => {
  const x11 = { DISPLAY: ':0.0', XDG_SESSION_TYPE: 'x11', MEXERICA_SKYBERGA_X11: '1' }

  assert.equal(skybergaEnabled('linux', '1', x11), true)
  assert.equal(skybergaEnabled('linux', '0', x11), false)
  for (const override of [
    { DISPLAY: '' },
    { DISPLAY: 'remote:0' },
    { XDG_SESSION_TYPE: 'wayland' },
    { WAYLAND_DISPLAY: 'wayland-0' },
    { MEXERICA_SKYBERGA_X11: '' },
  ])
    assert.equal(skybergaEnabled('linux', '1', { ...x11, ...override }), false)
})
test('legacy streams pass through, a paused owner keeps its lock and disposal detaches all hooks', async () => {
  const call = withSkyberga(async () => 42)
  const lock = { method: 'skyberga', op: 'locked' }
  let changes = 0

  assert.deepEqual(skybergaCapabilities(), {})
  assert.equal(await call({ method: 'create' }), 42)
  await assert.rejects(call(lock))
  const off = attachSkyberga({
    locked: () => true,
    request: async () => null,
    connectionChanged: () => {
      changes++
    },
  })

  try {
    assert.deepEqual(skybergaCapabilities(), { skyberga: true })
    assert.equal(skybergaLocked(), true)
    assert.deepEqual(await call(lock), { skyberga: true })
    skybergaConnectionChanged()
  } finally {
    off()
    off()
  }
  skybergaConnectionChanged()
  assert.equal(changes, 1)
  assert.equal(skybergaLocked(), false)
  await assert.rejects(call(lock))
})
test('desktop rechecks team, account, conversation and generation on the exact action', async () => {
  const owner = { userId: 'u', conversationId: 'c', deviceId: 'mac' }
  const grant = { ...owner, sessionId: 's', generation: 1, mode: 'show' as const }
  const intent = {
    grant,
    requestId: 'q',
    action: 'show',
    target: skybergaFixtures.observing.overlay,
    args: {},
    browser: null,
  }
  const base = { teamId: 't', owner }
  let active = true
  let submitted = 0
  const runtime = {
    controller: { grant: () => grant },
    checkAction: () => ({ kind: 'allowed' }),
    submit: () => ++submitted,
  } as unknown as ReturnType<typeof createSkybergaRuntime>
  const request = desktopRequest({
    runtime,
    binding: () => ({ ...owner, teamId: 't' }),
    current: () => active,
    cloudConsent: () => false,
    browserAllowed: () => false,
  })

  assert.deepEqual(await request({ ...base, op: 'status' }), { grant, cloudConsent: false })
  const run = { ...base, op: 'run', turnId: 'turn', intent }

  for (const wrong of [
    { teamId: 'other' },
    { owner: { ...owner, userId: 'other' } },
    { owner: { ...owner, conversationId: 'other' } },
    { intent: { ...intent, grant: { ...grant, generation: 2 } } },
  ]) {
    assert.equal(await request({ ...run, ...wrong }), null)
  }
  assert.deepEqual(
    await request({ ...base, op: 'gate', request: { route: 'action', grant, intent } }),
    { kind: 'allowed' },
  )
  assert.equal(await request(run), 1)
  active = false
  assert.equal(await request(run), null)
  assert.equal(submitted, 1)
})
test('a send in Chrome goes only after the countdown of this session', async () => {
  const owner = { userId: 'u', conversationId: 'c', deviceId: 'mac' }
  const grant = { ...owner, sessionId: 's', generation: 1, mode: 'act' as const }
  const session = new AbortController()
  const held: unknown[] = []
  let outcome: unknown = { grant, lookAgain: false }
  const request = desktopRequest({
    runtime: {
      controller: { grant: () => grant, signalFor: () => session.signal },
    } as unknown as ReturnType<typeof createSkybergaRuntime>,
    binding: () => ({ ...owner, teamId: 't' }),
    current: () => true,
    hold: {
      wait: async (_grant, what, signal) => {
        held.push(what)

        return (signal.aborted ? null : outcome) as null
      },
    },
    cloudConsent: () => false,
    browserAllowed: () => false,
  })
  const base = { teamId: 't', owner }
  const ask = { ...base, op: 'countdown', grant, what: 'form', to: 'site.test' }

  assert.deepEqual(await request({ ...base, op: 'status' }), {
    grant,
    cloudConsent: false,
    countdown: true,
  })
  assert.equal(await request(ask), 'go')
  assert.deepEqual(held, [{ kind: 'send', count: 1, what: 'form', to: 'site.test' }])
  for (const refused of ['cancelled', 'interrupted', 'notice_unavailable', null]) {
    outcome = refused
    assert.equal(await request(ask), refused)
  }
  outcome = { grant, lookAgain: false }
  for (const wrong of [
    { grant: { ...grant, generation: 2 } },
    { owner: { ...owner, conversationId: 'other' } },
    { what: 'anything' },
    { to: 'two\nlines' },
  ])
    assert.equal(await request({ ...ask, ...wrong }), null)
  assert.equal(held.length, 5)
  session.abort()
  assert.equal(await request(ask), null)
})
test('a download opens only for this session, while it may act', async () => {
  const owner = { userId: 'u', conversationId: 'c', deviceId: 'mac' }
  const grant = { ...owner, sessionId: 's', generation: 1, mode: 'act' as 'act' | 'show' }
  const session = new AbortController()
  const file = { name: 'a.pdf', bytes: 3, path: null }
  const opened: unknown[] = []
  let access = 'allowed'
  const request = desktopRequest({
    runtime: {
      controller: { grant: () => grant, signalFor: () => session.signal },
      checkOpen: () => ({ kind: access }),
    } as unknown as ReturnType<typeof createSkybergaRuntime>,
    binding: () => ({ ...owner, teamId: 't' }),
    current: () => true,
    openDownload: async (which) => {
      opened.push(which)

      return 'opened'
    },
    cloudConsent: () => false,
    browserAllowed: () => false,
  })
  const base = { teamId: 't', owner }
  const ask = { ...base, op: 'open-download', grant, file }

  assert.deepEqual(await request({ ...base, op: 'status' }), {
    grant,
    cloudConsent: false,
    openDownload: true,
  })
  assert.equal(await request(ask), 'opened')
  assert.equal(await request({ ...ask, grant: { ...grant, generation: 2 } }), null)
  assert.equal(await request({ ...ask, file: { ...file, name: '../a.pdf' } }), null)
  access = 'policy_denied'
  assert.equal(await request(ask), null)
  access = 'allowed'
  grant.mode = 'show'
  assert.equal(await request(ask), null)
  assert.deepEqual(opened, [file])
})

test('a request that comes while the connection is returning waits, and is never refused for it', async () => {
  const owner = { userId: 'owner', conversationId: 'chat', deviceId: 'mac' }
  const grant = { ...owner, sessionId: 'session', generation: 3, mode: 'act' as const }
  const base = { teamId: 't', owner }
  let paused = true
  let returns = true
  const dropped: unknown[] = []
  const request = desktopRequest({
    runtime: { controller: { grant: () => grant } } as unknown as ReturnType<
      typeof createSkybergaRuntime
    >,
    binding: () => ({ ...owner, teamId: 't' }),
    current: () => !paused,
    returned: async () => {
      if (returns) paused = false

      return returns
    },
    steps: { drop: (stop: unknown) => dropped.push(stop) } as unknown as NonNullable<
      Parameters<typeof desktopRequest>[0]['steps']
    >,
    cloudConsent: () => false,
    browserAllowed: () => false,
  })

  returns = false
  await assert.rejects(request({ ...base, op: 'status' }), /reconnecting/)
  await assert.rejects(request({ ...base, op: 'steps-wait', work: 'w1' }), /reconnecting/)
  // What the person stopped meanwhile must not go on when the session does.
  assert.equal(await request({ ...base, op: 'steps-stop', turnId: 'turn' }), true)
  assert.deepEqual(dropped, [{ turnId: 'turn' }])
  returns = true
  assert.deepEqual(((await request({ ...base, op: 'status' })) as { grant: unknown }).grant, grant)
})

test('only an admitted execution grant may request browser preparation and revalidation', async () => {
  const owner = { userId: 'owner', conversationId: 'chat', deviceId: 'mac' }
  const grant = { ...owner, sessionId: 'session', generation: 3, mode: 'act' as const }
  const signal = new AbortController().signal
  let allowed = true
  let calls = 0
  const overlay = skybergaFixtures.observing.overlay!
  const target = {
    ...overlay,
    appPid: 762,
    windowId: 9,
    redactedWindowTitle: null,
    semantic: { ...overlay.semantic, role: 'AXWindow', redactedLabel: '' },
  }
  const browser = {
    origin: 'https://example.test',
    url: 'about:blank',
    tab_id: 'tab',
    target_id: 'target',
    mutation_allowed: true,
    profile: { authenticated: false },
  }
  const proof = { pid: 762, windowId: 9, method: 'exact', browser, target }
  const runtime = {
    controller: { grant: () => grant, acceptsLegacy: () => true, signalFor: () => signal },
    checkCapture: () => ({ kind: allowed ? 'allowed' : 'policy_denied' }),
  } as unknown as ReturnType<typeof createSkybergaRuntime>
  const request = desktopRequest({
    runtime,
    binding: () => ({ ...owner, teamId: 'team' }),
    current: () => true,
    cloudConsent: () => false,
    prepareBrowser: async (current, origin, guard) => {
      assert.deepEqual(current, grant)
      assert.equal(origin, 'https://example.test')
      assert.equal(guard, signal)

      calls++
      if (calls === 2) allowed = false

      return proof
    },
    browserAllowed: async () => false,
  })
  const setup = {
    op: 'prepareBrowser',
    owner,
    teamId: 'team',
    origin: 'https://example.test',
    grant,
  }

  assert.equal(await request({ ...setup, grant: { ...grant, generation: 1 } }), null)
  assert.equal(await request({ ...setup, owner: { ...owner, deviceId: 'other' } }), null)
  assert.equal(await request({ ...setup, origin: 'file:///' }), null)
  assert.deepEqual(await request(setup), proof)
  // Access revoked while preparation was in flight. A later request cannot launch again.
  assert.equal(await request(setup), null)
  assert.equal(await request(setup), null)
  assert.equal(await request({ ...setup, op: 'browser', browser: {} }), false)
  assert.equal(calls, 2)
})

test('settings isolate accounts and do not transfer consent on source change', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const prefs = preferences(dir)

  prefs.update('one', { enabled: true, consent: true })
  assert.equal(prefs.load('two').enabled, true, 'on until the person turns it off')
  prefs.update('two', { enabled: false })
  assert.equal(preferences(dir).load('two').enabled, false)
  assert.equal(prefs.update('two', { enabled: true }).enabled, true)
  assert.equal(preferences(dir).load('two').enabled, true)
  assert.equal(prefs.load('one').decision.consent, true)
  assert.equal(prefs.update('one', { source: 'byok' }).decision.consent, false)
})
test('subframes receive no API and only valid HUD dimensions cross IPC', async () => {
  const calls: unknown[] = []
  const ipc = {
    invoke: async (...args: unknown[]) => calls.push(args),
    on: () => {},
    removeListener: () => {},
  }

  assert.equal(createSkybergaPreloadApi(ipc, false), null)
  const api = createSkybergaPreloadApi(ipc, true)!

  for (const width of [-1, 0, Infinity, NaN, 420]) await api.resizeContent({ width, height: 190 })
  assert.deepEqual(calls, [[SETTINGS_IPC.resize, { width: 420, height: 190 }]])
})

test('the Mac blocks previously opened exec, CUA and browser streams even with chat approval', async () => {
  const { LocalExecStream } = await import('../../local-runtime/exec-stream.ts')
  const { LocalCuaStream } = await import('../../local-runtime/cua-stream.ts')
  const { LocalBrowserStream } = await import('../../local-runtime/browser-stream.ts')
  let calls = 0
  const exec = new LocalExecStream({
    runLocalCommand: async () => {
      calls++

      return { stdout: '', stderr: '', exitCode: 0 }
    },
    abortClientTools: () => {},
  })
  const cua = new LocalCuaStream({
    gate: () => true,
    driver: () => {
      calls++

      return null
    },
  })
  const browser = new LocalBrowserStream(async () => {
    calls++

    return { content: [] }
  })
  const replies: unknown[] = []

  for (const stream of [exec, cua, browser])
    stream.addEventListener('message', (e) => replies.push(JSON.parse(String(e.data))))
  await new Promise((resolve) => setImmediate(resolve))
  const off = attachSkyberga({
    locked: () => true,
    request: async () => null,
    connectionChanged: () => {},
  })

  try {
    exec.send('pwd')
    cua.send(
      JSON.stringify({
        t: 'call',
        session: 'chat',
        turn: 'turn',
        tool: 'list_apps',
        approvedInChat: true,
      }),
    )
    browser.send(JSON.stringify({ t: 'call', session: 'chat', team: 'team', action: 'tabs' }))
    await new Promise((resolve) => setImmediate(resolve))
    assert.equal(replies.length, 3)
    assert.equal(calls, 0)
  } finally {
    off()
    exec.close()
    cua.close()
    browser.close()
  }
})

test('Mac screen and computer-access wrappers retain the capability and exclusive session probe', async (t) => {
  const { macScreenDeps } = await import('../../local-runtime/mac-screen.ts')
  const { withComputerAccessRequest } = await import('../../local-runtime/computer-access.ts')
  const { skybergaTransport } = await import('./entry.ts')
  const dir = mkdtempSync(join(tmpdir(), 'skyberga-screen-'))

  t.after(() => rmSync(dir, { recursive: true, force: true }))
  const status = () => ({ agents: {} })
  const instances = async () => ({ legacy: true })
  const off = skybergaTransport(status, instances, () => false)

  assert.equal(off.instances, instances)
  assert.equal(off.status, status)
  const detach = attachSkyberga({
    locked: () => true,
    request: async () => null,
    connectionChanged: () => {},
  })

  try {
    const ports = skybergaTransport(status, instances, () => true)
    const wrapped = macScreenDeps(
      dir,
      ports.status,
      { binary: () => '', owner: () => null },
      withComputerAccessRequest(ports.instances, dir),
      'darwin',
    )

    assert.equal(Reflect.get(wrapped.status(), 'skyberga'), true)
    assert.deepEqual(await wrapped.instances({ method: 'skyberga', op: 'locked' }), {
      skyberga: true,
    })
    assert.deepEqual(await wrapped.instances({ method: 'create' }), { legacy: true })
  } finally {
    detach()
  }
})
