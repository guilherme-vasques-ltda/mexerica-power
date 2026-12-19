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

const { SkybergaSettingsApp } = await import('./SkybergaSettingsApp')
const { createMemorySettingsBridge, SAMPLE_MANDATORY_APPS } = await import('./memory-settings.ts')
const { resolveSkybergaPreloadApi } = await import('./preload-adapter.ts')
const { createRoot } = await import('react-dom/client')

type Initial = NonNullable<Parameters<typeof createMemorySettingsBridge>[0]>

const SECRET = 'ts-live-9f8e7d6c5b4a3f2e'
/** The list main ships. Deliberately not the sample one, so a sample name on screen is a bug. */
const FROM_MAIN = [
  { bundleId: 'br.com.banco.cofre', name: 'Cofre do Banco' },
  { bundleId: 'com.apple.Passwords', name: 'Senhas' },
  { bundleId: 'br.com.acme.gerenciador', name: 'Gerenciador Acme' },
]
const SAMPLE_ONLY = SAMPLE_MANDATORY_APPS.map((app) => app.name).filter(
  (name) => !FROM_MAIN.some((app) => app.name === name),
)
const CLOUD = { source: 'cloud', consent: true, availability: 'available' } as const
const OPENROUTER = {
  source: 'openrouter',
  model: 'typesafe/jev-1.14',
  consent: true,
  availability: 'available',
} as const
const TITLES = { cloud: 'Mexerica Cloud', byok: 'Your TypeSafe key', openrouter: 'OpenRouter' }
const DIRECT = ['gemini', 'openai'] as const
const DIRECT_TITLE = { gemini: 'Gemini Decisions', openai: 'OpenAI Decisions' } as const
const DIRECT_KEY = { gemini: 'Gemini', openai: 'OpenAI' } as const
const OTHER_DIRECT = { gemini: 'openai', openai: 'gemini' } as const
const DIRECT_MODEL = { gemini: 'gemini-decision-2', openai: 'gpt-6-luna' } as const
const direct = (source: 'gemini' | 'openai', consent = true) =>
  ({ source, model: DIRECT_MODEL[source], consent, availability: 'available' }) as const
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
  Reflect.deleteProperty(dom, 'mexericaSkyberga')
})

const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve()
}
const later = (run: () => unknown) =>
  act(async () => {
    run()
    await settle()
  })

const unsubscribe = () => null

/** What main would answer if it were asked. The page must not get this far without consent. */
const answerTest = (
  source: 'cloud' | 'byok' | 'openrouter' | 'gemini' | 'openai',
): Promise<unknown> =>
  Promise.resolve(
    {
      cloud: { ok: true, latencyMs: 87 },
      byok: { ok: true, latencyMs: 211.6, model: 'jev-1.16.0' },
      openrouter: { ok: true, latencyMs: 152.2, model: 'typesafe/jev-1.14' },
      gemini: { ok: true, latencyMs: 183.6, model: 'gemini-decision-2' },
      openai: { ok: true, latencyMs: 240.2, model: 'gpt-6-luna' },
    }[source],
  )

/** Main's side of the settings, as a preload would expose it, with every call recorded. */
function main(initial: Initial = {}, extra: Record<string, unknown> = {}) {
  const store = createMemorySettingsBridge({
    enabled: true,
    mandatoryApps: FROM_MAIN,
    decision: CLOUD,
    ...initial,
  })
  const calls: { name: string; args: unknown[] }[] = []
  const loads: { resolve: (value: unknown) => void; reject: (error: Error) => void }[] = []
  const held = { loads: false }
  const recorded =
    <A extends unknown[], R>(name: string, run: (...args: A) => R) =>
    (...args: A): R => {
      calls.push({ name, args })

      return run(...args)
    }
  const leak = (state: object) => ({ ...state, ...extra })
  const waiting = () => new Promise((resolve, reject) => loads.push({ resolve, reject }))
  const settings = {
    load: recorded('load', () => (held.loads ? waiting() : store.load().then(leak))),
    update: recorded('update', (patch: Parameters<typeof store.update>[0]) =>
      store.update(patch).then(leak),
    ),
    pickApp: recorded('pickApp', () => store.pickApp()),
    openKeyPrompt: recorded('openKeyPrompt', (...args: Parameters<typeof store.openKeyPrompt>) =>
      store
        .openKeyPrompt(...args)
        .then((result) => ({ ...result, settings: leak(result.settings) })),
    ),
    testConnection: recorded('testConnection', answerTest),
  }
  const raw = {
    session: {
      getSnapshot: () => Promise.resolve(null),
      command: () => Promise.resolve({ ok: false, error: 'comm_error' }),
      onSnapshot: () => unsubscribe,
    },
    settings,
    getCropPreviewSrc: () => Promise.resolve(null),
    onFocusRequest: () => unsubscribe,
  }

  return {
    raw,
    store,
    calls,
    loads,
    held,
    leak,
    called: (name: string) => calls.filter((call) => call.name === name),
  }
}

async function mount(side: ReturnType<typeof main> | null, fromWindow = false, strict = false) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  if (side && fromWindow) Object.assign(dom, { mexericaSkyberga: side.raw })
  const api = side && !fromWindow ? resolveSkybergaPreloadApi({ mexericaSkyberga: side.raw }) : null

  const app = createElement(SkybergaSettingsApp, side && !fromWindow ? { api } : {})

  // As the Desktop runs it: under StrictMode every effect is rehearsed once on mount.
  await later(() => root.render(strict ? createElement(StrictMode, null, app) : app))
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const button = (name: string) =>
    all('button').find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined

  return {
    container,
    all,
    button,
    click: (element: HTMLElement | undefined) => later(() => element?.click()),
    toggle: (name: string) =>
      container.querySelector(
        `[role="switch"][aria-label="${name}"]`,
      ) as unknown as HTMLButtonElement,
    radio: (name: string) =>
      all('[role="radio"]').find((r) => r.textContent.startsWith(name)) as unknown as HTMLElement,
    inUse: () => container.querySelector('[data-jev-in-use]'),
    alerts: () => all('[role="alert"]').map((note) => note.textContent),
  }
}

test('with no preload API the page says so and shows no settings at all', async () => {
  const partial = main()

  Reflect.deleteProperty(partial.raw.settings, 'openKeyPrompt')
  for (const side of [null, partial]) {
    const { container, all, alerts } = await mount(side, true)

    assert.equal(alerts().length, 1)
    assert.match(alerts()[0] ?? '', /Skyberga settings are not available here/)
    assert.match(alerts()[0] ?? '', /not connected to Mexerica on this Mac/)
    // Nothing that could be taken for a real setting, and nothing from the demo data.
    assert.equal(all('[role="switch"], [role="radio"], input, button, ul, li').length, 0)
    for (const name of SAMPLE_MANDATORY_APPS.map((app) => app.name))
      assert.ok(!container.textContent.includes(name), `the sample app "${name}" is on screen`)
    assert.doesNotMatch(container.textContent, /Always protected|Mexerica Cloud|TypeSafe key/)
    assert.equal(side?.calls.length ?? 0, 0, 'a broken API is not used in part')
    Reflect.deleteProperty(dom, 'mexericaSkyberga')
  }
})

test('while main is asked there is a skeleton, and nothing to read or press', async () => {
  const side = main()

  side.held.loads = true
  const { container, all, toggle } = await mount(side)
  const skeleton = container.querySelector('[role="status"][aria-busy]')

  assert.equal(skeleton?.querySelector('.sr-only')?.textContent, 'Loading…')
  assert.ok(all('[aria-hidden].animate-pulse').length >= 3)
  for (const block of all('.animate-pulse'))
    assert.match(block.className, /motion-reduce:animate-none/)
  assert.equal(all('[role="switch"], [role="radio"], button, input').length, 0)
  assert.ok(!container.textContent.includes('Cofre do Banco'))
  await later(() => side.loads.shift()?.resolve(side.leak(side.store.current())))
  assert.equal(container.querySelector('[aria-busy]'), null)
  assert.equal(toggle('Use Skyberga on this Mac').getAttribute('aria-checked'), 'true')
  assert.equal(side.called('load').length, 1, 'asked once')
})

test('a load that fails is said, with a way to try again, and nothing is made up meanwhile', async () => {
  const side = main()

  side.held.loads = true
  const { container, all, button, click, alerts, toggle } = await mount(side)

  await later(() => side.loads.shift()?.reject(new Error('main is gone')))
  assert.match(alerts().join(' '), /I could not load these settings\./)
  assert.match(container.textContent, /Nothing was changed\./)
  assert.equal(all('[role="switch"], [role="radio"], input').length, 0)
  for (const name of [...SAMPLE_ONLY, 'Cofre do Banco'])
    assert.ok(!container.textContent.includes(name))
  await click(button('Try again'))
  assert.ok(container.querySelector('[aria-busy]'), 'asking again')
  // An answer in a shape this page does not know is a failed load too, never a guess.
  await later(() => side.loads.shift()?.resolve({ ...side.store.current(), mandatoryApps: 'all' }))
  assert.match(alerts().join(' '), /I could not load these settings\./)
  await click(button('Try again'))
  await later(() => side.loads.shift()?.resolve(side.store.current()))
  assert.deepEqual(alerts(), [])
  assert.equal(toggle('Use Skyberga on this Mac').getAttribute('aria-checked'), 'true')
  assert.equal(side.called('load').length, 3)
})

test('the always-protected apps are the ones main sent, locked, and never the sample list', async () => {
  const { container, all, button } = await mount(main(), true)
  const list = container.querySelector('ul[aria-label="Always protected"]')
  const names = [...(list?.querySelectorAll('li') ?? [])].map((item) => item.textContent)

  assert.deepEqual(
    names,
    FROM_MAIN.map((app) => app.name),
  )
  for (const name of SAMPLE_ONLY)
    assert.ok(!container.textContent.includes(name), `the sample app "${name}" is on screen`)
  assert.equal(list?.querySelectorAll('button, [role="switch"]').length, 0, 'nothing to press')
  assert.equal(
    list?.querySelectorAll('[aria-label="Always protected, cannot be removed"]').length,
    FROM_MAIN.length,
  )
  for (const app of FROM_MAIN) assert.equal(button(`Remove ${app.name}`), undefined)
  assert.equal(all('[role="alert"]').length, 0)
})

test('if main sends no protected list, that is said: nothing looks protected by default', async () => {
  const { container, alerts } = await mount(main({ mandatoryApps: [] }))

  assert.deepEqual(alerts(), [
    'The list of always protected apps did not arrive from Mexerica. Close Settings and open it again.',
  ])
  assert.equal(container.querySelectorAll('ul[aria-label="Always protected"] li').length, 0)
  for (const name of SAMPLE_MANDATORY_APPS.map((app) => app.name))
    assert.ok(!container.textContent.includes(name))
})

test('settings that carry a key, or a piece of one, are refused whole and none of it is drawn', async () => {
  for (const extra of [
    { key: SECRET },
    { keySuffix: SECRET.slice(-4) },
    { keyPreview: `••••${SECRET.slice(-4)}` },
  ]) {
    const side = main(
      { keySaved: true, decision: { source: 'byok', consent: true, availability: 'available' } },
      extra,
    )
    const { container, button } = await mount(side)
    const page = dom.document.documentElement.outerHTML

    assert.match(container.textContent, /I could not load these settings\./)
    for (const piece of [SECRET, SECRET.slice(0, 7), SECRET.slice(-4)])
      assert.ok(!page.includes(piece), `"${piece}" is on the page`)
    assert.doesNotMatch(container.textContent, /•{2,}/)
    assert.equal(button('Test connection'), undefined, 'and nothing of the settings is shown')
    assert.equal(side.called('testConnection').length, 0)
  }
})

test('no piece of a key is ever on the page, and the key is typed in a window main draws', async () => {
  const side = main({ decision: { source: 'byok', consent: true, availability: 'missing_key' } })
  const { container, all, button, click } = await mount(side)
  const clean = (when: string) => {
    const page = dom.document.documentElement.outerHTML

    for (const piece of [SECRET, SECRET.slice(0, 7), SECRET.slice(-4), SECRET.slice(8, 14)])
      assert.ok(!page.includes(piece), `"${piece}" is on the page ${when}`)
    assert.doesNotMatch(container.textContent, /•{2,}|\*{3,}/, 'not even a masked shape of it')
    assert.deepEqual(
      all('input, textarea, [contenteditable]').filter(
        (field) => !['radio', 'checkbox', 'hidden'].includes(field.getAttribute('type') ?? 'text'),
      ),
      [],
      'there is nowhere on the page to type a key',
    )
  }

  clean('after loading')
  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'missing',
  )
  await click(button('Add key'))
  assert.deepEqual(
    side.called('openKeyPrompt')[0]?.args,
    [],
    'the page hands nothing to the window',
  )
  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'saved',
  )
  clean('after saving')
  assert.equal(side.called('testConnection').length, 0, 'saving a key calls no source')
  await click(
    all('[role="switch"]').find(
      (s) => s.getAttribute('aria-label') === 'Listen while you point',
    ) as unknown as HTMLElement,
  )
  clean('after a change')
})

test('without consent no source is ever called from this page', async () => {
  const side = main({
    keySaved: true,
    decision: { source: 'byok', consent: false, availability: 'available' },
  })
  const { button, click, inUse } = await mount(side)
  const testButton = button('Test connection')

  assert.equal(testButton?.disabled, true)
  await click(testButton)
  await click(button('Replace'))
  assert.equal(side.called('testConnection').length, 0)
  // Even asked directly, the API this page holds does not let the call through.
  const api = resolveSkybergaPreloadApi({ mexericaSkyberga: side.raw })

  await api?.settings.load()
  assert.deepEqual(await api?.settings.testConnection('byok'), {
    ok: false,
    reason: 'consent_required',
  })
  assert.equal(side.called('testConnection').length, 0)
  assert.equal(inUse()?.getAttribute('data-jev-in-use'), 'neutral')
  assert.match(inUse()?.textContent ?? '', /In use now: only this Mac/)
  assert.match(
    inUse()?.textContent ?? '',
    /Jev is off until you allow sending screen labels\. You chose TypeSafe key for when you do\./,
  )
})

test('with consent a test is one click and one call, to the chosen source only', async () => {
  const side = main({
    keySaved: true,
    decision: { source: 'byok', consent: true, availability: 'available' },
  })
  const { container, button, click } = await mount(side)

  await click(button('Test connection'))
  assert.deepEqual(
    side.called('testConnection').map((call) => call.args),
    [['byok']],
  )
  assert.match(container.textContent, /Connection working · jev-1\.16\.0 answered in 212 ms/)
})

test('the source in use and this month’s spend are in plain sight', async () => {
  const side = main({ cloudSpend: { spentCents: 340, capCents: 2000, currency: 'BRL' } })
  const { container, inUse, radio } = await mount(side)
  const meter = container.querySelector('[role="progressbar"]')

  assert.equal(inUse()?.getAttribute('role'), 'status')
  assert.equal(inUse()?.getAttribute('data-jev-in-use'), 'success')
  assert.equal(inUse()?.textContent, 'In use now: Mexerica Cloud')
  assert.equal(radio('Mexerica Cloud').getAttribute('aria-checked'), 'true')
  assert.equal(meter?.getAttribute('aria-valuenow'), '17')
  assert.match(meter?.getAttribute('aria-valuetext') ?? '', /3\.40 of R\$\s?20\.00 this month/)
  assert.match(container.textContent, /No silent switching\./)
  const unknown = await mount(main())

  assert.match(unknown.container.textContent, /I could not read this month’s spending\./)
  assert.equal(unknown.container.querySelector('[role="progressbar"]'), null)
})

test('a chosen source that cannot be used is never shown as replaced by the other', async () => {
  const cases = [
    [
      { keySaved: false, decision: { source: 'byok', consent: true, availability: 'missing_key' } },
      'warning',
      'You chose TypeSafe key, but no key is saved. No other source steps in.',
    ],
    [
      { keySaved: true, decision: { source: 'byok', consent: true, availability: 'invalid_key' } },
      'danger',
      'You chose TypeSafe key, but the key was refused. No other source steps in.',
    ],
    [
      { decision: { source: 'cloud', consent: true, availability: 'budget_exhausted' } },
      'danger',
      'You chose Mexerica Cloud, but the monthly limit was reached. No other source steps in.',
    ],
    [
      { keySaved: true, decision: { source: 'cloud', consent: true, availability: 'offline' } },
      'danger',
      'You chose Mexerica Cloud, but there was no answer. No other source steps in.',
    ],
    [
      // A TypeSafe key is there, and main never said an OpenRouter one is.
      { keySaved: true, decision: { ...OPENROUTER, availability: 'available' } },
      'warning',
      'You chose OpenRouter, but no key is saved. No other source steps in.',
    ],
    [
      {
        keySaved: true,
        openrouterKeySaved: true,
        decision: { ...OPENROUTER, availability: 'invalid_key' },
      },
      'danger',
      'You chose OpenRouter, but the key was refused. No other source steps in.',
    ],
    [
      {
        keySaved: true,
        openrouterKeySaved: true,
        decision: { ...OPENROUTER, availability: 'offline' },
      },
      'danger',
      'You chose OpenRouter, but there was no answer. No other source steps in.',
    ],
  ] as const

  for (const [initial, tone, line] of cases) {
    const { inUse, radio, all } = await mount(main(initial as Initial))
    const chosen = TITLES[initial.decision.source]

    assert.equal(inUse()?.getAttribute('data-jev-in-use'), tone)
    assert.equal(inUse()?.querySelector('strong')?.textContent, 'In use now: only this Mac')
    assert.equal(inUse()?.querySelector('span')?.textContent, line)
    assert.equal(
      radio(chosen).getAttribute('aria-checked'),
      'true',
      'the choice stays the person’s',
    )
    for (const other of Object.values(TITLES))
      if (other !== chosen) assert.equal(radio(other).getAttribute('aria-checked'), 'false')
    // And the mark on the option agrees with the line: chosen, and not the one deciding.
    assert.deepEqual(
      all('[data-jev-option]').map((mark) => mark.getAttribute('data-jev-option')),
      ['not-in-use'],
    )
  }
})

test('a change is what main answered: the page follows main, and says when it could not save', async () => {
  const side = main()
  const { toggle, click, alerts, radio, inUse } = await mount(side)

  await click(toggle('Allow the modes that act'))
  assert.deepEqual(side.called('update')[0]?.args, [{ allowAct: true }])
  assert.equal(toggle('Allow the modes that act').getAttribute('aria-checked'), 'true')
  await click(radio('Your TypeSafe key'))
  assert.equal(side.store.current().decision.source, 'byok')
  assert.match(inUse()?.textContent ?? '', /You chose TypeSafe key, but no key is saved/)
  side.raw.settings.update = () => Promise.reject(new Error('main is gone'))
  await click(toggle('Listen while you point'))
  assert.deepEqual(alerts(), ['I could not save that. Nothing changed.'])
  assert.equal(toggle('Listen while you point').getAttribute('aria-checked'), 'true')
})

// The Desktop runs under StrictMode: the settings are read twice, and the newest read decides.
test('under StrictMode the settings load and, with consent, a test is still one call', async () => {
  const side = main()
  const { container, button, click, toggle } = await mount(side, false, true)

  assert.equal(toggle('Use Skyberga on this Mac').getAttribute('aria-checked'), 'true')
  await click(button('Test connection'))
  assert.deepEqual(
    side.called('testConnection').map((call) => call.args),
    [['cloud']],
  )
  assert.match(container.textContent, /Connection working/)
  const without = main({ decision: { ...CLOUD, consent: false } })
  const off = await mount(without, false, true)

  await off.click(off.button('Test connection'))
  assert.equal(without.called('testConnection').length, 0)
})

// ---- Contract 1.2: OpenRouter, through the adapter, as main would send it.
test('OpenRouter as main sends it: chosen, its model, its key by name, and in use', async () => {
  const side = main({ keySaved: false, openrouterKeySaved: true, decision: OPENROUTER })
  const { container, inUse, radio, button, click, all } = await mount(side)

  assert.equal(radio('OpenRouter').getAttribute('aria-checked'), 'true')
  assert.equal(inUse()?.getAttribute('data-jev-in-use'), 'success')
  assert.equal(inUse()?.textContent, 'In use now: OpenRouter')
  assert.deepEqual(
    all('[data-jev-source]').map((o) => o.querySelector('[data-jev-option]')?.textContent ?? null),
    [null, null, 'In use now', null, null],
  )
  assert.match(
    container.querySelector('[data-jev-key="openrouter"]')?.textContent ?? '',
    /^OpenRouter keySaved in the macOS Keychain\. It is never shown again\.[^]*Model typesafe\/jev-1\.14/,
  )
  await click(button('Replace the OpenRouter key'))
  assert.deepEqual(side.called('openKeyPrompt').at(-1)?.args, ['openrouter'])
  await click(button('Test connection'))
  assert.deepEqual(
    side.called('testConnection').map((call) => call.args),
    [['openrouter']],
  )
  assert.match(container.textContent, /Connection working · typesafe\/jev-1\.14 answered in 152 ms/)
  // The TypeSafe window is asked for with nothing at all, as before 1.2.
  await click(radio('Your TypeSafe key'))
  await click(button('Add the TypeSafe key'))
  assert.deepEqual(side.called('openKeyPrompt').at(-1)?.args, [])
  assert.equal(side.called('openKeyPrompt').length, 2)
})

test('an OpenRouter test answered by another source’s model is not a working connection', async () => {
  const side = main({ openrouterKeySaved: true, decision: OPENROUTER })

  side.raw.settings.testConnection = () =>
    Promise.resolve({ ok: true, latencyMs: 9, model: 'jev-1.16.0' })
  const { container, button, click, alerts, inUse } = await mount(side)

  await click(button('Test connection'))
  assert.doesNotMatch(container.textContent, /Connection working|jev-1\.16\.0/)
  assert.deepEqual(alerts(), ['No answer'])
  assert.equal(inUse()?.textContent, 'In use now: OpenRouter', 'and the choice is left alone')
})

test('settings main sends wrong about OpenRouter are refused whole, never half believed', async () => {
  const wrong: [string, Initial, Record<string, unknown>][] = [
    [
      'a model of another source',
      { decision: { ...OPENROUTER, model: 'jev-1.16.0' } as never },
      {},
    ],
    ['a key status that is not a yes or a no', {}, { openrouterKeySaved: 'yes' }],
    ['a piece of the key', {}, { openrouterKey: 'sk-or-v1-0000' }],
    ['a source nobody knows', { decision: { ...CLOUD, source: 'other' } as never }, {}],
  ]

  for (const [why, initial, extra] of wrong) {
    const { container, all, alerts } = await mount(main(initial, extra))

    assert.equal(all('[role="radio"]').length, 0, why)
    assert.deepEqual(
      alerts(),
      ['I could not load these settings.Nothing was changed.Try again'],
      why,
    )
    assert.doesNotMatch(container.innerHTML, /sk-or|jev-1\.14/, why)
  }
})

test('from a main that says nothing of an OpenRouter key, there is none, and it can be added', async () => {
  const side = main({ keySaved: true, decision: CLOUD })
  const { container, radio, click, button, inUse } = await mount(side)

  assert.equal('openrouterKeySaved' in side.store.current(), false)
  await click(radio('OpenRouter'))
  assert.deepEqual(side.called('update').at(-1)?.args, [{ source: 'openrouter' }])
  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'missing',
  )
  assert.equal(inUse()?.querySelector('strong')?.textContent, 'In use now: only this Mac')
  assert.equal(button('Test connection')?.disabled, true)
  await click(button('Add the OpenRouter key'))
  assert.deepEqual(side.called('openKeyPrompt').at(-1)?.args, ['openrouter'])
  assert.equal(side.store.current().openrouterKeySaved, true)
  assert.equal(inUse()?.textContent, 'In use now: OpenRouter')
  assert.equal(side.called('testConnection').length, 0, 'adding a key tests nothing')
})

test('under StrictMode OpenRouter loads, and its window and its test are one call each', async () => {
  const side = main({ openrouterKeySaved: true, decision: OPENROUTER })
  const { container, button, click, inUse } = await mount(side, false, true)

  assert.equal(inUse()?.textContent, 'In use now: OpenRouter')
  await click(button('Replace the OpenRouter key'))
  await click(button('Test connection'))
  assert.deepEqual(
    side.called('openKeyPrompt').map((call) => call.args),
    [['openrouter']],
  )
  assert.deepEqual(
    side.called('testConnection').map((call) => call.args),
    [['openrouter']],
  )
  assert.match(container.textContent, /Connection working · typesafe\/jev-1\.14/)
  // Consent withdrawn in this page: the next test never reaches main.
  const without = main({ openrouterKeySaved: true, decision: { ...OPENROUTER, consent: false } })
  const off = await mount(without, false, true)

  off.button('Test connection')?.removeAttribute('disabled')
  await off.click(off.button('Test connection'))
  assert.equal(without.called('testConnection').length, 0)
})

test('Gemini and OpenAI as main sends them: chosen, their model, their key by name, in use', async () => {
  for (const source of DIRECT) {
    const side = main({ [`${source}KeySaved`]: true, decision: direct(source) })
    const { container, inUse, radio, button, click, all } = await mount(side)
    const key = container.querySelector(`[data-jev-key="${source}"]`)

    assert.equal(radio(DIRECT_TITLE[source]).getAttribute('aria-checked'), 'true')
    assert.equal(inUse()?.textContent, `In use now: ${DIRECT_TITLE[source]}`)
    assert.deepEqual(
      all('[data-jev-source]').map((o) => [
        o.getAttribute('data-jev-source'),
        o.querySelector('[data-jev-option]')?.textContent ?? null,
      ]),
      ['cloud', 'byok', 'openrouter', 'gemini', 'openai'].map((each) => [
        each,
        each === source ? 'In use now' : null,
      ]),
    )
    assert.ok(key?.textContent.startsWith(`${DIRECT_KEY[source]} keySaved in the macOS Keychain.`))
    assert.ok(key?.textContent.includes(`Model ${DIRECT_MODEL[source]}`))
    await click(button(`Replace the ${DIRECT_KEY[source]} key`))
    assert.deepEqual(
      side.called('openKeyPrompt').map((call) => call.args),
      [[source]],
    )
    await click(button('Test connection'))
    assert.deepEqual(
      side.called('testConnection').map((call) => call.args),
      [[source]],
    )
    assert.match(
      container.textContent,
      new RegExp(`Connection working · ${DIRECT_MODEL[source]} answered in \\d+ ms`),
    )
    assert.equal(side.called('update').length, 0, 'nothing was changed along the way')
  }
})

test('a Gemini or OpenAI test answered by another source’s model is not a working connection', async () => {
  for (const source of DIRECT) {
    for (const model of ['jev-1.16.0', 'typesafe/jev-1.14', DIRECT_MODEL[OTHER_DIRECT[source]]]) {
      const side = main({ [`${source}KeySaved`]: true, decision: direct(source) })

      side.raw.settings.testConnection = () => Promise.resolve({ ok: true, latencyMs: 9, model })
      const { container, button, click, alerts, inUse } = await mount(side)

      await click(button('Test connection'))
      assert.doesNotMatch(container.textContent, /Connection working/, `${source} by ${model}`)
      assert.deepEqual(alerts(), ['No answer'])
      assert.equal(inUse()?.textContent, `In use now: ${DIRECT_TITLE[source]}`)
    }
  }
})

test('settings main sends wrong about Gemini or OpenAI are refused whole, never half believed', async () => {
  const wrong: [string, Initial, Record<string, unknown>][] = DIRECT.flatMap((source) => [
    [
      `${source}: a model of another source`,
      { decision: { ...direct(source), model: 'jev-1.16.0' } as never },
      {},
    ],
    [
      `${source}: a spending limit it does not have`,
      { decision: { ...direct(source), availability: 'budget_exhausted' } as never },
      {},
    ],
    [`${source}: a key status that is not a yes or a no`, {}, { [`${source}KeySaved`]: 'yes' }],
    [
      `${source}: a key in Mexerica and a sign-in with no key, both at once`,
      {},
      { [`${source}MexericaKeyAvailable`]: true, [`${source}OAuthOnly`]: true },
    ],
    [`${source}: a reuse that is not a yes or a no`, {}, { [`${source}ReuseMexericaKey`]: 1 }],
    [`${source}: a piece of the key`, {}, { [`${source}Key`]: 'AIzaSy-sk-proj-0000' }],
    [`${source}: the sign-in token`, {}, { [`${source}OAuthToken`]: 'ya29.sk-0000' }],
  ])

  for (const [why, initial, extra] of wrong) {
    const { container, all, alerts } = await mount(main(initial, extra))

    assert.equal(all('[role="radio"]').length, 0, why)
    assert.deepEqual(
      alerts(),
      ['I could not load these settings.Nothing was changed.Try again'],
      why,
    )
    assert.doesNotMatch(container.innerHTML, /AIza|sk-|ya29|gemini-decision|gpt-6/, why)
  }
})

test('the key Mexerica holds reaches main as one request, and only with consent confirmed', async () => {
  for (const source of DIRECT) {
    const found = { [`${source}MexericaKeyAvailable`]: true }
    const side = main({ ...found, decision: { ...direct(source), availability: 'missing_key' } })
    const { container, button, click, inUse } = await mount(side)

    assert.equal(
      container.querySelector('[data-mexerica-key]')?.getAttribute('data-mexerica-key'),
      'offered',
    )
    assert.equal(inUse()?.querySelector('strong')?.textContent, 'In use now: only this Mac')
    await click(button('Use the key already saved in Mexerica'))
    assert.deepEqual(
      side.called('update').map((call) => call.args),
      [[{ [`${source}ReuseMexericaKey`]: true }]],
    )
    assert.equal(inUse()?.textContent, `In use now: ${DIRECT_TITLE[source]}`)
    assert.match(container.textContent, /Using the key already saved in Mexerica\./)
    assert.equal(side.called('openKeyPrompt').length, 0)
    assert.equal(side.called('testConnection').length, 0, 'using a key tests nothing')
    await click(button('Stop using the key saved in Mexerica'))
    assert.deepEqual(side.called('update').at(-1)?.args, [{ [`${source}ReuseMexericaKey`]: false }])
    assert.equal(inUse()?.querySelector('strong')?.textContent, 'In use now: only this Mac')

    // Without consent the request never leaves the page, however the button was reached.
    const without = main({
      ...found,
      decision: { ...direct(source, false), availability: 'missing_key' },
    })
    const off = await mount(without)
    const use = off.button('Use the key already saved in Mexerica')

    assert.equal(use?.disabled, true)
    use?.removeAttribute('disabled')
    await off.click(use)
    assert.equal(without.called('update').length, 0)
    assert.notEqual(without.store.current()[`${source}ReuseMexericaKey`], true)
  }
})

test('a subscription sign-in is said as main found it, and is never used as a key', async () => {
  const app = { gemini: 'Antigravity', openai: 'Codex' } as const

  for (const source of DIRECT) {
    const side = main({
      [`${source}OAuthOnly`]: true,
      decision: { ...direct(source), availability: 'missing_key' },
    })
    const { container, button, click, inUse, radio } = await mount(side)

    assert.match(
      container.querySelector('[data-mexerica-key="oauth_only"]')?.textContent ?? '',
      new RegExp(`^The ${app[source]} subscription sign-in does not include the Decisions API\\.`),
    )
    assert.equal(button('Use the key already saved in Mexerica'), undefined)
    assert.equal(inUse()?.querySelector('strong')?.textContent, 'In use now: only this Mac')
    assert.equal(button('Test connection')?.disabled, true)
    assert.equal(side.called('update').length, 0, 'nothing moves on its own')
    await click(button('Use Mexerica Cloud'))
    assert.deepEqual(
      side.called('update').map((call) => call.args),
      [[{ source: 'cloud' }]],
    )
    assert.equal(radio('Mexerica Cloud').getAttribute('aria-checked'), 'true')
    assert.equal(inUse()?.textContent, 'In use now: Mexerica Cloud')
  }
})

test('under StrictMode Gemini and OpenAI load, and each request is one call', async () => {
  for (const source of DIRECT) {
    const side = main({
      [`${source}MexericaKeyAvailable`]: true,
      decision: { ...direct(source), availability: 'missing_key' },
    })
    const { container, button, click, inUse } = await mount(side, false, true)

    await click(button('Use the key already saved in Mexerica'))
    await click(button('Test connection'))
    assert.deepEqual(
      side.calls.filter((call) => call.name !== 'load').map((call) => [call.name, ...call.args]),
      [
        ['update', { [`${source}ReuseMexericaKey`]: true }],
        ['testConnection', source],
      ],
    )
    assert.equal(inUse()?.textContent, `In use now: ${DIRECT_TITLE[source]}`)
    assert.match(container.textContent, new RegExp(`Connection working · ${DIRECT_MODEL[source]}`))
  }
})
