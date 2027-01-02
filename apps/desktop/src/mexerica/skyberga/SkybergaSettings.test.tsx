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

const { SkybergaSettings } = await import('./SkybergaSettings')
const { createMemorySettingsBridge, SAMPLE_MANDATORY_APPS } = await import('./memory-settings.ts')
const { JEV_MODELS, JEV_SOURCES } = await import('../../../../../packages/skyberga/src/v1.3.ts')
const { SKY_PT_BR } = await import('./copy.ts')
const { createRoot } = await import('react-dom/client')

type Initial = Parameters<typeof createMemorySettingsBridge>[0]
type Options = Parameters<typeof createMemorySettingsBridge>[1]

const SECRET = 'ts-live-9f8e7d6c5b4a3f2e'
const ON = {
  enabled: true,
  decision: { source: 'cloud', consent: true, availability: 'available' },
} as const
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

/** Lets the promises already in flight (load, save, test) settle. */
const settle = async () => {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve()
}

/** A button by its text or its accessible name, inside one part of the page. */
const within = (scope: Element | null, name: string) =>
  [...(scope?.querySelectorAll('button') ?? [])].find(
    (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
  ) as unknown as HTMLButtonElement | undefined

async function mount(initial: Initial = {}, options: Options = {}) {
  const bridge = createMemorySettingsBridge(initial, options)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted.push(root)
  await act(async () => {
    root.render(createElement(SkybergaSettings, { bridge }))
    await settle()
  })
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const button = (name: string) => within(container as unknown as Element, name)
  const toggle = (name: string) =>
    container.querySelector(`[role="switch"][aria-label="${name}"]`) as unknown as HTMLButtonElement
  const radio = (name: string) =>
    all('[role="radio"]').find((r) => r.textContent.startsWith(name)) as unknown as HTMLElement
  const click = (element: HTMLElement | undefined) =>
    act(async () => {
      element?.click()
      await settle()
    })
  const keys = (on: Element, kind: 'keydown' | 'keyup', key: string, code: string, held = '') =>
    act(() => {
      on.dispatchEvent(
        new dom.KeyboardEvent(kind, {
          key,
          code,
          bubbles: true,
          cancelable: true,
          ctrlKey: held.includes('ctrl'),
          altKey: held.includes('alt'),
          shiftKey: held.includes('shift'),
          metaKey: held.includes('mod'),
        }) as unknown as Event,
      )
    })
  const type = (input: HTMLInputElement, text: string) =>
    act(() => {
      Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
        input,
        text,
      )
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
    })
  /** The row of one shortcut, found by its Change button's neighbour. */
  const recorder = (name: string) =>
    all('div').find(
      (row) => row.className.startsWith('px-4 py-3') && row.textContent.startsWith(name),
    ) as unknown as Element

  return { bridge, container, all, button, toggle, radio, click, keys, type, recorder }
}

test('everything starts off: Skyberga, Act mode and the consent to send labels', async () => {
  const { toggle, bridge } = await mount()

  assert.equal(toggle('Use Skyberga on this Mac').getAttribute('aria-checked'), 'false')
  assert.equal(toggle('Allow the modes that act').getAttribute('aria-checked'), 'false')
  assert.equal(toggle('Send screen labels to Jev').getAttribute('aria-checked'), 'false')
  assert.equal(toggle('Listen while you point').getAttribute('aria-checked'), 'true')
  assert.equal(bridge.current().decision.consent, false)
})

test('the corner browser switch is independent and is absent when main does not offer it', async () => {
  const without = await mount(ON)
  const { toggle, click, bridge } = await mount({ ...ON, cornerBrowser: true })

  assert.equal(without.toggle('Corner browser'), null)
  assert.equal(toggle('Corner browser').getAttribute('aria-checked'), 'true')
  await click(toggle('Corner browser'))
  assert.equal(toggle('Corner browser').getAttribute('aria-checked'), 'false')
  assert.equal(bridge.current().cornerBrowser, false)
  assert.equal(bridge.current().enabled, true)
})

test('the icon in the menu bar can be hidden and shown, where there is one', async () => {
  const without = await mount(ON)
  const { toggle, click, bridge } = await mount({ ...ON, menuBar: false })

  assert.equal(without.toggle('Show in the menu bar'), null)
  await click(toggle('Show in the menu bar'))
  assert.equal(toggle('Show in the menu bar').getAttribute('aria-checked'), 'true')
  assert.equal(bridge.current().menuBar, true)
})

test('with Skyberga off the rest is disabled but still readable', async () => {
  const { container, toggle, button, click, bridge } = await mount()

  assert.equal(toggle('Use Skyberga on this Mac').disabled, false)
  for (const name of [
    'Allow the modes that act',
    'Listen while you point',
    'Send screen labels to Jev',
  ])
    assert.equal(toggle(name).disabled, true, name)
  assert.equal(button('Add app')?.disabled, true)
  assert.equal(button('Test connection')?.disabled, true)
  assert.match(container.textContent, /No silent switching\./)
  assert.match(container.textContent, /Always protected/)
  await click(toggle('Use Skyberga on this Mac'))
  assert.equal(bridge.current().enabled, true)
  assert.equal(toggle('Allow the modes that act').disabled, false)
  await click(toggle('Allow the modes that act'))
  assert.equal(bridge.current().allowAct, true)
  assert.equal(toggle('Allow the modes that act').getAttribute('aria-checked'), 'true')
})

test('the shortcuts show their defaults, and Pause everything is fixed', async () => {
  const { container, recorder } = await mount(ON)
  const names = [...container.querySelectorAll('[role="img"][aria-label^="Shortcut for"]')].map(
    (s) => s.getAttribute('aria-label'),
  )

  assert.deepEqual(names, ['Shortcut for Point and Ask: ⌃⇧', 'Shortcut for Open Skyberga: ⌃⇧Space'])
  assert.ok(within(recorder('Point and Ask'), 'Change'))
  assert.equal(within(recorder('Pause everything'), 'Change'), undefined)
  assert.match(
    container.textContent,
    /Combinations with Control \+ Option are not accepted: they belong to VoiceOver\./,
  )
})

test('the recorder refuses Control + Option, alone or with anything else', async () => {
  const { container, recorder, click, keys, bridge } = await mount(ON)
  const row = recorder('Point and Ask')

  await click(within(row, 'Change'))
  const field = row.querySelector(
    'button[aria-label^="Recording the shortcut"]',
  ) as unknown as Element

  assert.equal(dom.document.activeElement, field, 'recording listens where the focus is')
  await keys(field, 'keydown', 'Control', 'ControlLeft', 'ctrl')
  await keys(field, 'keydown', 'Alt', 'AltLeft', 'ctrl alt')
  assert.equal(
    row.querySelector('[role="alert"]')?.textContent,
    'Control + Option belongs to VoiceOver. Choose another combination.',
  )
  assert.equal(within(row, 'Save')?.disabled, true)
  // More keys do not make it acceptable.
  await keys(field, 'keydown', 'Shift', 'ShiftLeft', 'ctrl alt shift')
  await keys(field, 'keydown', 'π', 'KeyP', 'ctrl alt shift mod')
  assert.match(row.querySelector('[role="alert"]')?.textContent ?? '', /VoiceOver/)
  assert.equal(within(row, 'Save')?.disabled, true)
  await click(within(row, 'Save'))
  assert.equal(bridge.current().shortcuts.pointAndAsk, 'ctrl+shift', 'nothing was saved')
  assert.ok(container.querySelector('[aria-label^="Recording the shortcut"]'), 'still recording')
})

test('the recorder says why other combinations are refused', async () => {
  const { recorder, click, keys } = await mount(ON)
  const row = recorder('Point and Ask')

  await click(within(row, 'Change'))
  const field = row.querySelector('button[aria-label^="Recording"]') as unknown as Element
  const propose = async (steps: [string, string, string][]) => {
    for (const [key, code, held] of steps) await keys(field, 'keydown', key, code, held)
    await keys(field, 'keyup', 'Shift', 'ShiftLeft', '')

    return row.querySelector('[role="alert"]')?.textContent
  }

  assert.equal(
    await propose([['Shift', 'ShiftLeft', 'shift']]),
    'Use at least two modifiers, or one modifier and a key.',
  )
  assert.equal(
    await propose([
      ['Meta', 'MetaLeft', 'mod'],
      [' ', 'Space', 'mod'],
    ]),
    'macOS already uses that combination.',
  )
  assert.equal(
    await propose([
      ['Control', 'ControlLeft', 'ctrl'],
      ['Shift', 'ShiftLeft', 'ctrl shift'],
      [' ', 'Space', 'ctrl shift'],
    ]),
    'Already in use by “Open Skyberga”.',
  )
  assert.equal(within(row, 'Save')?.disabled, true)
})

test('an accepted combination is saved only by Save, and Esc cancels', async () => {
  const { recorder, click, keys, bridge, container } = await mount(ON)
  const row = recorder('Point and Ask')
  const record = async () => {
    await click(within(row, 'Change'))
    const field = row.querySelector('button[aria-label^="Recording"]') as unknown as Element

    await keys(field, 'keydown', 'Meta', 'MetaLeft', 'mod')
    await keys(field, 'keydown', 'Shift', 'ShiftLeft', 'shift mod')
    await keys(field, 'keyup', 'Meta', 'MetaLeft', '')

    return field
  }
  const field = await record()

  assert.equal(row.querySelector('[role="alert"]'), null)
  assert.equal(bridge.current().shortcuts.pointAndAsk, 'ctrl+shift', 'proposing saves nothing')
  await keys(field, 'keydown', 'Escape', 'Escape', '')
  assert.equal(container.querySelector('[aria-label^="Recording"]'), null)
  assert.equal(bridge.current().shortcuts.pointAndAsk, 'ctrl+shift')
  await record()
  await click(within(row, 'Save'))
  assert.equal(bridge.current().shortcuts.pointAndAsk, 'shift+mod')
  assert.ok(row.querySelector('[aria-label="Shortcut for Point and Ask: ⇧⌘"]'))
})

test('the apps that ship protected are read-only: no switch, no remove, a padlock each', async () => {
  const { container, button, click } = await mount(ON)
  const list = container.querySelector('ul[aria-label="Always protected"]')

  assert.equal(list?.querySelectorAll('li').length, 6)
  assert.equal(list?.querySelectorAll('button, [role="switch"], input').length, 0)
  assert.equal(
    list?.querySelectorAll('[aria-label="Always protected, cannot be removed"]').length,
    6,
  )
  assert.match(container.textContent, /They come with Mexerica and cannot be removed\./)
  assert.match(container.textContent, /It also applies to any password field, in any app\./)
  await click(button(`See all ${String(SAMPLE_MANDATORY_APPS.length)} apps`))
  assert.equal(list?.querySelectorAll('li').length, SAMPLE_MANDATORY_APPS.length)
  assert.equal(list?.querySelectorAll('button').length, 0)
})

test('the person adds apps of their own, removes them, and can undo', async () => {
  const picks = [
    { bundleId: 'com.banco.app', name: 'Banco' },
    { bundleId: 'com.banco.app', name: 'Banco' },
  ]
  const { container, button, click, bridge } = await mount(ON, {
    pickApp: () => Promise.resolve(picks.shift() ?? null),
  })
  const mine = () =>
    [...container.querySelectorAll('ul[aria-label="Protected by you"] li')].map(
      (li) => li.textContent,
    )

  assert.match(container.textContent, /You have not added any app yet\./)
  await click(button('Add app'))
  assert.deepEqual(mine(), ['Banco'])
  assert.deepEqual(bridge.current().userApps, [{ bundleId: 'com.banco.app', name: 'Banco' }])
  await click(button('Add app'))
  assert.match(container.textContent, /Banco is already on your list\./)
  assert.equal(bridge.current().userApps.length, 1)
  await click(button('Remove Banco'))
  assert.deepEqual(bridge.current().userApps, [])
  assert.match(container.textContent, /Banco is no longer protected by you\./)
  await click(button('Undo'))
  assert.deepEqual(mine(), ['Banco'])
  await click(button('Add app'))
  assert.equal(bridge.current().userApps.length, 1, 'a cancelled picker changes nothing')
})

test('the person’s list can never touch an app that is always protected', async () => {
  const locked = SAMPLE_MANDATORY_APPS[0]
  const { container, button, click, bridge } = await mount(ON, {
    pickApp: () => Promise.resolve(locked),
  })

  await click(button('Add app'))
  assert.match(container.textContent, new RegExp(`${locked.name} is already always protected\\.`))
  assert.deepEqual(bridge.current().userApps, [])
  assert.equal(button(`Remove ${locked.name}`), undefined)
  assert.equal(bridge.current().mandatoryApps.length, SAMPLE_MANDATORY_APPS.length)
})

test('consent is never one click: turning it on asks again, with the example in view', async () => {
  const { container, toggle, button, click, bridge } = await mount({ enabled: true })
  const consent = () => toggle('Send screen labels to Jev')

  assert.equal(
    container.querySelector('[role="radiogroup"]')?.hasAttribute('aria-disabled'),
    false,
    'a source can be chosen before consent: choosing one sends nothing',
  )
  assert.match(container.textContent, /Only filtered screen labels go to Mexerica Cloud\./)
  await click(consent())
  assert.equal(bridge.current().decision.consent, false, 'the switch alone grants nothing')
  assert.match(container.textContent, /Allow sending screen labels to Jev\?/)
  assert.match(container.textContent, /Button “Send to ▮▮▮▮”/)
  await click(button('Not now'))
  assert.equal(bridge.current().decision.consent, false)
  assert.equal(consent().getAttribute('aria-checked'), 'false')
  await click(consent())
  await click(button('Allow'))
  assert.equal(bridge.current().decision.consent, true)
  assert.equal(consent().getAttribute('aria-checked'), 'true')
  assert.equal(container.querySelector('[role="radiogroup"]')?.hasAttribute('aria-disabled'), false)
  // Off again takes one click and no question.
  await click(consent())
  assert.equal(bridge.current().decision.consent, false)
})

test('the consent given under one source carries to the other, unchanged', async () => {
  const { radio, toggle, click, bridge } = await mount(ON)

  await click(radio('TypeSafe'))
  assert.deepEqual(bridge.current().decision, {
    source: 'byok',
    consent: true,
    availability: 'missing_key',
  })
  assert.equal(toggle('Send screen labels to Jev').getAttribute('aria-checked'), 'true')
  assert.equal(
    [...dom.document.querySelectorAll('[role="switch"][aria-label="Send screen labels to Jev"]')]
      .length,
    1,
    'one consent for every source',
  )
})

test('choosing the own key without one says so; Mexerica Cloud does not step in', async () => {
  const tested: string[] = []
  const { container, radio, button, click, bridge } = await mount(ON, {
    testConnection: (source) => {
      tested.push(source)

      return Promise.resolve({ ok: true, latencyMs: 1 })
    },
  })

  assert.equal(radio('Mexerica Cloud').getAttribute('aria-checked'), 'true')
  await click(radio('TypeSafe'))
  assert.equal(radio('TypeSafe').getAttribute('aria-checked'), 'true')
  assert.equal(radio('Mexerica Cloud').getAttribute('aria-checked'), 'false')
  assert.match(
    container.textContent,
    /The key is missing\. Until then Skyberga decides only with what this Mac resolves\./,
  )
  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'missing',
  )
  assert.equal(button('Test connection')?.disabled, true)
  assert.equal(bridge.current().decision.source, 'byok')
  assert.deepEqual(tested, [], 'nothing was called, least of all the other source')
  assert.match(container.textContent, /TYPESAFE_API_KEY/)
  assert.match(container.textContent, /macOS Keychain/)
})

/** Counts every call that reaches the bridge's connection test, whoever made it. */
function watchTests(bridge: ReturnType<typeof createMemorySettingsBridge>) {
  const tested: string[] = []
  const real = bridge.testConnection

  bridge.testConnection = (source) => {
    tested.push(source)

    return real(source)
  }

  return tested
}

// Regression (B.1 item 1): the whole key used to sit in React state and in the serialized page.
test('the key is typed in a window of main: this page has no field for it and never holds it', async () => {
  // Main's side of the window. The key lives here and in the Keychain, and nowhere else.
  const keychain: string[] = []
  const prompt: { close?: (how: 'saved' | 'cancelled') => void; args: number[] } = { args: [] }
  const { container, all, radio, button, click, bridge } = await mount(ON, {
    keyPrompt: () =>
      new Promise((resolve) => {
        prompt.close = (how) => {
          if (how === 'saved') keychain.push(SECRET)
          resolve(how)
        }
      }),
  })
  const tested = watchTests(bridge)
  const open = bridge.openKeyPrompt
  const pieces = [SECRET, SECRET.slice(0, 4), SECRET.slice(-4), SECRET.slice(8, 14)]
  /** Anything a key could be typed or pasted into. Base UI's hidden radio inputs are not. */
  const fields = () =>
    all('input:not([role="searchbox"]), textarea, [contenteditable]').filter(
      (field) => !['radio', 'checkbox', 'hidden'].includes(field.getAttribute('type') ?? 'text'),
    )
  const clean = (when: string) => {
    for (const piece of pieces)
      assert.ok(!dom.document.documentElement.outerHTML.includes(piece), `"${piece}" ${when}`)
    for (const field of dom.document.querySelectorAll('input, textarea'))
      for (const piece of pieces)
        assert.ok(!(field as unknown as HTMLInputElement).value.includes(piece), when)
    assert.doesNotMatch(container.textContent, /•{2,}|\*{3,}/, 'not even a masked shape of it')
  }

  bridge.openKeyPrompt = (...args: unknown[]) => {
    prompt.args.push(args.length)

    return open()
  }
  await click(radio('TypeSafe'))
  // Nowhere to type or paste a key: no password field, no text field, nothing editable.
  assert.deepEqual(fields(), [])
  assert.equal('saveKey' in bridge, false, 'the bridge has no method that carries a key')
  await click(button('Add key'))
  assert.deepEqual(prompt.args, [0], 'the page asks for the window and hands over nothing')
  assert.equal(button('Add key')?.disabled, true, 'one window at a time')
  assert.ok(
    all('[role="status"]').some(
      (note) => note.textContent === 'Type the key in the Mexerica window that opened.',
    ),
  )
  assert.deepEqual(fields(), [])
  clean('while the window is open')
  // The person types the key in main's window and saves it there.
  await act(async () => {
    prompt.close?.('saved')
    await settle()
  })
  assert.deepEqual(keychain, [SECRET], 'main has the key')
  clean('after saving')
  assert.ok(!JSON.stringify(bridge.current()).includes(SECRET.slice(-4)))
  assert.equal(bridge.current().keySaved, true)
  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'saved',
  )
  assert.match(container.textContent, /Saved in the macOS Keychain\. It is never shown again\./)
  assert.deepEqual(tested, [], 'saving a key calls no source')
  // Replace asks for the window again; a cancelled window changes nothing.
  await click(button('Replace'))
  await act(async () => {
    prompt.close?.('cancelled')
    await settle()
  })
  assert.deepEqual(prompt.args, [0, 0])
  assert.deepEqual(keychain, [SECRET])
  assert.equal(bridge.current().keySaved, true)
  assert.equal(button('Replace')?.disabled, false)
  clean('after a cancelled window')
})

// Regression (B.1 item 6): saving a key used to call testConnection('byok') without consent.
test('no source is called without consent: not after saving a key, not by the test button', async () => {
  const { container, button, click, bridge } = await mount({
    enabled: true,
    decision: { source: 'byok', consent: false, availability: 'missing_key' },
  })
  const tested = watchTests(bridge)

  await click(button('Add key'))
  assert.equal(bridge.current().keySaved, true, 'the key is saved in the Keychain all the same')
  assert.deepEqual(tested, [], 'saving the key tested nothing')
  const testButton = button('Test connection') as HTMLButtonElement

  assert.equal(testButton.disabled, true)
  await click(testButton)
  assert.deepEqual(tested, [])
  assert.equal(container.querySelector('[role="alert"]'), null)
  // The stand-in for main refuses as well, whoever calls it.
  assert.deepEqual(await bridge.testConnection('byok'), { ok: false, reason: 'consent_required' })
})

test('with consent, saving a key still tests nothing: the test is its own click', async () => {
  const { container, button, click, bridge } = await mount({
    enabled: true,
    decision: { source: 'byok', consent: true, availability: 'missing_key' },
  })
  const tested = watchTests(bridge)

  await click(button('Add key'))
  assert.deepEqual(tested, [])
  assert.doesNotMatch(container.textContent, /Connection working/)
  await click(button('Test connection'))
  assert.deepEqual(tested, ['byok'], 'one call, to the chosen source, by an explicit click')
  assert.match(container.textContent, /Connection working · answered in 0 ms/)
})

test('a test result speaks only for the source it was asked of', async () => {
  const answers: ((result: { ok: true; latencyMs: number }) => void)[] = []
  const { container, button, radio, click } = await mount(
    { ...ON, keySaved: true },
    { testConnection: () => new Promise((resolve) => answers.push(resolve)) },
  )

  await click(button('Test connection'))
  assert.equal(button('Testing…')?.disabled, true)
  await click(radio('TypeSafe'))
  assert.ok(button('Test connection'), 'the other source is not shown as being tested')
  // The answer for Mexerica Cloud arrives with TypeSafe key chosen: it is not shown as TypeSafe key's.
  await act(async () => {
    answers[0]?.({ ok: true, latencyMs: 40 })
    await settle()
  })
  assert.doesNotMatch(container.textContent, /Connection working/)
})

test('a failed test says why, with the code, and leaves the chosen source alone', async () => {
  const tested: string[] = []
  const { container, button, click, radio, bridge } = await mount(
    {
      ...ON,
      keySaved: true,
      decision: { source: 'byok', consent: true, availability: 'available' },
    },
    {
      testConnection: (source) => {
        tested.push(source)

        return Promise.resolve({ ok: false, reason: 'invalid_key', status: 401 })
      },
    },
  )

  await click(button('Test connection'))
  assert.equal(container.querySelector('[role="alert"]')?.textContent, 'Key refused · 401')
  assert.deepEqual(tested, ['byok'], 'only the chosen source was called')
  assert.equal(bridge.current().decision.source, 'byok')
  assert.equal(radio('TypeSafe').getAttribute('aria-checked'), 'true')
  assert.equal(radio('Mexerica Cloud').getAttribute('aria-checked'), 'false')
})

test('the warning about no silent switching is always there, whatever the source', async () => {
  for (const source of ['cloud', 'byok'] as const) {
    const { container } = await mount({
      enabled: true,
      keySaved: true,
      decision: { source, consent: true, availability: 'available' },
    })
    const note = container.querySelector('[role="note"]')

    assert.match(note?.textContent ?? '', /^No silent switching\. If the chosen source fails/)
    assert.match(note?.textContent ?? '', /It never uses another source on its own\.$/)
  }
})

test('Mexerica Cloud shows this month’s spend against its limit', async () => {
  const { container } = await mount({
    ...ON,
    cloudSpend: { spentCents: 340, capCents: 2000, currency: 'BRL' },
  })
  const bar = container.querySelector('[role="progressbar"]')

  assert.equal(bar?.getAttribute('aria-valuenow'), '17')
  assert.match(bar?.getAttribute('aria-valuetext') ?? '', /3\.40 of R\$\s?20\.00 this month/)
})

test('a setting that fails to save is said, and the page keeps what main last answered', async () => {
  const { bridge, container, toggle, click } = await mount(ON)

  bridge.update = () => Promise.reject(new Error('offline'))
  await click(toggle('Allow the modes that act'))
  assert.equal(
    container.querySelector('[role="alert"]')?.textContent,
    'I could not save that. Nothing changed.',
  )
  assert.equal(toggle('Allow the modes that act').getAttribute('aria-checked'), 'false')
})

// ---- Contract 1.2: OpenRouter is the third source, with a key and a model of its own.
const OPENROUTER_ON = {
  enabled: true,
  openrouterKeySaved: true,
  decision: {
    source: 'openrouter',
    model: JEV_MODELS.openrouter,
    consent: true,
    availability: 'available',
  },
} as const
const direct = (source: 'gemini' | 'openai') =>
  ({
    enabled: true,
    [`${source}KeySaved`]: true,
    decision: { source, model: JEV_MODELS[source], consent: true, availability: 'available' },
  }) as Initial
const GEMINI_ON = direct('gemini')
const OPENAI_ON = direct('openai')
const SOURCE_TITLES = {
  cloud: 'Mexerica Cloud',
  byok: 'TypeSafe',
  openrouter: 'OpenRouter',
  gemini: 'Gemini Decisions',
  openai: 'OpenAI Decisions',
}

test('the five sources are one radio group, in the contract’s order, each named', async () => {
  const { all } = await mount(ON)
  const options = all('[data-jev-source]')

  assert.deepEqual(
    options.map((option) => option.getAttribute('data-jev-source')),
    [...JEV_SOURCES],
  )
  assert.deepEqual(
    options.map((option) => option.getAttribute('role')),
    ['radio', 'radio', 'radio', 'radio', 'radio'],
  )
  assert.equal(options.filter((o) => o.getAttribute('aria-checked') === 'true').length, 1)
  assert.ok(
    options.every(
      (o) => o.closest('[role="radiogroup"]')?.getAttribute('aria-label') === 'Jev source',
    ),
  )
  assert.equal(SKY_PT_BR.TypeSafe, 'TypeSafe')
  assert.equal(SKY_PT_BR['In use now'], 'Em uso agora')
})

test('choosing OpenRouter asks main for that source and shows its key and its model', async () => {
  const tested: string[] = []
  const { container, radio, button, click, bridge } = await mount(ON, {
    testConnection: (source) => {
      tested.push(source)

      return Promise.resolve({ ok: true, latencyMs: 1 })
    },
  })

  assert.equal(container.querySelector('[data-jev-key]'), null, 'Mexerica Cloud has no key here')
  await click(radio('OpenRouter'))
  assert.deepEqual(bridge.current().decision, {
    source: 'openrouter',
    model: 'typesafe/jev-1.14',
    consent: true,
    availability: 'missing_key',
  })
  assert.equal(radio('OpenRouter').getAttribute('aria-checked'), 'true')
  const box = container.querySelector('[data-jev-key]')

  assert.equal(box?.getAttribute('data-jev-key'), 'openrouter')
  assert.match(box?.textContent ?? '', /^OpenRouter keyNo key saved\./)
  assert.match(box?.textContent ?? '', /Model typesafe\/jev-1\.14/)
  assert.doesNotMatch(box?.textContent ?? '', /TYPESAFE_API_KEY|jev-1\.16\.0/)
  assert.ok(button('Add the OpenRouter key'))
  assert.equal(button('Add the TypeSafe key'), undefined)
  assert.equal(button('Test connection')?.disabled, true)
  assert.match(
    container.textContent,
    /You chose OpenRouter, but no key is saved\. No other source steps in\./,
  )
  assert.deepEqual(tested, [], 'nothing was called, least of all another source')
  // The TypeSafe key keeps its own model and its own name.
  await click(radio('TypeSafe'))
  assert.match(
    container.querySelector('[data-jev-key="byok"]')?.textContent ?? '',
    /^TypeSafe key[^]*Model jev-1\.16\.0TYPESAFE_API_KEY/,
  )
})

test('the key of one source is never the key of the other', async () => {
  // A TypeSafe key is saved. OpenRouter still has none, said or unsaid by main.
  for (const openrouterKeySaved of [undefined, false]) {
    const { container, radio, click, button } = await mount({
      ...ON,
      keySaved: true,
      ...(openrouterKeySaved === undefined ? {} : { openrouterKeySaved }),
    })

    await click(radio('OpenRouter'))
    assert.equal(
      container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
      'missing',
      `openrouterKeySaved: ${String(openrouterKeySaved)}`,
    )
    assert.equal(button('Test connection')?.disabled, true)
    assert.equal(container.querySelector('[data-jev-option]')?.textContent, 'Chosen, not in use')
    assert.ok(button('Add the OpenRouter key'), 'and it can still be added')
  }
  // And the other way round.
  const { container, radio, click } = await mount({ ...OPENROUTER_ON, keySaved: false })

  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'saved',
  )
  await click(radio('TypeSafe'))
  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'missing',
  )
})

test('the OpenRouter key is typed in main’s window, asked for by name; this page never holds it', async () => {
  const keychain: Record<string, string> = {}
  const windows: string[] = []
  const prompt: { close?: (how: 'saved' | 'cancelled') => void } = {}
  const { container, all, radio, button, click, bridge } = await mount(
    { ...ON, keySaved: true },
    {
      keyPrompt: (source) =>
        new Promise((resolve) => {
          windows.push(source)
          prompt.close = (how) => {
            if (how === 'saved') keychain[source] = SECRET
            resolve(how)
          }
        }),
    },
  )
  const tested = watchTests(bridge)
  const open = bridge.openKeyPrompt
  const args: unknown[][] = []
  const pieces = [SECRET, SECRET.slice(0, 4), SECRET.slice(-4), SECRET.slice(8, 14)]
  const fields = () =>
    all('input:not([role="searchbox"]), textarea, [contenteditable]').filter(
      (field) => !['radio', 'checkbox', 'hidden'].includes(field.getAttribute('type') ?? 'text'),
    )
  const clean = (when: string) => {
    for (const piece of pieces)
      assert.ok(!dom.document.documentElement.outerHTML.includes(piece), `"${piece}" ${when}`)
    assert.doesNotMatch(container.textContent, /•{2,}|\*{3,}|sk-or-/, 'not even a shape of it')
    assert.deepEqual(fields(), [], `nowhere to type a key ${when}`)
  }

  bridge.openKeyPrompt = (...given) => {
    args.push(given)

    return open(...given)
  }
  await click(radio('OpenRouter'))
  clean('before the window')
  await click(button('Add the OpenRouter key'))
  assert.deepEqual(args, [['openrouter']], 'the window is asked for OpenRouter, by name')
  assert.deepEqual(windows, ['openrouter'])
  assert.equal(button('Add the OpenRouter key')?.disabled, true, 'one window at a time')
  clean('while the window is open')
  await act(async () => {
    prompt.close?.('saved')
    await settle()
  })
  assert.deepEqual(keychain, { openrouter: SECRET }, 'main has it, under OpenRouter only')
  clean('after saving')
  assert.equal(bridge.current().openrouterKeySaved, true)
  assert.ok(!JSON.stringify(bridge.current()).includes(SECRET.slice(-4)))
  assert.equal(
    container.querySelector('[data-key-status]')?.getAttribute('data-key-status'),
    'saved',
  )
  assert.deepEqual(tested, [], 'saving a key calls no source')
  // Replace asks for the same window; a cancelled one changes nothing.
  await click(button('Replace the OpenRouter key'))
  await act(async () => {
    prompt.close?.('cancelled')
    await settle()
  })
  assert.deepEqual(args, [['openrouter'], ['openrouter']])
  assert.equal(bridge.current().openrouterKeySaved, true)
  // The TypeSafe window is still asked for with nothing, as it always was.
  await click(radio('TypeSafe'))
  await click(button('Replace the TypeSafe key'))
  assert.deepEqual(args.at(-1), [])
  assert.deepEqual(windows, ['openrouter', 'openrouter', 'byok'])
})

/** Each of the three options with the mark it carries, if any. */
const marks = (container: HTMLElement) =>
  [...container.querySelectorAll('[data-jev-source]')].map((option) => [
    option.getAttribute('data-jev-source'),
    option.querySelector('[data-jev-option]')?.getAttribute('data-jev-option') ?? null,
  ])

test('“In use now” is on the chosen source only, and only while it is really deciding', async () => {
  const working = {
    cloud: ON,
    byok: {
      enabled: true,
      keySaved: true,
      decision: { source: 'byok', consent: true, availability: 'available' },
    },
    openrouter: OPENROUTER_ON,
    gemini: GEMINI_ON,
    openai: OPENAI_ON,
  } as const

  for (const source of JEV_SOURCES) {
    const { container } = await mount(working[source])

    assert.deepEqual(
      marks(container as unknown as HTMLElement),
      JEV_SOURCES.map((each) => [each, each === source ? 'in-use' : null]),
      source,
    )
    assert.equal(container.querySelector('[data-jev-option]')?.textContent, 'In use now')
    assert.match(
      container.textContent,
      new RegExp(`In use now: ${source === 'byok' ? 'TypeSafe key' : SOURCE_TITLES[source]}`),
    )
    // Each way the chosen source can be out: it is said, and no other source lights up.
    for (const availability of [
      'missing_key',
      'invalid_key',
      'budget_exhausted',
      'offline',
    ] as const) {
      const out = await mount({
        ...working[source],
        decision: { ...working[source].decision, availability },
      } as Initial)

      assert.deepEqual(
        marks(out.container as unknown as HTMLElement),
        JEV_SOURCES.map((each) => [each, each === source ? 'not-in-use' : null]),
        `${source} ${availability}`,
      )
      assert.match(out.container.textContent, /In use now: only this Mac/)
      assert.match(out.container.textContent, /No other source steps in\./)
      assert.doesNotMatch(
        out.container.textContent,
        /In use now: (Mexerica|TypeSafe|OpenRouter|Gemini|OpenAI)/,
      )
    }
    // Without consent nothing is in use, whatever was chosen.
    const quiet = await mount({
      ...working[source],
      decision: { ...working[source].decision, consent: false },
    } as Initial)

    assert.equal(
      quiet.container.querySelector('[data-jev-option]')?.getAttribute('data-jev-option'),
      'not-in-use',
    )
  }
})

test('a test of OpenRouter calls OpenRouter only, with consent, and names the model that answered', async () => {
  const tested: string[] = []
  const { container, button, click } = await mount(OPENROUTER_ON, {
    testConnection: (source) => {
      tested.push(source)

      return Promise.resolve({ ok: true, latencyMs: 41.6, model: JEV_MODELS.openrouter })
    },
  })

  assert.deepEqual(tested, [], 'opening the page tests nothing')
  await click(button('Test connection'))
  assert.deepEqual(tested, ['openrouter'])
  assert.match(
    container.querySelector('p[role="status"].text-status-success')?.textContent ?? '',
    /^Connection working · typesafe\/jev-1\.14 answered in 42 ms$/,
  )
  // Without consent the button is off and main is not asked.
  const off = await mount({
    ...OPENROUTER_ON,
    decision: { ...OPENROUTER_ON.decision, consent: false },
  })
  const calls = watchTests(off.bridge)

  assert.equal(off.button('Test connection')?.disabled, true)
  off.button('Test connection')?.removeAttribute('disabled')
  await off.click(off.button('Test connection'))
  assert.deepEqual(calls, [])
  assert.doesNotMatch(off.container.textContent, /Connection working/)
})

test('a result of one source is never shown under another of the three', async () => {
  const answers: Record<string, (value: { ok: true; latencyMs: number }) => void> = {}
  const { container, radio, button, click } = await mount(
    { ...OPENROUTER_ON, keySaved: true },
    {
      testConnection: (source) =>
        new Promise((resolve) => {
          answers[source] = resolve
        }),
    },
  )

  await click(button('Test connection'))
  await click(radio('TypeSafe'))
  await act(async () => {
    answers.openrouter?.({ ok: true, latencyMs: 7 })
    await settle()
  })
  assert.doesNotMatch(
    container.textContent,
    /Connection working/,
    'OpenRouter’s answer, not TypeSafe’s',
  )
  await click(radio('Mexerica Cloud'))
  assert.doesNotMatch(container.textContent, /Connection working/)
  await click(radio('OpenRouter'))
  assert.doesNotMatch(
    container.textContent,
    /Connection working/,
    'nor kept for when it is chosen again',
  )
})

test('under StrictMode OpenRouter is chosen once, its window opens once and a test is one call', async () => {
  const bridge = createMemorySettingsBridge({ ...ON, openrouterKeySaved: true })
  const asked: unknown[] = []
  const tested = watchTests(bridge)
  const real = { update: bridge.update, open: bridge.openKeyPrompt }
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  const press = (element: Element | null | undefined) =>
    act(async () => {
      ;(element as unknown as HTMLElement | undefined)?.click()
      await settle()
    })

  bridge.update = (patch) => {
    asked.push(patch)

    return real.update(patch)
  }
  bridge.openKeyPrompt = (...args) => {
    asked.push(['window', ...args])

    return real.open(...args)
  }
  dom.document.body.append(container)
  mounted.push(root)
  await act(async () => {
    root.render(createElement(StrictMode, null, createElement(SkybergaSettings, { bridge })))
    await settle()
  })
  await press(container.querySelector('[data-jev-source="openrouter"]'))
  await press(within(container as unknown as Element, 'Replace the OpenRouter key'))
  await press(within(container as unknown as Element, 'Test connection'))
  assert.deepEqual(asked, [{ source: 'openrouter' }, ['window', 'openrouter']])
  assert.deepEqual(tested, ['openrouter'])
  assert.equal(
    container.querySelector('[data-jev-option]')?.getAttribute('data-jev-option'),
    'in-use',
  )
  assert.match(container.textContent, /Connection working/)
})

test('OpenRouter model selection clears a previous probe, persists and never exposes the Gemini id', async () => {
  const gemini = 'google/gemini-decision-2'
  let tested = 0
  const { container, bridge, button, click, radio } = await mount(OPENROUTER_ON, {
    testConnection: async () => ({
      ok: true,
      latencyMs: 42,
      model: ++tested === 1 ? JEV_MODELS.openrouter : gemini,
    }),
  })

  assert.equal(button('Jev (TypeSafe)')?.getAttribute('aria-pressed'), 'true')
  await click(button('Test connection'))
  assert.match(container.textContent, /Connection working/)
  await click(button('Gemini Decision 2'))
  assert.equal(bridge.current().openrouterModel, gemini)
  assert.equal(bridge.current().decision.model, gemini)
  assert.equal(button('Gemini Decision 2')?.getAttribute('aria-pressed'), 'true')
  assert.doesNotMatch(container.textContent, /Connection working/)
  assert.equal(tested, 1)
  await click(button('Test connection'))
  assert.match(container.textContent, /Connection working · Gemini Decision 2 answered/)
  assert.doesNotMatch(container.innerHTML, /gemini-decision|typesafe\/jev/)
  await click(radio('Mexerica Cloud'))
  assert.equal(button('Gemini Decision 2'), undefined)
  await click(radio('OpenRouter'))
  assert.equal(button('Gemini Decision 2')?.getAttribute('aria-pressed'), 'true')
  const off = await mount({ ...OPENROUTER_ON, enabled: false })

  assert.equal(off.button('Gemini Decision 2')?.disabled, true)
})

test('a late probe cannot reappear after changing OpenRouter models and switching back', async () => {
  let finish!: (value: { ok: true; latencyMs: number; model: typeof JEV_MODELS.openrouter }) => void
  const { container, button, click } = await mount(OPENROUTER_ON, {
    testConnection: () =>
      new Promise((resolve) => {
        finish = resolve
      }),
  })

  await click(button('Test connection'))
  await click(button('Gemini Decision 2'))
  await click(button('Jev (TypeSafe)'))
  await act(async () => {
    finish({ ok: true, latencyMs: 42, model: JEV_MODELS.openrouter })
    await settle()
  })
  assert.doesNotMatch(container.textContent, /Connection working|Testing…/)
})
