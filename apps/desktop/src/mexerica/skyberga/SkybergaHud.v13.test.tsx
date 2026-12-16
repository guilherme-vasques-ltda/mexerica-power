// The panel on the 1.3 sources: the short name of the chosen one at the foot, and the eight
// ways Gemini Decisions and OpenAI Decisions can fail, each said without moving elsewhere.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { SkybergaHudView } = await import('./SkybergaHud')
const { skybergaFixtures, v12Fixtures, v13Fixtures, FIXTURE_NOW } =
  await import('../../../../../packages/skyberga/src/fixtures.ts')
const { DECISION_ERRORS, JEV_SOURCES } =
  await import('../../../../../packages/skyberga/src/v1.3.ts')
const { SKY_PT_BR } = await import('./copy.ts')
const { ERROR_COPY } = await import('./hud-copy.ts')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof SkybergaHudView>[0]
type Snapshot = NonNullable<Props['snapshot']>
type V13 = keyof typeof v13Fixtures.snapshots

const v13 = v13Fixtures.snapshots as Record<V13, Snapshot>
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

async function mount(snapshot: Snapshot, strict = false) {
  const calls: unknown[][] = []
  const log =
    (name: string) =>
    (...args: unknown[]) =>
      calls.push([name, ...args])
  const props: Props = {
    snapshot,
    now: () => FIXTURE_NOW,
    autoCloseMs: 0,
    onStop: log('stop'),
    onClose: log('close'),
    onResume: log('resume'),
    onModeChange: log('mode'),
    onApproval: log('approval'),
    onSend: log('send'),
    onAction: log('action'),
    onAcknowledged: log('acknowledged'),
  }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const view = createElement(SkybergaHudView, props)

  mounted.push(root)
  await act(async () => {
    root.render(strict ? createElement(StrictMode, null, view) : view)
    await Promise.resolve()
  })
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const chip = () => container.querySelector('[data-failing]') as unknown as HTMLButtonElement
  const click = (element: HTMLElement | undefined) =>
    act(async () => {
      element?.click()
      await Promise.resolve()
    })

  return { container, all, chip, click, calls }
}

/** One source chosen and deciding, on the idle panel. */
const ready = (source: (typeof JEV_SOURCES)[number]): Snapshot => {
  if (source === 'gemini' || source === 'openai') return v13[source]
  if (source === 'openrouter') return v12Fixtures.snapshots.openrouter as Snapshot
  if (source === 'byok') return skybergaFixtures.byok_ready as Snapshot

  return skybergaFixtures.idle as Snapshot
}
const SHORT = {
  cloud: 'Mexerica Cloud',
  byok: 'TypeSafe',
  openrouter: 'OpenRouter',
  gemini: 'Gemini',
  openai: 'OpenAI',
} as const
const FULL = {
  cloud: 'Mexerica Cloud',
  byok: 'TypeSafe key',
  openrouter: 'OpenRouter',
  gemini: 'Gemini Decisions',
  openai: 'OpenAI Decisions',
} as const

test('the foot of the panel names the source in use, short, for each of the five', async () => {
  for (const source of JEV_SOURCES) {
    const { chip, all, click, calls } = await mount(ready(source))

    assert.equal(all('[data-failing]').length, 1, 'one source, never two')
    assert.equal(chip().textContent, SHORT[source], source)
    // The full name is what a screen reader hears and what the pointer shows.
    assert.equal(chip().getAttribute('aria-label'), `Jev source: ${FULL[source]}`)
    assert.equal(chip().getAttribute('title'), `Jev source: ${FULL[source]}`)
    assert.equal(chip().getAttribute('data-failing'), 'false')
    assert.match(chip().className, /text-secondary/)
    // No other source is named anywhere in the panel.
    for (const other of JEV_SOURCES)
      if (other !== source)
        assert.ok(!chip().parentElement?.textContent.includes(SHORT[other]), `${source}/${other}`)
    await click(chip())
    assert.deepEqual(calls, [['action', 'openSettings']])
  }
})

test('the short names fit a 320 pt panel: they cut with an ellipsis before they push', async () => {
  for (const source of JEV_SOURCES) {
    const { chip, all } = await mount(ready(source))
    const row = chip().parentElement

    assert.ok(SHORT[source].length <= 14, `${SHORT[source]} is short`)
    assert.match(chip().className, /\bmin-w-0\b/)
    assert.match(chip().querySelector('span')?.className ?? '', /\btruncate\b/)
    assert.match(row?.className ?? '', /\bmin-w-0\b/)
    // The icon, the microphone and send never shrink to make room.
    assert.match(chip().querySelector('svg')?.getAttribute('class') ?? '', /shrink-0/)
    // The three modes stay above, on a row of their own.
    assert.deepEqual(
      all('[role="radio"]').map((r) => r.getAttribute('data-mode')),
      ['show', 'background', 'act'],
    )
    assert.equal(row?.querySelector('[role="radio"]'), null)
  }
  // The same short names in Portuguese: they are names, and stay as they are.
  for (const name of ['TypeSafe', 'Gemini', 'OpenAI'] as const) assert.equal(SKY_PT_BR[name], name)
})

for (const name of Object.keys(v13) as V13[]) {
  test(`1.3 ${name}: renders with its source, its state and what main said`, async () => {
    const snapshot = v13[name]
    const { container, chip } = await mount(snapshot)
    const source = snapshot.decision.source as 'gemini' | 'openai'
    const failing = snapshot.decision.availability !== 'available'

    assert.equal(
      container.querySelector('[role="region"]')?.getAttribute('data-state'),
      snapshot.state,
    )
    assert.equal(chip().textContent, SHORT[source])
    assert.equal(chip().getAttribute('data-failing'), String(failing))
    assert.equal(
      chip().getAttribute('aria-label'),
      `Jev source: ${FULL[source]}${failing ? ', not responding' : ''}`,
    )
    if (failing) assert.match(chip().className, /text-status-danger/)
    assert.equal(container.querySelector('[role="alert"]') !== null, snapshot.state === 'error')
    assert.equal(container.querySelectorAll('[role="radio"]').length, 3)
  })
}

/** The eight codes 1.3 adds, each with its source and the way it failed. */
const NEW_ERRORS = (['gemini', 'openai'] as const).flatMap((source) =>
  (Object.keys(DECISION_ERRORS[source]) as (keyof typeof DECISION_ERRORS.gemini)[]).map(
    (reason) => [source, reason, DECISION_ERRORS[source][reason]] as const,
  ),
)
const WORDS = {
  missing_key: {
    title: { gemini: 'Gemini Decisions has no key', openai: 'OpenAI Decisions has no key' },
    line: /Add a key in Settings, or choose another source there\./,
    actions: ['Open Settings'],
    availability: 'missing_key',
  },
  invalid_key: {
    title: { gemini: 'Google refused the Gemini key', openai: 'OpenAI refused the key' },
    line: /Check the key in Settings\./,
    actions: ['Test the key', 'Open Settings'],
    availability: 'invalid_key',
  },
  unavailable: {
    title: {
      gemini: 'Gemini Decisions is not responding',
      openai: 'OpenAI Decisions is not responding',
    },
    line: /I did not switch to another source/,
    actions: ['Try again', 'Open Settings'],
    availability: 'offline',
  },
  failed: {
    title: {
      gemini: 'Gemini Decisions could not decide',
      openai: 'OpenAI Decisions could not decide',
    },
    line: /The answer did not come in a form I can trust, so I did not use it\./,
    actions: ['Try again', 'Open Settings'],
    availability: 'offline',
  },
} as const

test('each of the eight new errors says what failed, in its own words, and switches nowhere', async () => {
  assert.equal(NEW_ERRORS.length, 8)
  for (const [source, reason, error] of NEW_ERRORS) {
    const words = WORDS[reason]
    const base = v13[`${source}_missing`]
    const snapshot = {
      ...base,
      error,
      decision: { ...base.decision, availability: words.availability },
    } as Snapshot
    const { container, chip, all, click, calls } = await mount(snapshot)
    const alert = container.querySelector('[role="alert"]')
    const other =
      source === 'gemini'
        ? /OpenAI|TypeSafe|OpenRouter|Cloud/
        : /Gemini|Google|TypeSafe|OpenRouter|Cloud/

    assert.equal(
      container.querySelector('header [role="status"] p')?.textContent,
      words.title[source],
      error,
    )
    assert.match(alert?.textContent ?? '', words.line, error)
    // Said every time: no other source stepped in, and Skyberga goes on without Jev.
    assert.match(
      alert?.textContent ?? '',
      /I did not switch to another source: that choice is yours alone\./,
      error,
    )
    assert.match(alert?.textContent ?? '', /I carry on without Jev and stop when in doubt\./)
    assert.doesNotMatch(alert?.textContent ?? '', other, `${error} names no other source`)
    assert.deepEqual(
      [...(alert?.querySelectorAll('button') ?? [])].map((b) => b.textContent),
      words.actions,
      error,
    )
    assert.equal(
      all('[role="alert"] button').some((b) => /switch|use .* instead/i.test(b.textContent)),
      false,
    )
    assert.equal(container.querySelector('section')?.getAttribute('data-tone'), 'danger')
    // The chip keeps the name the person chose, marked as failing.
    assert.equal(chip().textContent, SHORT[source])
    assert.equal(chip().getAttribute('data-failing'), 'true')
    // Every button only reports the click. None of them changes the source.
    for (const b of all('[role="alert"] button')) await click(b as unknown as HTMLElement)
    assert.ok(calls.every(([name]) => name === 'action'))
    assert.ok(!/cloud|byok|openrouter/.test(JSON.stringify(calls)))
  }
})

test('the eight errors have their own words in Portuguese too', () => {
  const titles = {
    gemini_missing_key: 'O Gemini Decisions está sem chave',
    gemini_invalid_key: 'O Google recusou a chave Gemini',
    gemini_unavailable: 'O Gemini Decisions não está respondendo',
    gemini_failed: 'O Gemini Decisions não conseguiu decidir',
    openai_missing_key: 'O OpenAI Decisions está sem chave',
    openai_invalid_key: 'A OpenAI recusou a chave',
    openai_unavailable: 'O OpenAI Decisions não está respondendo',
    openai_failed: 'O OpenAI Decisions não conseguiu decidir',
  } as const

  for (const [, , error] of NEW_ERRORS) {
    const copy = ERROR_COPY[error]

    assert.equal(SKY_PT_BR[copy.title], titles[error])
    assert.ok(
      copy.lines.some(
        (line) => SKY_PT_BR[line] === 'Não troquei para outra origem: essa escolha é só sua.',
      ),
      error,
    )
    // Every line has Portuguese of its own, not the English text passed through.
    for (const line of copy.lines) assert.notEqual(SKY_PT_BR[line], line, `${error}: ${line}`)
  }
})

test('with consent off the chip says only this Mac, whatever source was chosen', async () => {
  for (const source of ['gemini', 'openai'] as const) {
    const snapshot = {
      ...v13[source],
      decision: { ...v13[source].decision, consent: false },
    } as Snapshot
    const { chip } = await mount(snapshot)

    assert.equal(chip().textContent, 'Only on this Mac')
    assert.equal(
      chip().getAttribute('aria-label'),
      `Jev source: ${FULL[source]}, off. Only on this Mac.`,
    )
    assert.equal(chip().getAttribute('data-failing'), 'false')
  }
})

test('under StrictMode the panel shows one chip and one notice for a 1.3 source', async () => {
  for (const name of ['gemini', 'openai_offline'] as const) {
    const { all, chip } = await mount(v13[name], true)

    assert.equal(all('[data-failing]').length, 1)
    assert.equal(all('[role="alert"]').length, name === 'gemini' ? 0 : 1)
    assert.equal(chip().textContent, name === 'gemini' ? 'Gemini' : 'OpenAI')
  }
})

// Regression (E.3.1 review, B6): the chip read only `availability`.
test('the chip turns red on the source’s own error, even while main still calls it available', async () => {
  const cases = [
    ['cloud', 'cloud_unavailable', skybergaFixtures.cloud_unavailable],
    ['cloud', 'budget_exhausted', skybergaFixtures.budget_exhausted],
    ['byok', 'byok_unavailable', skybergaFixtures.byok_unavailable],
    ...NEW_ERRORS.map(
      ([source, , error]) => [source, error, { ...v13[`${source}_missing`], error }] as const,
    ),
  ] as const

  assert.equal(cases.length, 11)
  for (const [source, error, base] of cases) {
    // The error is on the session, and the decision still says the source is available.
    const snapshot = {
      ...base,
      decision: { ...(base as Snapshot).decision, availability: 'available' },
    } as Snapshot
    const { chip, all } = await mount(snapshot)

    assert.equal(all('[data-failing]').length, 1)
    assert.equal(chip().getAttribute('data-failing'), 'true', `${source} ${error}`)
    assert.match(chip().className, /text-status-danger/)
    assert.doesNotMatch(chip().className, /text-secondary/)
    assert.equal(chip().textContent, SHORT[source], 'it keeps the name the person chose')
    assert.equal(chip().getAttribute('aria-label'), `Jev source: ${FULL[source]}, not responding`)
  }
  // An error that is not the source's own leaves the chip as it was.
  for (const name of ['comm_error', 'error_409', 'error_403', 'forbidden_surface'] as const) {
    const { chip } = await mount(skybergaFixtures[name] as Snapshot)

    assert.equal(chip().getAttribute('data-failing'), 'false', name)
    assert.match(chip().className, /text-secondary/)
  }
})
