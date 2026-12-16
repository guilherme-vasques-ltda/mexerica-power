// The adapter over contract 1.3: Gemini Decisions and OpenAI Decisions as sources, what main
// found about the keys Mexerica already holds, and the request to use one. The guarantees of
// 1.1 and 1.2 are tested next door.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { createV13Fixtures, FIXTURE_NOW } from '../../../../../packages/skyberga/src/fixtures.ts'
import { JEV_MODELS, JEV_SOURCES } from '../../../../../packages/skyberga/src/v1.3.ts'

import { DEFAULT_SETTINGS } from './memory-settings.ts'
import { readSnapshot, resolveSkybergaPreloadApi } from './preload-adapter.ts'
import { readConnectionTest, readKeyPrompt, readSettings } from './settings-shape.ts'

import type { JevSource, SkybergaSettingsState } from './bridge.ts'

const v13 = createV13Fixtures(FIXTURE_NOW)
const SECRET = 'AIzaSy-9f8e7d6c5b4a3f2e'
const DIRECT = ['gemini', 'openai'] as const
const OTHER = { gemini: 'openai', openai: 'gemini' } as const
const settingsOf = (
  source: JevSource,
  more: Partial<SkybergaSettingsState> = {},
  consent = true,
): SkybergaSettingsState => ({
  ...DEFAULT_SETTINGS,
  enabled: true,
  ...more,
  decision: {
    source,
    consent,
    availability: 'available',
    ...(source === 'cloud' || source === 'byok' ? {} : { model: JEV_MODELS[source] }),
  } as SkybergaSettingsState['decision'],
})

type Call = { name: string; args: unknown[] }

const unsubscribe = () => null

/** What a preload would put on `window`. Each settings call waits for the test to answer it. */
function side(first: unknown) {
  const calls: Call[] = []
  const out: { name: string; settle: (value: unknown) => void }[] = []
  const slow =
    (name: string) =>
    (...args: unknown[]) => {
      calls.push({ name, args })

      return new Promise((resolve) => out.push({ name, settle: resolve }))
    }
  const window = {
    mexericaSkyberga: {
      session: {
        getSnapshot: () => Promise.resolve(null),
        command: () => Promise.resolve({ ok: false, error: 'comm_error' }),
        onSnapshot: () => unsubscribe,
      },
      settings: {
        load: slow('load'),
        update: slow('update'),
        pickApp: () => Promise.resolve(null),
        openKeyPrompt: slow('openKeyPrompt'),
        testConnection: slow('testConnection'),
      },
      getCropPreviewSrc: () => Promise.resolve(null),
      onFocusRequest: () => unsubscribe,
    },
  }
  const api = resolveSkybergaPreloadApi(window)

  assert.ok(api)
  const named = (name: string) => calls.filter((call) => call.name === name)
  /** Answers the oldest call of that name still out. Fails if there is none. */
  const answer = (name: string, value: unknown) => {
    const at = out.findIndex((call) => call.name === name)

    assert.notEqual(at, -1, `no ${name} is out`)
    out.splice(at, 1)[0]?.settle(value)
  }
  const loaded = async () => {
    const reading = api.settings.load().catch(() => null)

    answer('load', first)
    await reading
  }

  return { api, named, answer, loaded }
}

test('the 1.3 snapshots are read as main sends them, and an error only with its own source', () => {
  for (const [name, snapshot] of Object.entries(v13.snapshots))
    assert.deepEqual(readSnapshot(snapshot), snapshot, name)
  const { gemini_missing, openai_offline, gemini } = v13.snapshots

  // An error of one provider under the other, or under a source that is neither, is no snapshot.
  assert.equal(readSnapshot({ ...gemini_missing, error: 'openai_missing_key' }), null)
  assert.equal(readSnapshot({ ...openai_offline, error: 'gemini_unavailable' }), null)
  assert.equal(readSnapshot({ ...gemini_missing, error: 'gemini_quota' }), null)
  // The model is the one of the source, and the chip's source is the decision's.
  assert.equal(
    readSnapshot({ ...gemini, decision: { ...gemini.decision, model: 'gpt-6-luna' } }),
    null,
  )
  assert.equal(readSnapshot({ ...gemini, jevSource: 'openai' }), null)
  assert.equal(readSnapshot({ ...gemini, apiKey: SECRET }), null)
})

test('settings carry what main found about the keys as yes or no, and nothing else', () => {
  const base = settingsOf('cloud')
  const fields = [
    'geminiKeySaved',
    'openaiKeySaved',
    'geminiMexericaKeyAvailable',
    'openaiMexericaKeyAvailable',
    'geminiOAuthOnly',
    'openaiOAuthOnly',
    'geminiReuseMexericaKey',
    'openaiReuseMexericaKey',
  ] as const

  // A main that says none of it: read as it is, with nothing made up.
  assert.deepEqual(readSettings(base), base)
  for (const field of fields) {
    const selected = field.startsWith('gemini') ? 'gemini' : 'openai'
    const state = settingsOf(selected)

    for (const said of [true, false])
      assert.deepEqual(
        readSettings({ ...state, [field]: said }),
        { ...state, [field]: said },
        field,
      )
    if (field.endsWith('ReuseMexericaKey')) {
      assert.equal(readSettings({ ...base, [field]: true }), null)
      assert.equal(readSettings(settingsOf(selected, { [field]: true }, false)), null)
      assert.equal(readSettings(settingsOf(OTHER[selected], { [field]: true })), null)
    }
    for (const said of ['yes', 1, null, SECRET, { saved: true }])
      assert.equal(readSettings({ ...base, [field]: said }), null, `${field}: ${String(said)}`)
  }
  for (const key of Object.values(v13.keys))
    assert.deepEqual(readSettings({ ...base, ...key }), { ...base, ...key })
  // The contract's own rule: a provider is never both "has a key here" and "sign-in only".
  for (const source of DIRECT)
    assert.equal(
      readSettings({
        ...base,
        [`${source}MexericaKeyAvailable`]: true,
        [`${source}OAuthOnly`]: true,
      }),
      null,
      source,
    )
  // Nothing that could carry a key, a piece of one, or where it came from.
  for (const extra of [
    { geminiKey: SECRET },
    { openaiKeyLast4: '3f2e' },
    { geminiKeyOrigin: 'antigravity' },
    { reuseMexericaKey: true },
    { mexericaKeys: { gemini: SECRET } },
  ])
    assert.equal(readSettings({ ...base, ...extra }), null, Object.keys(extra)[0])
})

/** The decision of some settings, as the page would read it from main. */
const read = (decision: object) => readSettings({ ...settingsOf('cloud'), decision })?.decision

test('a decision names one of five sources, and a model only if it is that source’s own', () => {
  for (const source of JEV_SOURCES) {
    const plain = { source, consent: true, availability: 'available' }

    assert.deepEqual(read(plain), plain, `${source}, model unsaid`)
    assert.deepEqual(read({ ...plain, model: JEV_MODELS[source] }), {
      ...plain,
      model: JEV_MODELS[source],
    })
    for (const other of JEV_SOURCES)
      if (JEV_MODELS[other] !== JEV_MODELS[source])
        assert.equal(read({ ...plain, model: JEV_MODELS[other] }), undefined, `${source}/${other}`)
  }
  // The direct sources have no monthly limit of Mexerica's to run out of.
  for (const source of DIRECT)
    assert.equal(read({ source, consent: true, availability: 'budget_exhausted' }), undefined)
})

test('the key windows of Gemini and OpenAI are asked for by their one word', async () => {
  const { api, named, answer, loaded } = side(settingsOf('gemini'))
  const open = api.settings.openKeyPrompt as (...args: unknown[]) => Promise<unknown>

  await loaded()
  for (const source of DIRECT) {
    const saved = settingsOf(source, { [`${source}KeySaved`]: true })
    const asking = open(source)

    assert.deepEqual(named('openKeyPrompt').at(-1)?.args, [source])
    answer('openKeyPrompt', { saved: true, settings: saved })
    assert.deepEqual(await asking, { saved: true, settings: saved })
  }
  const before = named('openKeyPrompt').length

  for (const args of [
    [SECRET],
    ['gemini', SECRET],
    ['openai', 'gemini'],
    ['google'],
    ['mexerica'],
    [{ source: 'gemini', reuseMexericaKey: true }],
  ]) {
    const refused = open(...args)

    assert.equal(named('openKeyPrompt').length, before, 'main was not asked')
    await assert.rejects(refused, TypeError)
  }
  // An answer carrying a key is refused whole, and leaves no consent standing.
  const leaked = { ...settingsOf('gemini', { geminiKeySaved: true }), geminiKey: SECRET }

  assert.equal(readKeyPrompt({ saved: true, settings: leaked }), null)
  const leaking = open('gemini')

  answer('openKeyPrompt', { saved: true, settings: leaked })
  await assert.rejects(() => leaking)
  assert.deepEqual(await api.settings.testConnection('gemini'), {
    ok: false,
    reason: 'consent_required',
  })
})

test('Gemini and OpenAI are tested by name, with consent, and an answer from another model is none', async () => {
  for (const source of DIRECT) {
    const { api, named, answer, loaded } = side(settingsOf(source, { [`${source}KeySaved`]: true }))

    await loaded()
    const own = api.settings.testConnection(source)

    assert.deepEqual(named('testConnection').at(-1)?.args, [source])
    answer('testConnection', { ok: true, latencyMs: 180.4, model: JEV_MODELS[source] })
    assert.deepEqual(await own, { ok: true, latencyMs: 180.4, model: JEV_MODELS[source] })
    for (const other of JEV_SOURCES) {
      if (other === source) continue
      const switched = api.settings.testConnection(source)

      answer('testConnection', { ok: true, latencyMs: 9, model: JEV_MODELS[other] })
      assert.deepEqual(
        await switched,
        { ok: false, reason: 'offline' },
        `${source} answered by ${other}: a switch nobody asked for`,
      )
    }
    // Without consent nothing leaves, whatever keys there are.
    const cold = side(settingsOf(source, { [`${source}KeySaved`]: true }, false))

    await cold.loaded()
    assert.deepEqual(await cold.api.settings.testConnection(source), {
      ok: false,
      reason: 'consent_required',
    })
    assert.equal(cold.named('testConnection').length, 0)
  }
  for (const model of Object.values(JEV_MODELS))
    assert.equal(readConnectionTest({ ok: true, latencyMs: 1, model }).ok, true, model)
  assert.equal(readConnectionTest({ ok: true, latencyMs: 1, model: 'gemini-pro' }).ok, false)
})

test('a test out when consent was taken back is not a test, for the new sources too', async () => {
  const { api, answer, loaded } = side(settingsOf('gemini', { geminiKeySaved: true }))

  await loaded()
  const running = api.settings.testConnection('gemini')
  const off = api.settings.update({ consent: false })

  answer('update', settingsOf('gemini', { geminiKeySaved: true }, false))
  await off
  const on = api.settings.update({ consent: true })

  answer('update', settingsOf('gemini', { geminiKeySaved: true }))
  await on
  answer('testConnection', { ok: true, latencyMs: 12, model: JEV_MODELS.gemini })
  assert.deepEqual(await running, { ok: false, reason: 'consent_required' })
})

test('the key Mexerica holds is asked for only under consent main confirmed', async () => {
  for (const source of DIRECT) {
    const field = `${source}ReuseMexericaKey`
    const found = { [`${source}MexericaKeyAvailable`]: true }
    // Consent not given: the request never leaves this page.
    const cold = side(settingsOf(source, found, false))

    await cold.loaded()
    await assert.rejects(() => cold.api.settings.update({ [field]: true }), TypeError)
    // Nor before main has said anything at all, nor together with taking consent back, nor
    // together with giving it: consent is main's to confirm first.
    const unknown = side(settingsOf(source, found))

    await assert.rejects(() => unknown.api.settings.update({ [field]: true }), TypeError)
    const warm = side(settingsOf(source, found))

    await warm.loaded()
    await assert.rejects(
      () => warm.api.settings.update({ [field]: true, consent: false }),
      TypeError,
    )
    await assert.rejects(
      () => cold.api.settings.update({ [field]: true, consent: true }),
      TypeError,
    )
    assert.equal(cold.named('update').length + unknown.named('update').length, 0)
    assert.equal(warm.named('update').length, 0)
    // Taking consent back in that refused request still counts: nothing is called after it.
    assert.deepEqual(await warm.api.settings.testConnection(source), {
      ok: false,
      reason: 'consent_required',
    })
    // With consent standing it is one request, with that one field, and main's answer is shown.
    const ready = side(settingsOf(source, found))

    await ready.loaded()
    const asked = settingsOf(source, { ...found, [field]: true })
    const asking = ready.api.settings.update({ [field]: true })

    assert.deepEqual(ready.named('update').at(-1)?.args, [{ [field]: true }])
    ready.answer('update', asked)
    assert.deepEqual(await asking, asked)
    // Stopping needs no consent, and neither does asking about the other provider say anything.
    const stopping = cold.api.settings.update({ [field]: false })

    assert.deepEqual(cold.named('update').at(-1)?.args, [{ [field]: false }])
    cold.answer('update', settingsOf(source, found, false))
    await stopping
    assert.equal(OTHER[source] in asked, false)
  }
})

test('only Gemini can report a Gemini key refusal to Settings', async () => {
  const refusal = { ok: false, reason: 'gemini_invalid_key', status: 400 }

  for (const source of DIRECT) {
    const { api, answer, loaded } = side(settingsOf(source))

    await loaded()
    const result = api.settings.testConnection(source)

    answer('testConnection', refusal)
    assert.deepEqual(await result, source === 'gemini' ? refusal : { ok: false, reason: 'offline' })
  }
})
