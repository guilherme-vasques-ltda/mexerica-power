import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { test } from 'node:test'

import {
  createPointFixtures,
  createSkybergaFixtures,
  FIXTURE_NOW,
} from '../../../../../packages/skyberga/src/fixtures.ts'
import { SKYBERGA_MAX_PINS } from '../../../../../packages/skyberga/src/v1.3.ts'
import {
  isConnectionTest,
  isCropUrl,
  isKeyPromptResult,
  isProtectedApp,
  isSettingsState,
  SETTINGS_IPC,
} from '../../../electron/main/mexerica/skyberga/settings-wire.ts'
import { createSkybergaPreloadApi } from '../../../electron/preload-parts/skyberga.ts'

import { releaseCropSrc, safeCropSrc } from './crop-src.ts'
import { DEFAULT_SETTINGS, SAMPLE_MANDATORY_APPS } from './memory-settings.ts'
import { readSnapshot, resolveSkybergaPreloadApi } from './preload-adapter.ts'
import {
  readApp,
  readConnectionTest,
  readConnectionVerdict,
  readKeyPrompt,
  readSettings,
} from './settings-shape.ts'

import type { SessionSnapshot, SkybergaSettingsState } from './bridge.ts'

const fixtures = createSkybergaFixtures(FIXTURE_NOW) as Record<string, SessionSnapshot>
const PNG = 'data:image/png;base64,iVBORw0KGgo='
const HEX = '0123456789abcdef'.repeat(4)
/** The address main's own protocol gives a preview: 64 hex digits and nothing else. */
const CROP = `skyberga-crop://preview/${HEX}`
const UUID = '6c8d0b1e-2f3a-4b5c-8d9e-0f1a2b3c4d5e'
const SECRET = 'ts-live-9f8e7d6c5b4a3f2e'
// Written in two halves so no linter reads this file as running a script address.
const SCRIPT = `${'java'}${'script'}:alert(1)`
const WITH_CONSENT: SkybergaSettingsState = {
  ...DEFAULT_SETTINGS,
  enabled: true,
  decision: { source: 'cloud', consent: true, availability: 'available' },
}

type Calls = { name: string; args: unknown[] }[]

/** What a preload would put on `window`, answering whatever the test says main answers. */
function rawApi(answers: Record<string, unknown> = {}) {
  const calls: Calls = []
  const listeners: ((value: unknown) => void)[] = []
  const focus: ((target?: unknown) => void)[] = []
  const answer =
    (name: string, fallback: unknown = null) =>
    (...args: unknown[]) => {
      calls.push({ name, args })
      const value = name in answers ? answers[name] : fallback

      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value)
    }
  const api = {
    session: {
      getSnapshot: answer('getSnapshot'),
      command: answer('command', { ok: false, error: 'comm_error' }),
      onSnapshot: (listener: (value: unknown) => void) => {
        listeners.push(listener)

        return answers.unsubscribe ?? (() => listeners.splice(listeners.indexOf(listener), 1))
      },
    },
    settings: {
      load: answer('load', WITH_CONSENT),
      update: answer('update', WITH_CONSENT),
      pickApp: answer('pickApp'),
      openKeyPrompt: answer('openKeyPrompt', { saved: true, settings: WITH_CONSENT }),
      testConnection: answer('testConnection', { ok: true, latencyMs: 12 }),
    },
    getCropPreviewSrc: answer('getCropPreviewSrc', PNG),
    onFocusRequest: (listener: (target?: unknown) => void) => {
      focus.push(listener)

      return () => focus.splice(focus.indexOf(listener), 1)
    },
  }

  return { window: { mexericaSkyberga: api }, api, calls, listeners, focus }
}

const called = (calls: Calls, name: string) => calls.filter((call) => call.name === name)

test('with no preload API the answer is null: Skyberga is unavailable, never a stand-in', () => {
  assert.equal(resolveSkybergaPreloadApi(), null, 'no window at all')
  for (const source of [undefined, null, 1, 'x', {}, { mexericaSkyberga: null }])
    assert.equal(resolveSkybergaPreloadApi(source), null)
  assert.equal(resolveSkybergaPreloadApi({ mexericaSkyberga: {} }), null)
})

test('an API that is not whole is refused whole: no part of it is used', () => {
  const whole = rawApi().api
  const without = (drop: (api: Record<string, Record<string, unknown>>) => unknown) => {
    const api = structuredCloneApi(whole)

    drop(api)

    return resolveSkybergaPreloadApi({ mexericaSkyberga: api })
  }

  assert.ok(resolveSkybergaPreloadApi({ mexericaSkyberga: whole }))
  for (const name of ['getSnapshot', 'command', 'onSnapshot'])
    assert.equal(
      without((api) => Reflect.deleteProperty(api.session, name)),
      null,
      name,
    )
  for (const name of ['load', 'update', 'pickApp', 'openKeyPrompt', 'testConnection'])
    assert.equal(
      without((api) => Reflect.deleteProperty(api.settings, name)),
      null,
      name,
    )
  for (const name of ['session', 'settings', 'getCropPreviewSrc', 'onFocusRequest'])
    assert.equal(
      without((api) => Reflect.deleteProperty(api, name)),
      null,
      name,
    )
  assert.equal(
    without((api) => {
      api.settings.load = 'not a function'
    }),
    null,
  )
})

function structuredCloneApi(api: object): Record<string, Record<string, unknown>> {
  const copy: Record<string, unknown> = {}

  for (const [key, value] of Object.entries(api))
    copy[key] = typeof value === 'function' ? value : { ...(value as object) }

  return copy as Record<string, Record<string, unknown>>
}

test('the files a window runs never reach for the stand-ins or the fixtures', () => {
  const here = import.meta.dirname
  const production = fs
    .readdirSync(here)
    .filter((file) => /\.tsx?$/.test(file) && !/\.test\.tsx?$/.test(file))
    .filter((file) => !/^memory-|^index\.ts$/.test(file))

  assert.ok(production.includes('SkybergaHudApp.tsx') && production.includes('preload-adapter.ts'))
  for (const file of production) {
    const code = fs.readFileSync(path.join(here, file), 'utf8')

    assert.doesNotMatch(code, /from '\.\/memory-(?:bridge|settings)/, `${file} imports a stand-in`)
    assert.doesNotMatch(code, /createMemory\w+|SAMPLE_MANDATORY_APPS/, `${file} uses demo data`)
    assert.doesNotMatch(code, /skyberga\/src\/fixtures/, `${file} imports the fixtures`)
  }
})

test('a v2 pause says whether it can be resumed; one that does not say cannot', () => {
  const paused = fixtures.paused_human as Extract<SessionSnapshot, { state: 'paused_human' }>
  const { canResume: _said, ...silent } = paused

  assert.equal(readSnapshot({ ...paused, canResume: true })?.state, 'paused_human')
  assert.deepEqual(readSnapshot({ ...paused, canResume: false }), { ...paused, canResume: false })
  // As an older main would send it: the pause is shown, with Resume off.
  assert.deepEqual(readSnapshot(silent), { ...paused, canResume: false })
  assert.deepEqual(readSnapshot({ ...silent, canResume: 'yes' }), { ...paused, canResume: false })
  // No other state is repaired, and a pause that is wrong elsewhere is dropped.
  assert.equal(readSnapshot({ ...silent, pauseReason: 'whatever' }), null)
  assert.equal(readSnapshot({ ...fixtures.acting, mode: 'show' }), null)
  assert.equal(readSnapshot({ ...fixtures.idle, key: SECRET }), null)
  assert.equal(readSnapshot(null), null)
  assert.equal(readSnapshot(fixtures.idle), fixtures.idle)
})

test('what main says about the session is read again before a component sees it', async () => {
  const raw = rawApi({ getSnapshot: { state: 'acting' }, command: { ok: true, snapshot: 'x' } })
  const api = resolveSkybergaPreloadApi(raw.window)
  const seen: unknown[] = []

  assert.ok(api)
  assert.equal(await api.session.getSnapshot(), null, 'not a snapshot')
  assert.deepEqual(
    await api.session.command({ type: 'start', conversationId: 'c' }),
    { ok: false, error: 'comm_error' },
    'an answer in no known shape is a lost connection, never a success',
  )
  assert.deepEqual(await api.session.command({ type: 'explode' } as never), {
    ok: false,
    error: 'invalid_command',
  })
  assert.equal(called(raw.calls, 'command').length, 1, 'a command that is not one never leaves')
  const off = api.session.onSnapshot((snapshot) => seen.push(snapshot.state))

  raw.listeners[0]?.({ state: 'acting' })
  raw.listeners[0]?.(fixtures.observing)
  raw.listeners[0]?.({ ...fixtures.idle, extra: 1 })
  assert.deepEqual(seen, ['observing'])
  off()
  assert.equal(raw.listeners.length, 0)

  const failing = resolveSkybergaPreloadApi(
    rawApi({ getSnapshot: new Error('gone'), command: new Error('gone'), unsubscribe: 7 }).window,
  )

  assert.equal(await failing?.session.getSnapshot(), null)
  assert.deepEqual(await failing?.session.command({ type: 'start', conversationId: 'c' }), {
    ok: false,
    error: 'comm_error',
  })
  // A preload that returns no way to unsubscribe does not break the panel when it closes.
  assert.doesNotThrow(() => failing?.session.onSnapshot(() => null)())
})

test('a refusal and a good answer pass through as they are', async () => {
  const stopped = { ok: true, snapshot: fixtures.stopped }

  for (const reply of [stopped, { ok: false, error: 'busy_session' }]) {
    const api = resolveSkybergaPreloadApi(rawApi({ command: reply }).window)

    assert.deepEqual(await api?.session.command({ type: 'start', conversationId: 'c' }), reply)
  }
})

test('a crop preview address is the one main makes, pixels, or a blob of this page; else nothing', () => {
  const ours = 'https://app.mexerica.test'
  const safe = [
    CROP,
    `skyberga-crop://preview/${'f'.repeat(64)}`,
    PNG,
    'data:image/jpeg;base64,/9j/4AAQ',
    'data:image/webp;base64,UklGRg==',
    `blob:${ours}/${UUID}`,
  ]
  const unsafe = [
    'http://example.com/crop.png',
    'https://example.com/crop.png',
    SCRIPT,
    SCRIPT.replace('java', 'JaVa'),
    'file:///Users/someone/Desktop/crop.png',
    '/Users/someone/crop.png',
    'crop-demo',
    // The crop protocol is closed: one host, one path, 64 lowercase hex digits, nothing more.
    'skyberga-crop://crop-demo',
    `skyberga-crop://preview/${HEX.slice(1)}`,
    `skyberga-crop://preview/${HEX}0`,
    `skyberga-crop://preview/${HEX.toUpperCase()}`,
    `skyberga-crop://preview/${HEX.slice(1)}g`,
    `skyberga-crop://other/${HEX}`,
    `skyberga-crop://preview/x/${HEX}`,
    `skyberga-crop://preview/${HEX}/`,
    `skyberga-crop://preview/${HEX}?size=2`,
    `skyberga-crop://preview/${HEX}#a`,
    `skyberga-crop://user@preview/${HEX}`,
    `skyberga-crop:/preview/${HEX}`,
    `SKYBERGA-CROP://preview/${HEX}`,
    `skyberga-crops://preview/${HEX}`,
    ` ${CROP}`,
    `${CROP}\n`,
    'data:text/html;base64,PHNjcmlwdD4=',
    'data:image/svg+xml;base64,PHN2Zz4=',
    'data:image/png,rawbytes',
    'data:image/png;base64,AAAA" onerror="alert(1)',
    'data:image/png;base64,AA AA',
    ` ${PNG}`,
    // A blob counts only with this page's own web origin, whole, and one UUID after it.
    `blob:null/${UUID}`,
    `blob:file:///${UUID}`,
    `blob:https://example.com/${UUID}`,
    `blob:${ours}.evil.test/${UUID}`,
    `blob:https://evil.test@app.mexerica.test/${UUID}`,
    `blob:${ours}:8443/${UUID}`,
    `blob:http://app.mexerica.test/${UUID}`,
    `blob:${ours}/6c8d0b1e`,
    `blob:${ours}/${UUID}/more`,
    `blob:${ours}/${UUID}?x=1`,
    `blob:${ours}/${UUID.toUpperCase()}`,
    `blob:${ours}//${UUID}`,
    `blob:${UUID}`,
    'blob:http://localhost:5173/x y',
    'blob:',
    '',
    null,
    undefined,
    42,
    { src: PNG },
    `data:image/png;base64,${'A'.repeat(24_000_001)}`,
  ]

  for (const src of safe) assert.equal(safeCropSrc(src, ours), src)
  for (const src of unsafe) assert.equal(safeCropSrc(src, ours), null, String(src).slice(0, 60))
  // A page that cannot prove an origin of its own (none, opaque, a file) is given no blob at all.
  for (const origin of [null, 'null', 'file://', '', 'https://other.test', `${ours}/`, 'blob:'])
    for (const made of [ours, 'null', 'file://', ''])
      assert.equal(
        safeCropSrc(`blob:${made}/${UUID}`, origin),
        null,
        `${made} on ${String(origin)}`,
      )
  assert.equal(
    safeCropSrc(`blob:http://localhost:5173/${UUID}`, 'http://localhost:5173'),
    `blob:http://localhost:5173/${UUID}`,
  )
  // With no page at all (this test runs outside one), nothing but main's own two shapes pass.
  assert.equal(safeCropSrc(`blob:${ours}/${UUID}`), null)
  assert.equal(safeCropSrc(CROP), CROP)
  assert.equal(safeCropSrc(PNG), PNG)
  for (const src of safe.slice(0, 2)) assert.ok(isCropUrl(src), 'main gives exactly this shape')
})

test('the preview is asked only for a crop handle, and an unsafe answer is not passed on', async () => {
  for (const answer of ['https://example.com/a.png', SCRIPT, 7, new Error('x')]) {
    const raw = rawApi({ getCropPreviewSrc: answer })
    const api = resolveSkybergaPreloadApi(raw.window)

    assert.equal(await api?.getCropPreviewSrc('crop-demo'), null, String(answer))
  }
  const raw = rawApi()
  const api = resolveSkybergaPreloadApi(raw.window)

  assert.equal(await api?.getCropPreviewSrc('crop-demo'), PNG)
  assert.equal(
    await resolveSkybergaPreloadApi(rawApi({ getCropPreviewSrc: CROP }).window)?.getCropPreviewSrc(
      'crop-demo',
    ),
    CROP,
  )
  for (const ref of ['../../etc/passwd', 'file:///x', 'crop demo', '', 'CROP-1'])
    assert.equal(await api?.getCropPreviewSrc(ref), null)
  assert.deepEqual(
    called(raw.calls, 'getCropPreviewSrc').map((call) => call.args),
    [['crop-demo']],
    'main is never asked for anything but a crop handle',
  )
})

test('only a blob address is given back, and giving it back twice is harmless', () => {
  const revoked: string[] = []
  const real = URL.revokeObjectURL

  URL.revokeObjectURL = (src: string) => void revoked.push(src)
  try {
    releaseCropSrc('blob:null/one')
    releaseCropSrc(PNG)
    releaseCropSrc(CROP)
    releaseCropSrc(null)
    assert.deepEqual(revoked, ['blob:null/one'])
    URL.revokeObjectURL = () => {
      throw new Error('already gone')
    }
    assert.doesNotThrow(() => releaseCropSrc('blob:null/one'))
  } finally {
    URL.revokeObjectURL = real
  }
})

test('settings that carry anything more than settings are refused whole, as main refuses them', async () => {
  const leaks: Record<string, unknown> = {
    'a key beside the fields': { ...WITH_CONSENT, key: SECRET },
    'a piece of the key': { ...WITH_CONSENT, keySuffix: SECRET.slice(-4) },
    'in the shortcuts': { ...WITH_CONSENT, shortcuts: { ...WITH_CONSENT.shortcuts, key: SECRET } },
    'in an app': {
      ...WITH_CONSENT,
      mandatoryApps: [{ bundleId: 'com.apple.Passwords', name: 'Senhas', token: SECRET }],
    },
    'in the decision': { ...WITH_CONSENT, decision: { ...WITH_CONSENT.decision, apiKey: SECRET } },
    'in the spend': {
      ...WITH_CONSENT,
      cloudSpend: { spentCents: 340, capCents: 2000, currency: 'BRL', by: SECRET },
    },
  }

  for (const [where, leaky] of Object.entries(leaks)) {
    assert.equal(readSettings(leaky), null, where)
    assert.equal(isSettingsState(leaky), false, `main refuses it too: ${where}`)
    const api = resolveSkybergaPreloadApi(
      rawApi({ load: leaky, openKeyPrompt: { saved: true, settings: leaky } }).window,
    )

    await assert.rejects(() => api?.settings.load() ?? Promise.resolve(), where)
    await assert.rejects(() => api?.settings.openKeyPrompt() ?? Promise.resolve(), where)
  }
  assert.equal(readKeyPrompt({ saved: true, settings: WITH_CONSENT, key: SECRET }), null)
  // What is right comes through whole, as a copy: the page never holds main's own object.
  const api = resolveSkybergaPreloadApi(rawApi().window)
  const loaded = await api?.settings.load()

  assert.deepEqual(loaded, WITH_CONSENT)
  assert.notEqual(loaded, WITH_CONSENT)
  assert.deepEqual(Object.keys((await api?.settings.openKeyPrompt()) ?? {}).sort(), [
    'saved',
    'settings',
  ])
})

test('settings in a shape this page does not know are an error, not a guess', async () => {
  const wrong = [
    null,
    'settings',
    [],
    { ...WITH_CONSENT, mandatoryApps: undefined },
    { ...WITH_CONSENT, mandatoryApps: [{ bundleId: 'x' }] },
    { ...WITH_CONSENT, enabled: 'yes' },
    { ...WITH_CONSENT, keySaved: SECRET },
    { ...WITH_CONSENT, decision: { source: 'other', consent: true, availability: 'available' } },
    { ...WITH_CONSENT, decision: { source: 'cloud', consent: true, availability: 'missing_key' } },
    { ...WITH_CONSENT, cloudSpend: { spentCents: -1, capCents: 2000, currency: 'BRL' } },
    { ...WITH_CONSENT, cloudSpend: { spentCents: 340, capCents: 2000, currency: 'reais' } },
    { ...WITH_CONSENT, shortcuts: { pointAndAsk: 'ctrl+shift' } },
  ]

  for (const value of wrong) {
    assert.equal(readSettings(value), null)
    const api = resolveSkybergaPreloadApi(rawApi({ load: value, update: value }).window)

    await assert.rejects(() => api?.settings.load() ?? Promise.resolve())
    await assert.rejects(() => api?.settings.update({ enabled: true }) ?? Promise.resolve())
  }
  const api = resolveSkybergaPreloadApi(rawApi({ openKeyPrompt: { saved: true } }).window)

  await assert.rejects(() => api?.settings.openKeyPrompt() ?? Promise.resolve())
})

const app = (bundleId: unknown, name: unknown = 'Acme') => ({ bundleId, name })
/** A bundle id of exactly `n` characters. */
const long = (n: number) => `com.acme.${'a'.repeat(n - 9)}`
const say = (value: unknown) => JSON.stringify(value)?.slice(0, 90) ?? String(value)
// Each guard is called with the value alone: `filter` would hand it the index as a second
// argument, and a guard that takes one would read it.
const passed = (list: unknown[], guard: (value: unknown) => boolean) =>
  list.filter((value) => guard(value)).length

/** A guard with a second parameter of its own, as one of main's may have. */
const alone = (_value: unknown, more?: unknown) => more === undefined

// Regression (E.3.1 review): `list.filter(guard)` handed each guard the index as a second
// argument, which a guard that takes one (as main's `isConnectionTest` may) read as real.
test('a guard is asked about the value alone, never with its place in the list', () => {
  const given: number[] = []
  const counting = (...args: unknown[]) => given.push(args.length) > 0

  assert.equal(passed(['a', 'b', 'c'], counting), 3)
  assert.deepEqual(given, [1, 1, 1])
  assert.equal(passed([0, 1, 2], alone), 3, 'a second parameter is never filled by the index')
})

/** Every limit main checks, one value on each side of it. */
function wireCases() {
  const state = (over: object) => ({ ...WITH_CONSENT, ...over })
  const spend = (over: object) =>
    state({ cloudSpend: { spentCents: 1, capCents: 2, currency: 'BRL', ...over } })
  const keys = (pointAndAsk: unknown, focusHud: unknown = 'ctrl+shift+space') =>
    state({ shortcuts: { pointAndAsk, focusHud } })
  const { cloudSpend: _spend, ...noSpend } = WITH_CONSENT
  const { keySaved: _saved, ...noKeySaved } = WITH_CONSENT

  return {
    apps: [
      app('com.acme.app'),
      app(long(200)),
      app(long(201)),
      app(long(255)),
      app(long(256)),
      app('acme'),
      app('com.acme_x.app'),
      app('com.acme.app_1-b'),
      app('com..app'),
      app('com.acme.app '),
      app('.com.acme'),
      app('com.acme.ap/p'),
      app(''),
      app(7),
      app('com.acme.app', 'a'.repeat(160)),
      app('com.acme.app', 'a'.repeat(161)),
      app('com.acme.app', ''),
      app('com.acme.app', '   '),
      app('com.acme.app', ' Acme '),
      app('com.acme.app', 7),
      { bundleId: 'com.acme.app' },
      { bundleId: 'com.acme.app', name: 'Acme', path: '/x' },
      ['com.acme.app', 'Acme'],
      null,
      'com.acme.app',
      Object.assign(Object.create({ inherited: 1 }) as object, app('com.acme.app')),
      Object.assign(Object.create(null) as object, app('com.acme.app')),
    ],
    states: [
      WITH_CONSENT,
      state({ mandatoryApps: SAMPLE_MANDATORY_APPS }),
      state({ userApps: [app(long(201))] }),
      state({ userApps: [app(long(256))] }),
      state({ userApps: Array.from({ length: 100 }, () => app('com.acme.app')) }),
      state({ userApps: Array.from({ length: 101 }, () => app('com.acme.app')) }),
      // A hole in the list is not an app.
      state({ userApps: Object.assign([app('com.acme.app')], { length: 2 }) }),
      state({ mandatoryApps: 'none' }),
      keys('a'),
      keys('ctrl+shift+alt+meta+k'),
      keys('ctrl+shift+alt+meta+k+j'),
      keys('Ctrl+Shift'),
      keys('ctrl + shift'),
      keys('ctrl+'),
      keys(''),
      keys(`${'a'.repeat(9)}+${'b'.repeat(9)}+${'c'.repeat(9)}+${'d'.repeat(9)}+${'e'.repeat(8)}`),
      keys(`${'a'.repeat(9)}+${'b'.repeat(9)}+${'c'.repeat(9)}+${'d'.repeat(9)}+${'e'.repeat(9)}`),
      keys('ctrl+shift', 'a'.repeat(49)),
      keys('ctrl+shift', 'a'.repeat(48)),
      keys('ctrl+shift', undefined),
      state({ shortcuts: { pointAndAsk: 'ctrl+shift' } }),
      state({ shortcuts: { pointAndAsk: 'ctrl+shift', focusHud: 'ctrl+k', more: 'ctrl+j' } }),
      state({ cloudSpend: null }),
      state({ cloudSpend: undefined }),
      noSpend,
      noKeySaved,
      spend({}),
      spend({ spentCents: 0, capCents: 0 }),
      spend({ spentCents: -1 }),
      spend({ spentCents: 1.5 }),
      spend({ capCents: Number.MAX_SAFE_INTEGER }),
      spend({ capCents: Number.MAX_SAFE_INTEGER + 1 }),
      spend({ capCents: '2' }),
      spend({ currency: 'brl' }),
      spend({ currency: 'BRLX' }),
      spend({ by: 'x' }),
      state({ enabled: 1 }),
      state({ allowAct: null }),
      state({ listenWhilePointing: 'no' }),
      state({ keySaved: 'yes' }),
      state({ decision: { source: 'byok', consent: false, availability: 'missing_key' } }),
      state({ decision: { source: 'cloud', consent: false, availability: 'missing_key' } }),
      state({ decision: null }),
      state({ extra: true }),
      null,
      [],
      'settings',
    ],
    tests: [
      { ok: true, latencyMs: 0 },
      { ok: true, latencyMs: 211.6 },
      { ok: true, latencyMs: 12, model: 'jev-1.16.0' },
      { ok: true, latencyMs: 12, model: 'jev-1' },
      { ok: true, latencyMs: 12, model: undefined },
      { ok: true, latencyMs: -1 },
      { ok: true, latencyMs: Number.NaN },
      { ok: true, latencyMs: Number.POSITIVE_INFINITY },
      { ok: true, latencyMs: '12' },
      { ok: true },
      { ok: true, latencyMs: 12, key: SECRET },
      { ok: false, reason: 'offline' },
      { ok: false, reason: 'invalid_key', status: 401 },
      { ok: false, reason: 'missing_key' },
      { ok: false, reason: 'budget_exhausted', status: 100 },
      { ok: false, reason: 'consent_required', status: 599 },
      { ok: false, reason: 'offline', status: 99 },
      { ok: false, reason: 'offline', status: 600 },
      { ok: false, reason: 'offline', status: 200.5 },
      { ok: false, reason: 'offline', status: '500' },
      { ok: false, reason: 'offline', status: undefined },
      { ok: false, reason: SECRET },
      { ok: false },
      { ok: false, reason: 'offline', body: SECRET },
      { reason: 'offline' },
      { ok: 'true', latencyMs: 1 },
      { ok: 0, reason: 'offline' },
      null,
      'ok',
      [],
    ],
  }
}

test('this page reads the settings with the very limits main checks them with', () => {
  const cases = wireCases()

  for (const value of cases.apps)
    assert.equal(readApp(value) !== null, isProtectedApp(value), `app ${say(value)}`)
  for (const value of cases.states) {
    assert.equal(readSettings(value) !== null, isSettingsState(value), `state ${say(value)}`)
    const prompt = { saved: false, settings: value }

    assert.equal(readKeyPrompt(prompt) !== null, isKeyPromptResult(prompt), `prompt ${say(value)}`)
  }
  for (const value of cases.tests)
    assert.equal(
      readConnectionVerdict(value) !== null,
      isConnectionTest(value),
      `test ${say(value)}`,
    )
  // Both sides of each limit were really met, so the table above is not agreeing on nothing.
  assert.ok(passed(cases.apps, isProtectedApp) >= 8)
  assert.ok(passed(cases.states, isSettingsState) >= 12)
  assert.ok(passed(cases.tests, isConnectionTest) >= 8)
  for (const [list, guard] of [
    [cases.apps, isProtectedApp],
    [cases.states, isSettingsState],
    [cases.tests, isConnectionTest],
  ] as const)
    assert.ok(passed(list, guard) < list.length - 5)
  // What passes is passed on as it was: no rounding, no trimming, nothing put in its place.
  assert.deepEqual(readConnectionVerdict({ ok: true, latencyMs: 211.6 }), {
    ok: true,
    latencyMs: 211.6,
  })
  assert.deepEqual(readApp({ bundleId: 'com.acme.app', name: ' Acme ' }), {
    bundleId: 'com.acme.app',
    name: ' Acme ',
  })
  for (const value of cases.states.filter((state) => isSettingsState(state)))
    assert.deepEqual(readSettings(value), value)
})

test('no source is called until main has said consent is given', async () => {
  const off = { ...WITH_CONSENT, decision: { ...WITH_CONSENT.decision, consent: false } }
  const raw = rawApi({ load: off, update: WITH_CONSENT })
  const api = resolveSkybergaPreloadApi(raw.window)
  const refused = { ok: false, reason: 'consent_required' }

  assert.ok(api)
  assert.deepEqual(await api.settings.testConnection('cloud'), refused, 'before anything loaded')
  await api.settings.load()
  assert.deepEqual(await api.settings.testConnection('byok'), refused)
  assert.equal(called(raw.calls, 'testConnection').length, 0, 'nothing left this page')
  await api.settings.update({ consent: true })
  assert.deepEqual(await api.settings.testConnection('cloud'), { ok: true, latencyMs: 12 })
  assert.deepEqual(
    called(raw.calls, 'testConnection').map((call) => call.args),
    [['cloud']],
    'one call, to the source that was asked, and no other',
  )
  assert.deepEqual(await api.settings.testConnection('other' as never), {
    ok: false,
    reason: 'offline',
  })
  assert.equal(called(raw.calls, 'testConnection').length, 1)
})

/** A settings side whose answers the test gives one at a time, in the order it chooses. */
function slowSettings() {
  const waiting: { name: string; settle: (value: unknown) => void; fail: () => void }[] = []
  const raw = rawApi()
  const slow = (name: string) => () =>
    new Promise((resolve, reject) =>
      waiting.push({ name, settle: resolve, fail: () => reject(new Error('transport')) }),
    )

  Object.assign(raw.api.settings, {
    load: slow('load'),
    update: slow('update'),
    openKeyPrompt: slow('openKeyPrompt'),
  })
  const api = resolveSkybergaPreloadApi(raw.window)

  assert.ok(api)
  const tests = () => called(raw.calls, 'testConnection').length
  const canTest = async () => (await api.settings.testConnection('cloud')).ok

  return { api, raw, waiting, tests, canTest }
}

const NO_CONSENT = { ...WITH_CONSENT, decision: { ...WITH_CONSENT.decision, consent: false } }
const quiet = (promise: Promise<unknown>) => promise.catch(() => null)

test('consent is taken back at the request, before main answers, and no older answer restores it', async () => {
  const { api, waiting, tests, canTest } = slowSettings()
  const first = api.settings.load()

  waiting[0]?.settle(WITH_CONSENT)
  await first
  assert.equal(await canTest(), true)
  // A read is still out when the person takes consent back.
  const late = api.settings.load()
  const revoke = api.settings.update({ consent: false })

  assert.equal(await canTest(), false, 'off from the request, with main yet to answer')
  assert.equal(tests(), 1)
  // The older read answers with the consent it saw: it does not count any more.
  waiting[1]?.settle(WITH_CONSENT)
  assert.deepEqual(await late, WITH_CONSENT)
  assert.equal(await canTest(), false, 'an answer older than the taking back restores nothing')
  waiting[2]?.settle(NO_CONSENT)
  await revoke
  assert.equal(await canTest(), false)
  assert.equal(tests(), 1, 'nothing left this page after the taking back')
  // Only a new answer from main, saying consent is given, turns testing on again.
  const again = api.settings.update({ consent: true })

  assert.equal(await canTest(), false, 'asking is not being answered')
  waiting[3]?.settle(WITH_CONSENT)
  await again
  assert.equal(await canTest(), true)
})

test('an answer that cannot be read, or a call that fails, leaves no consent standing', async () => {
  type Waiting = ReturnType<typeof slowSettings>['waiting'][number]
  const breaks: Record<string, (entry: Waiting) => void> = {
    'an unreadable answer': (entry) => entry.settle({ ...WITH_CONSENT, key: SECRET }),
    'no answer at all': (entry) => entry.settle(null),
    'a failed call': (entry) => entry.fail(),
  }

  for (const [how, broke] of Object.entries(breaks))
    for (const name of ['load', 'update', 'openKeyPrompt'] as const) {
      const { api, waiting, tests, canTest } = slowSettings()
      const first = api.settings.load()

      waiting[0]?.settle(WITH_CONSENT)
      await first
      assert.equal(await canTest(), true)
      const call =
        name === 'update' ? api.settings.update({ enabled: false }) : api.settings[name]()
      const entry = waiting[1]

      assert.ok(entry)
      broke(entry)
      await assert.rejects(call, `${how} on ${name} is an error for the page`)
      assert.equal(await canTest(), false, `${how} on ${name}`)
      assert.equal(tests(), 1)
      // And an older answer cannot bring it back after the failure.
      const reload = api.settings.load()

      waiting[2]?.settle(name === 'openKeyPrompt' ? NO_CONSENT : WITH_CONSENT)
      await reload
      assert.equal(await canTest(), name !== 'openKeyPrompt')
    }
})

test('answers out of order: the newest request decides, whenever the older ones arrive', async () => {
  const { api, waiting, canTest } = slowSettings()
  const older = api.settings.load()
  const newer = api.settings.load()

  // The newer read fails first; the older one then answers with consent.
  waiting[1]?.fail()
  await quiet(newer)
  waiting[0]?.settle(WITH_CONSENT)
  await older
  assert.equal(await canTest(), false, 'the failure of the newer request stands')
  const a = api.settings.update({ consent: true })
  const b = api.settings.update({ consent: false })
  const c = api.settings.openKeyPrompt()

  waiting[4]?.settle({ saved: false, settings: NO_CONSENT })
  await c
  waiting[2]?.settle(WITH_CONSENT)
  waiting[3]?.settle(WITH_CONSENT)
  await Promise.all([a, b])
  assert.equal(await canTest(), false, 'older answers do not speak over the newest')
})

test('a test that was out when consent was taken back is not shown as a test', async () => {
  const raw = rawApi({ update: NO_CONSENT })
  const out: ((value: unknown) => void)[] = []

  raw.api.settings.testConnection = () => new Promise((resolve) => out.push(resolve))
  const api = resolveSkybergaPreloadApi(raw.window)

  assert.ok(api)
  await api.settings.load()
  const running = api.settings.testConnection('cloud')

  void quiet(api.settings.update({ consent: false }))
  out[0]?.({ ok: true, latencyMs: 12 })
  assert.deepEqual(await running, { ok: false, reason: 'consent_required' })
  assert.equal(out.length, 1)
})

/** A settings side like `slowSettings`, whose connection tests are also answered by hand. */
function slowTests() {
  const side = slowSettings()
  const out: { settle: (value: unknown) => void; fail: () => void }[] = []

  side.raw.api.settings.testConnection = () =>
    new Promise((resolve, reject) =>
      out.push({ settle: resolve, fail: () => reject(new Error('transport')) }),
    )

  return { ...side, out }
}

const REQUIRED = { ok: false, reason: 'consent_required' }
const PASSED = { ok: true, latencyMs: 12 }

/** Whether a test asked now leaves the page: main is called before anything is awaited. */
function leavesNow({ api, out }: ReturnType<typeof slowTests>) {
  const before = out.length

  void api.settings.testConnection('cloud')

  return out.length > before
}

// B8: a taking back is never undone for a call that was already out.
test('a test out while consent was taken back and given again is still not shown as a test', async () => {
  const endings: [string, (call: ReturnType<typeof slowTests>['out'][number]) => void][] = [
    ['a passed test', (call) => call.settle(PASSED)],
    ['a failed call', (call) => call.fail()],
  ]

  const cases = endings.flatMap((ending) =>
    [true, false].map((answered) => [...ending, answered] as const),
  )

  for (const [how, end, answered] of cases) {
    const side = slowTests()
    const { api, waiting, out } = side
    const first = api.settings.load()

    waiting[0]?.settle(WITH_CONSENT)
    await first
    const running = api.settings.testConnection('cloud')
    // Taken back, and given again. Main agrees to both, or never answers the taking back.
    const off = api.settings.update({ consent: false })

    if (answered) {
      waiting[1]?.settle(NO_CONSENT)
      await off
    }
    const on = api.settings.update({ consent: true })

    waiting[2]?.settle(WITH_CONSENT)
    await on
    assert.equal(leavesNow(side), true, 'consent stands again')
    assert.ok(out[0])
    end(out[0])
    assert.deepEqual(await running, REQUIRED, `${how}, asked under a consent that was taken back`)
    // The consent that stands now is good for a test asked now.
    const fresh = api.settings.testConnection('cloud')

    out.at(-1)?.settle(PASSED)
    assert.deepEqual(await fresh, PASSED)
  }
})

test('an older answer arriving after the newest one says nothing: neither yes nor no', async () => {
  const endings: [string, (entry: ReturnType<typeof slowSettings>['waiting'][number]) => void][] = [
    ['an older no', (entry) => entry.settle(NO_CONSENT)],
    ['an older failure', (entry) => entry.fail()],
    ['an older unreadable answer', (entry) => entry.settle(null)],
  ]

  for (const [how, end] of endings) {
    const { api, waiting, canTest } = slowSettings()
    const older = api.settings.load()
    const newer = api.settings.update({ consent: true })

    // Main's last word arrives first, and it is a yes.
    waiting[1]?.settle(WITH_CONSENT)
    await newer
    assert.equal(await canTest(), true)
    assert.ok(waiting[0])
    end(waiting[0])
    await quiet(older)
    assert.equal(await canTest(), true, `${how} is from before main's last word`)
  }
})

test('a test out when consent could not be confirmed is not shown, even once it is confirmed again', async () => {
  const { api, waiting, out } = slowTests()
  const first = api.settings.load()

  waiting[0]?.settle(WITH_CONSENT)
  await first
  const running = api.settings.testConnection('byok')
  const broken = api.settings.load()

  waiting[1]?.fail()
  await quiet(broken)
  const again = api.settings.load()

  waiting[2]?.settle(WITH_CONSENT)
  await again
  out[0]?.settle(PASSED)
  assert.deepEqual(await running, REQUIRED)
  // With nothing taken back meanwhile, a reload that confirms consent leaves a test alone.
  const steady = api.settings.testConnection('byok')
  const reload = api.settings.load()

  waiting[3]?.settle(WITH_CONSENT)
  await reload
  out[1]?.settle(PASSED)
  assert.deepEqual(await steady, PASSED)
})

test('with a newer read still out, the older answer does not give consent', async () => {
  const { api, waiting, tests, canTest } = slowSettings()
  const older = api.settings.load()
  const newer = api.settings.load()

  // The older read answers first, with consent. Main's last word is still on its way.
  waiting[0]?.settle(WITH_CONSENT)
  assert.deepEqual(await older, WITH_CONSENT, 'the answer itself is passed on')
  assert.equal(await canTest(), false, 'not yet: the newest request has not been answered')
  assert.equal(tests(), 0, 'nothing left this page')
  waiting[1]?.settle(WITH_CONSENT)
  await newer
  assert.equal(await canTest(), true, 'the answer to the newest request gives it')
  assert.equal(tests(), 1)
})

test('only the newest request gives consent; an older no takes it away at once', async () => {
  const { api, waiting, tests, canTest } = slowSettings()
  const older = api.settings.load()
  const newer = api.settings.openKeyPrompt()

  // The newest says no, while the older one, answering first, said yes.
  waiting[0]?.settle(WITH_CONSENT)
  await older
  waiting[1]?.settle({ saved: true, settings: NO_CONSENT })
  await newer
  assert.equal(await canTest(), false)
  assert.equal(tests(), 0)
  // Consent stands, and two reads go out. The older one says no: off, without waiting.
  const grant = api.settings.update({ consent: true })

  waiting[2]?.settle(WITH_CONSENT)
  await grant
  assert.equal(await canTest(), true)
  const a = api.settings.load()
  const b = api.settings.load()

  waiting[3]?.settle(NO_CONSENT)
  await a
  assert.equal(await canTest(), false, 'a no is never waited out')
  waiting[4]?.settle(WITH_CONSENT)
  await b
  assert.equal(await canTest(), true, 'and the newest answer is main’s last word')
  assert.equal(tests(), 2)
})

test('a test answer is read in its known shape; anything else is no answer', () => {
  const good = { ok: true, latencyMs: 211.6, model: 'jev-1.16.0' }
  const refused = { ok: false, reason: 'invalid_key', status: 401 }

  assert.deepEqual(readConnectionTest(good), good)
  assert.deepEqual(readConnectionTest(refused), refused)
  for (const value of [
    null,
    'ok',
    { ok: true },
    { ok: false, reason: SECRET },
    { ok: 'true' },
    { ...good, key: SECRET },
    { ...good, model: SECRET },
    { ...refused, body: SECRET },
  ])
    assert.deepEqual(readConnectionTest(value), { ok: false, reason: 'offline' })
})

test('the key window is asked for with nothing or one known word, and the app picker answers an app or nothing', async () => {
  const raw = rawApi({ pickApp: { bundleId: 'com.tinyspeck.slackmacgap', name: 'Slack' } })
  const api = resolveSkybergaPreloadApi(raw.window)

  assert.ok(api)
  const open = api.settings.openKeyPrompt as (...args: unknown[]) => Promise<unknown>
  const asked = () => called(raw.calls, 'openKeyPrompt').map((call) => call.args)

  // Anything that is not one of the two key sources is refused here: main is never asked, so
  // nothing typed on this page can ride to the window.
  for (const args of [[SECRET], [undefined], ['cloud'], ['openrouter', SECRET], [null], [{}]])
    await assert.rejects(() => open(...args), /no key window for that source/)
  assert.deepEqual(asked(), [], 'main was not asked')
  await open()
  await open('byok')
  assert.deepEqual(asked(), [[], []], 'the TypeSafe window is asked for with nothing, as before')
  await open('openrouter')
  assert.deepEqual(asked().at(-1), ['openrouter'], 'the OpenRouter window by its one word')
  assert.deepEqual(await api.settings.pickApp(), {
    bundleId: 'com.tinyspeck.slackmacgap',
    name: 'Slack',
  })
  for (const pick of [{ name: 'No id' }, { bundleId: 'com.acme.app', name: 'Acme', path: '/x' }]) {
    const none = resolveSkybergaPreloadApi(rawApi({ pickApp: pick }).window)

    assert.equal(await none?.settings.pickApp(), null)
  }
})

test('a focus request carries the place main named and nothing else, or it is dropped', () => {
  const raw = rawApi()
  const api = resolveSkybergaPreloadApi(raw.window)
  const asked: unknown[][] = []
  const off = api?.onFocusRequest((...args: unknown[]) => asked.push(args))
  const send = raw.focus[0] as (...args: unknown[]) => void

  send('composer', SECRET)
  send('approval')
  assert.deepEqual(asked, [['composer'], ['approval']])
  // No place, or a place this panel does not have: nothing is focused by guessing.
  for (const target of [undefined, null, '', 'card', 'Approval', 'composer ', 1, ['approval'], {}])
    send(target)
  assert.equal(asked.length, 2)
  off?.()
  assert.equal(raw.focus.length, 0)
})

/** The preload as the window really gets it: Sol's own code, over a channel the test answers. */
function realPreload(answers: Record<string, unknown>) {
  const invoked: { channel: string; args: unknown[] }[] = []
  const listeners = new Map<string, Set<(event: unknown, value: unknown) => void>>()
  const ipc = {
    invoke: (channel: string, ...args: unknown[]) => {
      invoked.push({ channel, args })
      const value = answers[channel]

      return value instanceof Error ? Promise.reject(value) : Promise.resolve(value)
    },
    on: (channel: string, listener: (event: unknown, value: unknown) => void) => {
      listeners.set(channel, (listeners.get(channel) ?? new Set()).add(listener))
    },
    removeListener: (channel: string, listener: (event: unknown, value: unknown) => void) => {
      listeners.get(channel)?.delete(listener)
    },
  }
  const push = (channel: string, value: unknown) =>
    listeners.get(channel)?.forEach((listener) => listener({}, value))
  const api = resolveSkybergaPreloadApi({ mexericaSkyberga: createSkybergaPreloadApi(ipc, true) })

  assert.ok(api, 'the real preload API is whole for this page')

  return { api, invoked, push, listeners }
}

test('over the real preload, the crop address main gives is drawn and no other is', async () => {
  const { api, invoked } = realPreload({ [SETTINGS_IPC.crop]: CROP })

  assert.equal(await api.getCropPreviewSrc('crop-demo'), CROP)
  assert.deepEqual(invoked, [{ channel: SETTINGS_IPC.crop, args: ['crop-demo'] }])
  for (const answer of [
    `skyberga-crop://preview/${HEX.slice(1)}`,
    `skyberga-crop://preview/${HEX}?x=1`,
    `skyberga-crop://other/${HEX}`,
    `https://example.com/${HEX}.png`,
    `file:///Users/someone/${HEX}.png`,
    PNG,
    SCRIPT,
    null,
    new Error('no such crop'),
  ]) {
    const side = realPreload({ [SETTINGS_IPC.crop]: answer })

    assert.equal(await side.api.getCropPreviewSrc('crop-demo'), null, String(answer).slice(0, 50))
  }
  // A handle that is not a crop handle never reaches main.
  const side = realPreload({ [SETTINGS_IPC.crop]: CROP })

  assert.equal(await side.api.getCropPreviewSrc('../secrets'), null)
  assert.deepEqual(side.invoked, [])
  // In a frame that is not the window's own there is no API, and so no Skyberga.
  assert.equal(
    resolveSkybergaPreloadApi({
      mexericaSkyberga: createSkybergaPreloadApi(side.api as never, false),
    }),
    null,
  )
})

test('over the real preload, settings main accepts load here: a 201 character bundle id too', async () => {
  const bundleId = `com.acme.${'a'.repeat(192)}`
  const state = {
    ...WITH_CONSENT,
    mandatoryApps: [{ bundleId, name: 'Gerenciador Acme' }],
    userApps: [{ bundleId: `com.acme.${'b'.repeat(246)}`, name: 'n'.repeat(160) }],
    cloudSpend: { spentCents: 340, capCents: 2000, currency: 'BRL' },
  }

  assert.equal(bundleId.length, 201)
  assert.ok(isSettingsState(state), 'main sends this')
  const { api, invoked } = realPreload({
    [SETTINGS_IPC.load]: state,
    [SETTINGS_IPC.update]: state,
    [SETTINGS_IPC.openKeyPrompt]: { saved: true, settings: state },
    [SETTINGS_IPC.pickApp]: state.userApps[0],
    [SETTINGS_IPC.testConnection]: { ok: true, latencyMs: 211.6, model: 'jev-1.14.0' },
  })

  assert.deepEqual(await api.settings.load(), state)
  assert.deepEqual(await api.settings.update({ userApps: state.userApps }), state)
  assert.deepEqual(await api.settings.openKeyPrompt(), { saved: true, settings: state })
  assert.deepEqual(await api.settings.pickApp(), state.userApps[0])
  assert.deepEqual(await api.settings.testConnection('cloud'), {
    ok: true,
    latencyMs: 211.6,
    model: 'jev-1.14.0',
  })
  assert.deepEqual(invoked.at(-1), { channel: SETTINGS_IPC.testConnection, args: ['cloud'] })
  assert.deepEqual(
    invoked.find((call) => call.channel === SETTINGS_IPC.openKeyPrompt)?.args,
    [],
    'nothing rides to the key window',
  )
  // One character past main's limit, main and this page refuse together.
  const over = { ...state, mandatoryApps: [{ bundleId: `com.acme.${'a'.repeat(247)}`, name: 'X' }] }
  const side = realPreload({ [SETTINGS_IPC.load]: over })

  assert.equal(isSettingsState(over), false)
  await assert.rejects(() => side.api.settings.load())
  assert.deepEqual(await side.api.settings.testConnection('cloud'), {
    ok: false,
    reason: 'consent_required',
  })
})

test('over the real preload, a focus request arrives with its place, and only its place', () => {
  const { api, push, listeners } = realPreload({})
  const asked: unknown[] = []
  const off = api.onFocusRequest((target) => asked.push(target))

  push(SETTINGS_IPC.focus, 'approval')
  push(SETTINGS_IPC.focus, 'composer')
  push(SETTINGS_IPC.focus, 'card')
  push(SETTINGS_IPC.focus, undefined)
  assert.deepEqual(asked, ['approval', 'composer'])
  off()
  assert.equal(listeners.get(SETTINGS_IPC.focus)?.size, 0)
})

// Point and Ask 1.1
const pointFixtures = createPointFixtures(FIXTURE_NOW) as Record<string, SessionSnapshot>
const SCOPE = { sessionId: fixtures.idle?.sessionId ?? '', generation: 3 }

/** A preload with 1.1: the two calls recorded, answering what the test says main answers. */
function pointApi(answers: { pins?: unknown; reply?: unknown } = {}) {
  const raw = rawApi()
  const asked: { name: string; command: unknown }[] = []
  const answer = (name: 'pins' | 'reply') => (command: unknown) => {
    asked.push({ name, command })
    const value = name in answers ? answers[name] : { ok: true, snapshot: pointFixtures.dragging }

    return value instanceof Error ? Promise.reject(value) : Promise.resolve(value)
  }
  const point = { pins: answer('pins'), reply: answer('reply') }

  Object.assign(raw.api, { point })
  const api = resolveSkybergaPreloadApi(raw.window)

  assert.ok(api?.point, 'a preload with 1.1 gives the panel its point side')

  return { api, point: api.point, asked }
}

test('1.1 is optional: a preload without it is whole, and half of it is none of it', () => {
  const old = resolveSkybergaPreloadApi(rawApi().window)

  assert.ok(old, 'the 1.0 preload still resolves')
  assert.equal('point' in old, false)
  for (const point of [
    null,
    'point',
    {},
    { pins: () => null },
    { reply: () => null },
    { pins: 'pins', reply: () => null },
  ]) {
    const raw = rawApi()

    Object.assign(raw.api, { point })
    const api = resolveSkybergaPreloadApi(raw.window)

    assert.ok(api, 'the rest of the API is not lost with it')
    assert.equal('point' in api, false, JSON.stringify(point))
  }
  assert.equal(typeof pointApi().point.pins, 'function')
})

test('the snapshots of 1.1 are read as main sends them, and no more than five pins', () => {
  for (const [name, snapshot] of Object.entries(pointFixtures))
    assert.deepEqual(readSnapshot(snapshot), snapshot, name)
  const pins = pointFixtures.dragging?.pins ?? []
  const more = (count: number) =>
    Array.from({ length: count }, (_, at) => ({
      ...pins[0],
      pinId: `pin-${String(at)}`,
      index: at + 1,
    }))

  assert.equal(SKYBERGA_MAX_PINS, 5)
  assert.ok(readSnapshot({ ...pointFixtures.dragging, pins: more(5) }))
  for (const wrong of [
    { pins: more(6) },
    { pins: [pins[0], pins[0]] },
    { pins: [{ ...pins[0], index: 6 }] },
    { pins: [{ ...pins[0], index: 0 }] },
    { pins: [{ ...pins[0], axToken: SECRET }] },
    { pins: [{ ...pins[0], appName: ' ' }] },
    { pins: [{ ...pins[1], bounds: { x: 0, y: 0, width: 15, height: 90 } }] },
    { dragRegion: { x: 0, y: 0, width: 8, height: 8 } },
    { pointReply: { id: 'r', text: ' ', createdAt: FIXTURE_NOW, canPasteToTarget: true } },
    {
      pointReply: {
        id: 'r',
        text: 'ok',
        createdAt: FIXTURE_NOW,
        canPasteToTarget: true,
        pasteBlockedReason: 'window_changed',
      },
    },
  ])
    assert.equal(readSnapshot({ ...pointFixtures.dragging, ...wrong }), null, JSON.stringify(wrong))
  // An area is only being dragged while pointing, and an ended session keeps nothing of 1.1.
  assert.equal(
    readSnapshot({ ...pointFixtures.preview, dragRegion: pointFixtures.dragging?.dragRegion }),
    null,
  )
  assert.equal(readSnapshot({ ...fixtures.stopped, pins }), null)
})

test('a pin command leaves only in one of its four closed shapes', async () => {
  const good = [
    { ...SCOPE, type: 'addAxPin' },
    { ...SCOPE, type: 'clearPins' },
    { ...SCOPE, type: 'removePin', pinId: 'pin-area' },
    { ...SCOPE, type: 'addRegionPin', bounds: { x: -180, y: 120, width: 16, height: 16 } },
  ]
  const bad = [
    null,
    { type: 'clearPins' },
    { ...SCOPE, type: 'removePin' },
    { ...SCOPE, type: 'removeAll' },
    { ...SCOPE, type: 'addAxPin', axToken: SECRET },
    { ...SCOPE, type: 'addAxPin', bounds: { x: 0, y: 0, width: 40, height: 40 } },
    { ...SCOPE, type: 'clearPins', pinId: 'pin-area' },
    { ...SCOPE, type: 'addRegionPin', bounds: { x: 0, y: 0, width: 15, height: 16 } },
    {
      ...SCOPE,
      type: 'addRegionPin',
      bounds: { x: 0, y: 0, width: 16, height: 16 },
      cropRef: 'crop-x',
    },
    { ...SCOPE, generation: '3', type: 'clearPins' },
  ]
  const { point, asked } = pointApi()

  for (const command of good) assert.equal((await point.pins(command as never)).ok, true)
  assert.deepEqual(
    asked.map((call) => call.command),
    good,
    'each as it was built',
  )
  for (const command of bad)
    assert.deepEqual(
      await point.pins(command as never),
      { ok: false, error: 'invalid_command' },
      JSON.stringify(command),
    )
  assert.equal(asked.length, good.length, 'nothing else reached main')
})

test('what main answers about pins is read again: a refusal as it is, anything else as no answer', async () => {
  const command = { ...SCOPE, type: 'clearPins' } as const
  const through = [
    { ok: true, snapshot: pointFixtures.preview },
    { ok: false, error: 'pin_limit' },
    { ok: false, error: 'pin_not_found' },
    { ok: false, error: 'stale_generation' },
    { ok: false, error: 'policy_denied' },
  ]

  for (const answer of through)
    assert.deepEqual(await pointApi({ pins: answer }).point.pins(command), answer)
  for (const answer of [
    null,
    'ok',
    { ok: true },
    { ok: true, snapshot: { ...pointFixtures.preview, pins: 'many' } },
    { ok: false, error: 'pin_exploded' },
    { ok: false, error: 'pin_limit', pins: 6 },
    new Error('transport'),
  ])
    assert.deepEqual(
      await pointApi({ pins: answer }).point.pins(command),
      { ok: false, error: 'comm_error' },
      String(answer),
    )
})

test('an action on an answer names the answer and the action, never a text or a place', async () => {
  const request = { ...SCOPE, replyId: 'reply-send' }
  const { point, asked } = pointApi({ reply: { ...request, action: 'copy', ok: true } })

  assert.deepEqual(await point.reply({ ...request, action: 'copy' }), {
    ...request,
    action: 'copy',
    ok: true,
  })
  assert.deepEqual(asked, [{ name: 'reply', command: { ...request, action: 'copy' } }])
  for (const command of [
    { ...request, action: 'cut' },
    { ...request, action: 'copy', text: SECRET },
    { ...request, action: 'paste_to_target', target: { appPid: 1, windowId: 2 } },
    { ...request, action: 'paste_to_target', facts: { targetProtected: false } },
    { replyId: 'reply-send', action: 'copy' },
    { ...request },
    null,
  ]) {
    const result = await point.reply(command as never)

    assert.equal(result.ok, false, JSON.stringify(command))
    assert.equal(!result.ok && result.reason, 'comm_error')
  }
  assert.equal(asked.length, 1, 'none of those reached main')
})

test('main’s answer about an action counts only if it is about that very request', async () => {
  const paste = { ...SCOPE, replyId: 'reply-send', action: 'paste_to_target' } as const
  const failed = { ...paste, ok: false, reason: 'comm_error' }
  const blocks = [
    'target_protected',
    'window_changed',
    'sensitive_input',
    'target_unavailable',
    'paste_not_allowed',
  ]

  for (const reason of [...blocks, 'stale_generation', 'stale_reply', 'policy_denied']) {
    const answer = { ...paste, ok: false, reason }

    assert.deepEqual(await pointApi({ reply: answer }).point.reply(paste), answer, reason)
  }
  for (const answer of [
    { ...paste, ok: true, replyId: 'reply-other' },
    { ...paste, ok: true, action: 'copy' },
    { ...paste, ok: true, generation: 4 },
    { ...paste, ok: true, sessionId: 'another-session' },
    { ...paste, ok: true, pasted: SECRET },
    { ...paste, ok: false, reason: 'no_idea' },
    { ...paste, ok: false },
    { ok: true },
    true,
    null,
    new Error('transport'),
  ])
    assert.deepEqual(await pointApi({ reply: answer }).point.reply(paste), failed, String(answer))
  // A paste refusal is only ever an answer to a paste.
  const copy = { ...paste, action: 'copy' } as const

  assert.deepEqual(
    await pointApi({ reply: { ...copy, ok: false, reason: 'window_changed' } }).point.reply(copy),
    { ...copy, ok: false, reason: 'comm_error' },
  )
})
