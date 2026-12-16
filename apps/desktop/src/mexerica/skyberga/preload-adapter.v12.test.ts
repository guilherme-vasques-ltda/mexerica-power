// The adapter over the 1.2 contract: Background and the evidence of an action in the session,
// and OpenRouter as the third source in the settings. What 1.1 guaranteed is tested next door.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  createSkybergaFixtures,
  createV12Fixtures,
  FIXTURE_NOW,
} from '../../../../../packages/skyberga/src/fixtures.ts'
import {
  ACTION_VIAS,
  allowsActionVia,
  JEV_MODELS,
  JEV_SOURCES,
  OBSERVED_SUMMARIES,
  SKYBERGA_MODES,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import { DEFAULT_SETTINGS } from './memory-settings.ts'
import { readSnapshot, resolveSkybergaPreloadApi } from './preload-adapter.ts'
import { readConnectionTest, readKeyPrompt, readSettings } from './settings-shape.ts'

import type { JevSource, SessionSnapshot, SkybergaSettingsState } from './bridge.ts'

const fixtures = createSkybergaFixtures(FIXTURE_NOW) as Record<string, SessionSnapshot>
const v12 = createV12Fixtures(FIXTURE_NOW)
const SECRET = 'sk-or-v1-9f8e7d6c5b4a3f2e'
const decided = (source: JevSource, consent = true): SkybergaSettingsState['decision'] =>
  source === 'openrouter'
    ? { source, model: JEV_MODELS.openrouter, consent, availability: 'available' }
    : { source, consent, availability: 'available' }
const settingsOf = (source: JevSource, consent = true): SkybergaSettingsState => ({
  ...DEFAULT_SETTINGS,
  enabled: true,
  keySaved: true,
  openrouterKeySaved: true,
  decision: decided(source, consent),
})

type Call = { name: string; args: unknown[] }

const unsubscribe = () => null

/** What a preload would put on `window`. Each settings call waits for the test to answer it. */
function side(first: unknown = settingsOf('openrouter')) {
  const calls: Call[] = []
  const out: { name: string; settle: (value: unknown) => void }[] = []
  const commands: unknown[] = []
  const slow =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({ name, args })

      return new Promise((resolve) => out.push({ name, settle: resolve }))
    }
  const settings = {
    load: slow('load'),
    update: slow('update'),
    pickApp: () => Promise.resolve(null),
    openKeyPrompt: slow('openKeyPrompt'),
    testConnection: slow('testConnection'),
  }
  const window = {
    mexericaSkyberga: {
      session: {
        getSnapshot: () => Promise.resolve(null),
        command: (command: unknown) => {
          commands.push(command)

          return Promise.resolve({ ok: false, error: 'comm_error' })
        },
        onSnapshot: () => unsubscribe,
      },
      settings,
      getCropPreviewSrc: () => Promise.resolve(null),
      onFocusRequest: () => unsubscribe,
    },
  }
  const api = resolveSkybergaPreloadApi(window)

  assert.ok(api)
  const next = (name: string) =>
    out.splice(
      out.findIndex((call) => call.name === name),
      1,
    )[0]
  /** Loads once, so the adapter has heard main say what `first` says. */
  const loaded = async () => {
    const reading = api.settings.load().catch(() => null)

    next('load')?.settle(first)
    await reading
  }

  return {
    api,
    calls,
    commands,
    out,
    next,
    loaded,
    named: (name: string) => calls.filter((c) => c.name === name),
  }
}

test('the 1.2 snapshots are read as main sends them, each mode and each code of evidence', () => {
  for (const [name, snapshot] of Object.entries(v12.snapshots))
    assert.deepEqual(readSnapshot(snapshot), snapshot, name)
  for (const mode of ['background', 'act'] as const)
    for (const via of ACTION_VIAS)
      for (const observedSummary of OBSERVED_SUMMARIES) {
        const sure = observedSummary !== 'no_change' && observedSummary !== 'unconfirmed'
        const snapshot = { ...fixtures.idle, mode, via, observedSummary, verified: sure }

        assert.equal(
          readSnapshot(snapshot) !== null,
          allowsActionVia(mode, via),
          `${mode} ${via} ${observedSummary}`,
        )
      }
})

test('evidence the contract does not allow is not a snapshot, and is never half read', () => {
  const background = { ...fixtures.idle, mode: 'background' }
  const wrong: [string, object][] = [
    ['Background never uses the mouse of this Mac', { ...background, via: 'hid-events' }],
    ['Background never pastes', { ...background, via: 'paste-protected' }],
    ['a yes with nothing changed', { ...background, verified: true, observedSummary: 'no_change' }],
    [
      'a yes that is not confirmed',
      { ...background, verified: true, observedSummary: 'unconfirmed' },
    ],
    ['Show me does nothing to check', { ...fixtures.idle, mode: 'show', verified: true }],
    [
      'Show me saw nothing change',
      { ...fixtures.idle, mode: 'show', observedSummary: 'state_changed' },
    ],
    ['a result in words of its own', { ...background, observedSummary: 'O campo Senha mudou' }],
    ['a way in words of its own', { ...background, via: 'applescript' }],
    ['a yes that is not a boolean', { ...background, verified: 'true' }],
    ['a text read from the app', { ...background, verified: true, observedText: 'Saldo: R$ 10' }],
    ['a mode nobody knows', { ...fixtures.idle, mode: 'turbo' }],
  ]

  for (const [why, snapshot] of wrong) assert.equal(readSnapshot(snapshot), null, why)
})

test('a mode is asked of main by one of its three names, and nothing else leaves', async () => {
  const { api, commands } = side()
  const scope = { sessionId: 'session-demo', generation: 3 }

  for (const mode of SKYBERGA_MODES) await api.session.command({ ...scope, type: 'setMode', mode })
  assert.deepEqual(
    commands,
    SKYBERGA_MODES.map((mode) => ({ ...scope, type: 'setMode', mode })),
  )
  for (const mode of ['turbo', 'Background', '', null, ['act']])
    assert.deepEqual(await api.session.command({ ...scope, type: 'setMode', mode } as never), {
      ok: false,
      error: 'invalid_command',
    })
  assert.equal(commands.length, 3)
})

test('settings carry the OpenRouter key as a yes, a no or nothing, and never as anything else', () => {
  const base = settingsOf('cloud')
  const { openrouterKeySaved: _unsaid, ...silent } = base

  assert.deepEqual(readSettings(base), base)
  assert.deepEqual(readSettings({ ...base, openrouterKeySaved: false }), {
    ...base,
    openrouterKeySaved: false,
  })
  // A main that does not say: read as it is, with the field still absent, not made up.
  assert.deepEqual(readSettings(silent), silent)
  assert.equal(Object.hasOwn(readSettings(silent) ?? {}, 'openrouterKeySaved'), false)
  for (const value of ['yes', 1, null, SECRET, { saved: true }])
    assert.equal(readSettings({ ...base, openrouterKeySaved: value }), null, String(value))
  for (const extra of [{ openrouterKey: SECRET }, { openrouterKeyLast4: '3f2e' }, { keys: {} }])
    assert.equal(readSettings({ ...base, ...extra }), null, Object.keys(extra)[0])
})

test('a decision names one of three sources, and a model only if it is that source’s own', () => {
  const base = settingsOf('cloud')
  const read = (decision: object) => readSettings({ ...base, decision })?.decision ?? null

  for (const source of JEV_SOURCES) {
    const plain = { source, consent: true, availability: 'available' }

    assert.deepEqual(read(plain), plain, `${source}, model unsaid`)
    assert.deepEqual(read({ ...plain, model: JEV_MODELS[source] }), {
      ...plain,
      model: JEV_MODELS[source],
    })
    for (const other of JEV_SOURCES)
      if (JEV_MODELS[other] !== JEV_MODELS[source])
        assert.equal(
          read({ ...plain, model: JEV_MODELS[other] }),
          null,
          `${source} with ${other}’s`,
        )
    assert.equal(read({ ...plain, model: 'gpt-anything' }), null)
    assert.equal(read({ ...plain, fallback: 'cloud' }), null, 'there is no second source to name')
  }
  assert.equal(read({ source: 'other', consent: true, availability: 'available' }), null)
})

test('a test answer may name any of the known models, and nothing that is not one', () => {
  for (const model of new Set(Object.values(JEV_MODELS)))
    assert.deepEqual(readConnectionTest({ ok: true, latencyMs: 3.5, model }), {
      ok: true,
      latencyMs: 3.5,
      model,
    })
  for (const model of ['typesafe/jev-2', SECRET, '', 7])
    assert.deepEqual(readConnectionTest({ ok: true, latencyMs: 3.5, model }), {
      ok: false,
      reason: 'offline',
    })
})

test('each source is tested by its own name, and an answer from another’s model is no answer', async () => {
  for (const source of JEV_SOURCES) {
    const { api, next, loaded, named } = side(settingsOf(source))

    await loaded()
    const own = api.settings.testConnection(source)

    assert.deepEqual(named('testConnection').at(-1)?.args, [source])
    next('testConnection')?.settle({ ok: true, latencyMs: 12, model: JEV_MODELS[source] })
    assert.deepEqual(await own, { ok: true, latencyMs: 12, model: JEV_MODELS[source] })
    // Main does not have to name the model. If it does, it is this source's.
    const unnamed = api.settings.testConnection(source)

    next('testConnection')?.settle({ ok: true, latencyMs: 12 })
    assert.deepEqual(await unnamed, { ok: true, latencyMs: 12 })
    for (const other of JEV_SOURCES) {
      if (JEV_MODELS[other] === JEV_MODELS[source]) continue
      const switched = api.settings.testConnection(source)

      next('testConnection')?.settle({ ok: true, latencyMs: 12, model: JEV_MODELS[other] })
      assert.deepEqual(
        await switched,
        { ok: false, reason: 'offline' },
        `${source} answered by ${other}: a switch nobody asked for`,
      )
    }
  }
  const { api, loaded, named } = side()

  await loaded()
  for (const source of ['OpenRouter', 'anthropic', '', undefined, null])
    assert.deepEqual(await api.settings.testConnection(source as never), {
      ok: false,
      reason: 'offline',
    })
  assert.equal(named('testConnection').length, 0, 'a source nobody knows is never asked of main')
})

test('OpenRouter is not called without consent, and a taking back is never undone for a test that was out', async () => {
  const cold = side(settingsOf('openrouter', false))

  await cold.loaded()
  assert.deepEqual(await cold.api.settings.testConnection('openrouter'), {
    ok: false,
    reason: 'consent_required',
  })
  assert.equal(cold.named('testConnection').length, 0)
  // A test is out; consent is taken back and given again before it answers.
  const { api, next, loaded, named } = side()

  await loaded()
  const running = api.settings.testConnection('openrouter')
  const off = api.settings.update({ consent: false })

  next('update')?.settle(settingsOf('openrouter', false))
  await off
  const on = api.settings.update({ consent: true })

  next('update')?.settle(settingsOf('openrouter'))
  await on
  next('testConnection')?.settle({ ok: true, latencyMs: 12, model: JEV_MODELS.openrouter })
  assert.deepEqual(await running, { ok: false, reason: 'consent_required' })
  // Consent stands again, so a new test goes out and is believed.
  const fresh = api.settings.testConnection('openrouter')

  next('testConnection')?.settle({ ok: true, latencyMs: 9 })
  assert.deepEqual(await fresh, { ok: true, latencyMs: 9 })
  assert.equal(named('testConnection').length, 2)
})

test('the OpenRouter window is asked for by its one word, and what comes back is settings only', async () => {
  const { api, next, loaded, named } = side(settingsOf('openrouter'))
  const open = api.settings.openKeyPrompt as (...args: unknown[]) => Promise<unknown>

  await loaded()
  const saved = { ...settingsOf('openrouter'), openrouterKeySaved: true }
  const asking = open('openrouter')

  assert.deepEqual(named('openKeyPrompt').at(-1)?.args, ['openrouter'])
  next('openKeyPrompt')?.settle({ saved: true, settings: saved })
  assert.deepEqual(await asking, { saved: true, settings: saved })
  // The TypeSafe window: asked for with nothing, whether or not its name is given.
  for (const args of [[], ['byok']]) {
    const typesafe = open(...args)

    assert.deepEqual(named('openKeyPrompt').at(-1)?.args, [])
    next('openKeyPrompt')?.settle({ saved: false, settings: saved })
    await typesafe
  }
  const before = named('openKeyPrompt').length

  for (const args of [
    [SECRET],
    ['openrouter', SECRET],
    ['cloud'],
    [undefined],
    [{ source: 'openrouter' }],
  ]) {
    const refused = open(...args)

    // Main is asked before anything is awaited, if it is asked at all.
    assert.equal(named('openKeyPrompt').length, before, 'main was not asked')
    await assert.rejects(refused, TypeError)
  }
  // An answer carrying a key, or a piece of one, is refused whole.
  for (const leak of [{ key: SECRET }, { settings: { ...saved, openrouterKey: SECRET } }])
    assert.equal(readKeyPrompt({ saved: true, settings: saved, ...leak }), null)
  const leaking = open('openrouter')

  next('openKeyPrompt')?.settle({ saved: true, settings: { ...saved, openrouterKeyHint: 'sk-or' } })
  await assert.rejects(() => leaking)
  // And an answer that could not be read leaves no consent standing.
  assert.deepEqual(await api.settings.testConnection('openrouter'), {
    ok: false,
    reason: 'consent_required',
  })
})
