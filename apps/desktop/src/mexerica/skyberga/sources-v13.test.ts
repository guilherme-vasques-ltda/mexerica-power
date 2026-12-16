// Contract 1.3 on this side: Gemini Decisions and OpenAI Decisions as sources, the key
// Mexerica may already hold, and their errors. No component here: what they are drawn from.
import assert from 'node:assert/strict'
import { test } from 'node:test'

import { skybergaFixtures, v13Fixtures } from '../../../../../packages/skyberga/src/fixtures.ts'
import {
  DECISION_ERRORS,
  isErrorCode,
  JEV_SOURCES,
} from '../../../../../packages/skyberga/src/v1.3.ts'

import { SKY_PT_BR } from './copy.ts'
import { sayIn } from './describe.ts'
import { ERROR_COPY } from './hud-copy.ts'
import { hudView } from './hud-view.ts'
import {
  jevOf,
  keyStatusOf,
  keyView,
  SOURCE_COPY,
  sourceFailed,
  sourceKeyMissing,
  sourceStatus,
} from './jev-view.ts'
import { DEFAULT_SETTINGS } from './memory-settings.ts'

import type { JevSource, SessionSnapshot, SkybergaSettingsState } from './bridge.ts'

const en = sayIn('en')
const pt = sayIn('pt-BR')
const snapshots = v13Fixtures.snapshots as Record<
  keyof typeof v13Fixtures.snapshots,
  SessionSnapshot
>
const DIRECT = ['gemini', 'openai'] as const
const OTHER = { gemini: 'openai', openai: 'gemini' } as const
const NAME = { gemini: 'Gemini', openai: 'OpenAI' } as const
const chosen = (
  source: JevSource,
  more: Partial<SkybergaSettingsState> = {},
  consent = true,
): SkybergaSettingsState => ({
  ...DEFAULT_SETTINGS,
  enabled: true,
  ...more,
  decision: { source, consent, availability: 'available' } as SkybergaSettingsState['decision'],
})

test('the five sources have a name, a short name for the panel, and say who receives', () => {
  assert.deepEqual(Object.keys(SOURCE_COPY), [...JEV_SOURCES])
  assert.deepEqual(
    JEV_SOURCES.map((source) => pt(SOURCE_COPY[source].short)),
    ['Mexerica Cloud', 'TypeSafe', 'OpenRouter', 'Gemini', 'OpenAI'],
  )
  assert.deepEqual(
    JEV_SOURCES.map((source) => en(SOURCE_COPY[source].name)),
    ['Mexerica Cloud', 'TypeSafe key', 'OpenRouter', 'Gemini Decisions', 'OpenAI Decisions'],
  )
  assert.deepEqual(
    JEV_SOURCES.map((source) => pt(SOURCE_COPY[source].receiver)),
    ['o Mexerica Cloud', 'a TypeSafe', 'o OpenRouter', 'o Google', 'a OpenAI'],
  )
  // Short enough for the foot of a 320 pt panel, beside the microphone and the send button.
  for (const source of JEV_SOURCES)
    for (const say of [en, pt]) assert.ok(say(SOURCE_COPY[source].short).length <= 14, source)
  assert.equal(new Set(JEV_SOURCES.map((source) => SOURCE_COPY[source].icon)).size, 5)
})

test('the chip names Gemini and OpenAI by their short name, and in full for a screen reader', () => {
  for (const source of DIRECT) {
    assert.deepEqual(jevOf(snapshots[source], pt), {
      icon: SOURCE_COPY[source].icon,
      label: NAME[source],
      name: `Origem do Jev: ${NAME[source]} Decisions`,
      failing: false,
    })
    for (const failed of ['missing', 'offline'] as const) {
      const chip = jevOf(snapshots[`${source}_${failed}`], en)

      // A failing source keeps its own name: the chip never shows another in its place.
      assert.equal(chip.label, NAME[source])
      assert.equal(chip.failing, true)
      assert.equal(chip.name, `Jev source: ${NAME[source]} Decisions, not responding`)
    }
    const off = {
      ...snapshots[source],
      decision: { ...snapshots[source].decision, consent: false },
    }

    assert.equal(jevOf(off as SessionSnapshot, pt).label, 'Só neste Mac')
  }
})

test('each of the eight new errors has its own words, in both languages, and moves to no source', () => {
  const codes = DIRECT.flatMap((source) => Object.values(DECISION_ERRORS[source]))

  assert.equal(codes.length, 8)
  assert.equal(new Set(codes.map((code) => ERROR_COPY[code].title)).size, 8, 'no two share a title')
  for (const source of DIRECT)
    for (const code of Object.values(DECISION_ERRORS[source])) {
      const copy = ERROR_COPY[code]
      const said = [copy.title, ...copy.lines]

      assert.ok(isErrorCode(code))
      for (const key of said) assert.ok(SKY_PT_BR[key].length > 0, `${code}: ${key}`)
      assert.match(en(copy.title), new RegExp(source === 'gemini' ? 'Gemini|Google' : 'OpenAI'))
      assert.doesNotMatch(said.map(en).join(' '), new RegExp(NAME[OTHER[source]]), code)
      assert.ok(
        copy.lines.includes('I did not switch to another source: that choice is yours alone.'),
        code,
      )
      assert.ok(copy.actions.includes('openSettings'), `${code}: the way out is in Settings`)
      assert.ok(!copy.actions.includes('resume'))
    }
  assert.equal(SKY_PT_BR['Gemini Decisions has no key'], 'O Gemini Decisions está sem chave')
  assert.equal(SKY_PT_BR['OpenAI refused the key'], 'A OpenAI recusou a chave')
  assert.equal(
    SKY_PT_BR['I did not switch to another source: that choice is yours alone.'],
    'Não troquei para outra origem: essa escolha é só sua.',
  )
})

test('the panel of each 1.3 fixture: the error is said by name, and the chip stays the chosen one', () => {
  const titles = {
    gemini_missing: 'O Gemini Decisions está sem chave',
    openai_missing: 'O OpenAI Decisions está sem chave',
    gemini_offline: 'O Gemini Decisions não está respondendo',
    openai_offline: 'O OpenAI Decisions não está respondendo',
  } as const

  for (const [name, title] of Object.entries(titles) as [keyof typeof titles, string][]) {
    const view = hudView(snapshots[name], { language: 'pt-BR' })
    const source = name.startsWith('gemini') ? 'gemini' : 'openai'

    assert.equal(view.title, title)
    assert.equal(view.notice?.kind, 'error')
    assert.ok(view.notice?.lines.includes('Não troquei para outra origem: essa escolha é só sua.'))
    assert.deepEqual(
      { label: view.jev?.label, failing: view.jev?.failing },
      {
        label: NAME[source],
        failing: true,
      },
    )
    assert.doesNotMatch(JSON.stringify(view), new RegExp(`${NAME[OTHER[source]]}|Mexerica Cloud`))
  }
  for (const name of ['gemini', 'openai', 'gemini_crop', 'openai_crop'] as const) {
    const view = hudView(snapshots[name], { language: 'pt-BR' })

    assert.equal(view.notice, null, name)
    assert.equal(view.jev?.failing, false)
  }
})

test('where a key stands: own, offered, asked for, gone, or a sign-in with no API', () => {
  for (const source of DIRECT) {
    const saved = `${source}KeySaved` as const
    const found = `${source}MexericaKeyAvailable` as const
    const oauth = `${source}OAuthOnly` as const
    const asked = `${source}ReuseMexericaKey` as const
    const view = (more: Partial<SkybergaSettingsState>, consent = true) =>
      keyView(chosen(source, more, consent))

    assert.deepEqual(view({}), { kind: 'none', offer: null })
    assert.deepEqual(view({ [saved]: true }), { kind: 'own' })
    // Found is not asked for: it is offered, and until then there is no key.
    assert.deepEqual(view({ [found]: true }), { kind: 'none', offer: 'reuse' })
    assert.equal(sourceKeyMissing(chosen(source, { [found]: true })), true)
    assert.deepEqual(view({ [oauth]: true }), { kind: 'none', offer: 'oauth_only' })
    // With a key of Skyberga's own, the one in Mexerica is not offered on top of it.
    assert.deepEqual(view({ [saved]: true, [found]: true }), { kind: 'own' })
    // Asked for, and there: used with consent, and only then.
    assert.deepEqual(view({ [found]: true, [asked]: true }), { kind: 'reusing', ready: true })
    assert.deepEqual(view({ [found]: true, [asked]: true }, false), {
      kind: 'reusing',
      ready: false,
    })
    assert.equal(sourceKeyMissing(chosen(source, { [found]: true, [asked]: true })), false)
    // Asked for, and no longer there: no other key is tried, not even Skyberga's own.
    assert.deepEqual(view({ [asked]: true }), { kind: 'reuse_gone' })
    assert.deepEqual(view({ [asked]: true, [saved]: true }), { kind: 'reuse_gone' })
    assert.deepEqual(view({ [asked]: true, [oauth]: true }), { kind: 'reuse_gone' })
    assert.equal(sourceKeyMissing(chosen(source, { [asked]: true, [saved]: true })), true)
    // What was found, saved or asked for one provider says nothing about the other.
    const other = OTHER[source]
    const theirs = {
      [`${other}KeySaved`]: true,
      [`${other}MexericaKeyAvailable`]: true,
      [`${other}ReuseMexericaKey`]: true,
      keySaved: true,
      openrouterKeySaved: true,
    }

    assert.deepEqual(view(theirs), { kind: 'none', offer: null })
    assert.equal(sourceKeyMissing(chosen(source, theirs)), true)
  }
  // The older sources: a key of their own or none, and nothing to reuse.
  const everything = {
    geminiMexericaKeyAvailable: true,
    openaiMexericaKeyAvailable: true,
    geminiReuseMexericaKey: true,
    openaiReuseMexericaKey: true,
    geminiKeySaved: true,
    openaiKeySaved: true,
  }

  for (const source of ['byok', 'openrouter'] as const)
    assert.deepEqual(keyView(chosen(source, everything)), { kind: 'none', offer: null })
  assert.equal(sourceKeyMissing(chosen('cloud', everything)), false)
  assert.deepEqual(keyStatusOf(chosen('cloud')), { keySaved: false }, 'nothing unsaid is made up')
})

test('only the chosen source is ever in use, and only when it has all it needs', () => {
  const ready: Record<JevSource, Partial<SkybergaSettingsState>> = {
    cloud: {},
    byok: { keySaved: true },
    openrouter: { openrouterKeySaved: true },
    gemini: { geminiMexericaKeyAvailable: true, geminiReuseMexericaKey: true },
    openai: { openaiKeySaved: true },
  }
  // Every other source ready too: it changes nothing about which one is in use.
  const all = Object.assign({}, ...Object.values(ready)) as Partial<SkybergaSettingsState>

  for (const source of JEV_SOURCES) {
    const name = en(SOURCE_COPY[source].name)

    for (const more of [ready[source], all]) {
      const on = sourceStatus(chosen(source, more), en)

      assert.equal(on.inUse, source)
      assert.equal(on.title, `In use now: ${name}`)
      assert.equal(on.line, null)
      // No consent: nothing is in use, whatever is chosen and whatever keys exist.
      const quiet = sourceStatus(chosen(source, more, false), en)

      assert.equal(quiet.inUse, null)
      assert.equal(quiet.title, 'In use now: only this Mac')
      assert.match(quiet.line ?? '', new RegExp(`You chose ${name} for when you do\\.`))
    }
    if (source === 'cloud') continue
    // The chosen source has no key, and every other one does: none of them steps in.
    const others = Object.assign(
      {},
      ...JEV_SOURCES.filter((each) => each !== source).map((each) => ready[each]),
    ) as Partial<SkybergaSettingsState>
    const out = sourceStatus(chosen(source, others), en)

    assert.equal(out.inUse, null, source)
    assert.equal(out.title, 'In use now: only this Mac')
    assert.equal(out.line, `You chose ${name}, but no key is saved. No other source steps in.`)
    for (const each of JEV_SOURCES)
      if (each !== source) assert.doesNotMatch(out.line, new RegExp(en(SOURCE_COPY[each].name)))
  }
  const gone = sourceStatus(
    chosen('gemini', { geminiReuseMexericaKey: true, geminiKeySaved: true }),
    pt,
  )

  assert.equal(gone.inUse, null)
  assert.equal(gone.tone, 'warning')
  assert.equal(
    gone.line,
    'Você escolheu Gemini Decisions, mas a chave salva no Mexerica não está mais lá. Nenhuma outra origem entra no lugar.',
  )
  for (const availability of ['missing_key', 'invalid_key', 'offline'] as const) {
    const settings = chosen('openai', { openaiKeySaved: true })
    const failing = { ...settings, decision: { ...settings.decision, availability } }

    assert.equal(sourceStatus(failing as SkybergaSettingsState, en).inUse, null, availability)
  }
})

test('the fixtures of the older contracts still read the same', () => {
  assert.equal(jevOf(skybergaFixtures.idle as SessionSnapshot, pt).label, 'Mexerica Cloud')
  assert.equal(jevOf(skybergaFixtures.byok_ready as SessionSnapshot, pt).label, 'TypeSafe')
  assert.equal(
    jevOf(skybergaFixtures.byok_ready as SessionSnapshot, pt).name,
    'Origem do Jev: Chave TypeSafe',
  )
})

/** Every error the contract ties to one source, with that source. */
const TIED: [JevSource, string][] = [
  ['cloud', 'cloud_unavailable'],
  ['cloud', 'budget_exhausted'],
  ['byok', 'byok_unavailable'],
  ...DIRECT.flatMap((source) =>
    Object.values(DECISION_ERRORS[source]).map((error): [JevSource, string] => [source, error]),
  ),
]
/** The idle panel of a source that main still calls available, with that error on it. */
const failed = (source: JevSource, error: string | null, state = 'error') =>
  ({
    ...skybergaFixtures.idle,
    state,
    error,
    jevSource: source,
    decision: { source, consent: true, availability: 'available' },
  }) as unknown as SessionSnapshot

// Regression (E.3.1 review, B6): the chip only read `availability`, so a source whose error
// arrived before main marked it unavailable still looked fine.
test('the chip fails by the source’s own error too, even while main still calls it available', () => {
  assert.equal(TIED.length, 11)
  for (const [source, error] of TIED) {
    const chip = jevOf(failed(source, error), en)

    assert.equal(chip.failing, true, `${source} ${error}`)
    assert.equal(chip.label, en(SOURCE_COPY[source].short), 'it keeps the name the person chose')
    assert.equal(chip.name, `Jev source: ${en(SOURCE_COPY[source].name)}, not responding`)
    assert.equal(sourceFailed(failed(source, error)), true)
    // The same through the whole view of the panel.
    assert.equal(hudView(failed(source, error), { language: 'en' }).jev?.failing, true)
    assert.match(jevOf(failed(source, error), pt).name, /, sem resposta$/)
  }
})

test('an error any source could carry says nothing about the source', () => {
  const tied = new Set(TIED.map(([, error]) => error))
  const general = (Object.keys(ERROR_COPY) as string[]).filter((error) => !tied.has(error))

  assert.ok(general.includes('comm_error') && general.includes('busy_human'))
  assert.equal(general.length + tied.size, Object.keys(ERROR_COPY).length)
  for (const source of JEV_SOURCES) {
    for (const error of general.filter((each) => isErrorCode(each))) {
      assert.equal(jevOf(failed(source, error), en).failing, false, `${source} ${error}`)
      assert.equal(sourceFailed(failed(source, error)), false)
    }
    // No error at all, in a session going on: not failing.
    assert.equal(jevOf(failed(source, null, 'idle'), en).failing, false, source)
  }
})

test('main’s word on the source still counts by itself, and consent off is not a failure', () => {
  for (const source of JEV_SOURCES) {
    const out = { ...failed(source, null, 'idle') }
    const offline = { ...out, decision: { ...out.decision, availability: 'offline' } }

    assert.equal(jevOf(offline as SessionSnapshot, en).failing, true, source)
    // With consent off nothing was asked of the source: the chip says only this Mac.
    const [, error] = TIED.find(([of]) => of === source) ?? [source, null]
    const quiet = failed(source, error)
    const off = { ...quiet, decision: { ...quiet.decision, consent: false } } as SessionSnapshot

    assert.equal(jevOf(off, en).failing, false, source)
    assert.equal(jevOf(off, en).label, 'Only on this Mac')
  }
})
