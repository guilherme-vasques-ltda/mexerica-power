// Settings 1.3: Gemini Decisions and OpenAI Decisions beside the other three sources, the key
// Mexerica already holds (used only when asked), and the subscription sign-in that has no API.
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
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { JEV_MODELS, JEV_SOURCES } = await import('../../../../../packages/skyberga/src/v1.3.ts')
const { SKY_PT_BR } = await import('./copy.ts')
const { DECISION_PROVIDERS_LOCALES, DECISION_PROVIDERS_PT_BR } =
  await import('./copy.decision-providers.ts')
const { createRoot } = await import('react-dom/client')

type Initial = Parameters<typeof createMemorySettingsBridge>[0]
type Options = Parameters<typeof createMemorySettingsBridge>[1]
type Direct = 'gemini' | 'openai'

const SECRET = 'AIzaSy-9f8e7d6c5b4a3f2e-sk-proj'
const DIRECT = ['gemini', 'openai'] as const
const OTHER = { gemini: 'openai', openai: 'gemini' } as const
const TITLE = { gemini: 'Gemini Decisions', openai: 'OpenAI Decisions' } as const
const KEY = { gemini: 'Gemini', openai: 'OpenAI' } as const
const ON = {
  enabled: true,
  decision: { source: 'cloud', consent: true, availability: 'available' },
} as const
/** The source chosen with consent, and whatever main says about its keys. */
const chosen = (source: Direct, keys: Record<string, boolean> = {}, consent = true) =>
  ({
    enabled: true,
    ...keys,
    decision: {
      source,
      model: JEV_MODELS[source],
      consent,
      availability: Object.values(keys).some(Boolean) ? 'available' : 'missing_key',
    },
  }) as Initial
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

const settle = async () => {
  for (let turn = 0; turn < 8; turn++) await Promise.resolve()
}

/** What main was asked, in order: each settings change, each key window, each test. */
function record(bridge: ReturnType<typeof createMemorySettingsBridge>) {
  const asked: unknown[] = []
  const real = { update: bridge.update, open: bridge.openKeyPrompt, test: bridge.testConnection }

  bridge.update = (patch) => {
    asked.push(patch)

    return real.update(patch)
  }
  bridge.openKeyPrompt = (...args) => {
    asked.push(['window', ...args])

    return real.open(...args)
  }
  bridge.testConnection = (source) => {
    asked.push(['test', source])

    return real.test(source)
  }

  return asked
}

async function mount(initial: Initial = {}, options: Options = {}, strict = false) {
  const bridge = createMemorySettingsBridge(initial, options)
  const asked = record(bridge)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const page = createElement(SkybergaSettings, { bridge })

  mounted.push(root)
  await act(async () => {
    root.render(strict ? createElement(StrictMode, null, page) : page)
    await settle()
  })
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const one = (selector: string) => container.querySelector(selector)
  const button = (name: string) =>
    all('button').find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined
  const option = (source: string) =>
    one(`[data-jev-source="${source}"]`) as unknown as HTMLElement | null
  const click = (element: HTMLElement | null | undefined) =>
    act(async () => {
      element?.click()
      await settle()
    })
  /** Each option with the mark it carries, if any. */
  const marks = () =>
    all('[data-jev-source]').map((each) => [
      each.getAttribute('data-jev-source'),
      each.querySelector('[data-jev-option]')?.getAttribute('data-jev-option') ?? null,
    ])
  /** Anything a key could be typed or pasted into. Base UI's hidden radio inputs are not. */
  const fields = () =>
    all('input:not([role="searchbox"]), textarea, [contenteditable]').filter(
      (field) => !['radio', 'checkbox', 'hidden'].includes(field.getAttribute('type') ?? 'text'),
    )
  const text = () => container.textContent

  return { bridge, asked, container, all, one, button, option, click, marks, fields, text }
}

test('Gemini Decisions and OpenAI Decisions are chosen by the person and show their own model', async () => {
  for (const source of DIRECT) {
    const { asked, option, click, one, text, bridge, marks } = await mount(ON)

    assert.equal(option(source)?.getAttribute('aria-checked'), 'false')
    assert.ok(option(source)?.textContent.startsWith(TITLE[source]))
    await click(option(source))
    assert.deepEqual(asked, [{ source }], 'one change, naming the source and nothing else')
    assert.equal(bridge.current().decision.source, source)
    assert.equal(option(source)?.getAttribute('aria-checked'), 'true')
    // Its own key box, with its own model, and no box of any other source.
    assert.equal(one('[data-jev-key]')?.getAttribute('data-jev-key'), source)
    assert.match(
      one('[data-jev-key]')?.textContent ?? '',
      new RegExp(`Model ${JEV_MODELS[source]}`),
    )
    assert.ok(!text().includes(JEV_MODELS[OTHER[source]]), 'the other model is not on the page')
    // Chosen without a key: said, and nothing is in use, least of all another source.
    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'missing')
    assert.deepEqual(
      marks(),
      JEV_SOURCES.map((each) => [each, each === source ? 'not-in-use' : null]),
    )
    assert.match(text(), /In use now: only this Mac/)
    assert.match(text(), /No other source steps in\./)
  }
})

test('Gemini says in plain words that it has a free tier and answers fast', async () => {
  const { option } = await mount(ON)

  assert.match(option('gemini')?.textContent ?? '', /It has a free tier and answers fast\./)
  assert.match(
    SKY_PT_BR[
      'Your Google AI Studio key. It has a free tier and answers fast. The key never reaches the Agents or the chat.'
    ],
    /Google AI Studio\. Tem uso gratuito e responde rápido\./,
  )
  assert.equal(SKY_PT_BR['Gemini Decisions'], 'Google Gemini')
  assert.equal(SKY_PT_BR['OpenAI Decisions'], 'OpenAI')
})

test('each key is typed in main’s window, asked for by name; the page has no field and never holds it', async () => {
  for (const source of DIRECT) {
    const keychain: Record<string, string> = {}
    const prompt: { close?: (how: 'saved' | 'cancelled') => void } = {}
    const { asked, button, click, fields, text, one, bridge } = await mount(chosen(source), {
      keyPrompt: (of) =>
        new Promise((resolve) => {
          prompt.close = (how) => {
            if (how === 'saved') keychain[of] = SECRET
            resolve(how)
          }
        }),
    })
    const pieces = [SECRET, SECRET.slice(0, 6), SECRET.slice(-7), SECRET.slice(8, 14)]
    const clean = (when: string) => {
      for (const piece of pieces)
        assert.ok(!dom.document.documentElement.outerHTML.includes(piece), `"${piece}" ${when}`)
      assert.doesNotMatch(text(), /•{2,}|\*{3,}|AIza|sk-/, `not even a shape of it ${when}`)
      assert.deepEqual(fields(), [], `nowhere to type a key ${when}`)
    }

    clean('before the window')
    await click(button(`Add the ${KEY[source]} key`))
    assert.deepEqual(asked, [['window', source]], 'the window is asked for by name, with no key')
    assert.equal(button(`Add the ${KEY[source]} key`)?.disabled, true, 'one window at a time')
    clean('while the window is open')
    await act(async () => {
      prompt.close?.('saved')
      await settle()
    })
    assert.deepEqual(keychain, { [source]: SECRET }, 'main has it, under that source only')
    clean('after saving')
    assert.ok(!JSON.stringify(bridge.current()).includes(SECRET.slice(-7)))
    assert.equal(bridge.current()[`${source}KeySaved`], true)
    assert.notEqual(bridge.current()[`${OTHER[source]}KeySaved`], true, 'not the other’s key')
    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'saved')
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'in-use')
    assert.deepEqual(asked, [['window', source]], 'saving a key tests nothing')
    await click(button(`Replace the ${KEY[source]} key`))
    await act(async () => {
      prompt.close?.('cancelled')
      await settle()
    })
    assert.deepEqual(asked, [
      ['window', source],
      ['window', source],
    ])
    assert.equal(bridge.current()[`${source}KeySaved`], true)
    clean('after a cancelled window')
  }
})

test('a key of one source never counts for another of the five', async () => {
  // Every other key is saved, Mexerica holds the other provider's key too: still no key here.
  const others = {
    gemini: { keySaved: true, openrouterKeySaved: true, openaiKeySaved: true },
    openai: { keySaved: true, openrouterKeySaved: true, geminiKeySaved: true },
  } as const
  const found = {
    gemini: { openaiMexericaKeyAvailable: true, openaiReuseMexericaKey: true },
    openai: { geminiMexericaKeyAvailable: true, geminiReuseMexericaKey: true },
  } as const

  for (const source of DIRECT) {
    const { one, button, marks, all } = await mount({
      ...chosen(source),
      ...others[source],
      ...found[source],
    } as Initial)

    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'missing', source)
    assert.equal(one('[data-key-view]')?.getAttribute('data-key-view'), 'none')
    assert.equal(one('[data-mexerica-key]'), null, 'nothing offered from the other provider')
    assert.equal(button('Test connection')?.disabled, true)
    assert.deepEqual(
      marks(),
      JEV_SOURCES.map((each) => [each, each === source ? 'not-in-use' : null]),
    )
    assert.equal(all('[data-jev-option="in-use"]').length, 0)
  }
})

test('a key Mexerica already holds is offered, never used on its own', async () => {
  for (const source of DIRECT) {
    const found = { [`${source}MexericaKeyAvailable`]: true }
    const { asked, one, option, button, click, text, bridge } = await mount({ ...ON, ...found })

    // Said on the option before it is chosen. Finding the key selects nothing.
    assert.equal(
      option(source)?.querySelector('[data-jev-note]')?.getAttribute('data-jev-note'),
      'mexerica_key',
    )
    assert.equal(option(OTHER[source])?.querySelector('[data-jev-note]'), null)
    assert.equal(bridge.current().decision.source, 'cloud')
    await click(option(source))
    assert.deepEqual(asked, [{ source }])
    // Chosen, and still not used: the key is offered, with a button.
    assert.equal(one('[data-mexerica-key]')?.getAttribute('data-mexerica-key'), 'offered')
    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'missing')
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'not-in-use')
    assert.match(text(), /In use now: only this Mac/)
    assert.equal(button('Test connection')?.disabled, true)
    await click(button('Use the key already saved in Mexerica'))
    assert.deepEqual(asked, [{ source }, { [`${source}ReuseMexericaKey`]: true }])
    assert.equal(one('[data-mexerica-key]')?.getAttribute('data-mexerica-key'), 'reusing')
    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'mexerica')
    assert.match(text(), /Using the key already saved in Mexerica\./)
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'in-use')
    assert.match(text(), new RegExp(`In use now: ${TITLE[source]}`))
    // While Mexerica's key is the one asked for, there is no second way in beside it.
    assert.equal(button(`Add the ${KEY[source]} key`), undefined)
    assert.equal(button('Test connection')?.disabled, false)
    await click(button('Stop using the key saved in Mexerica'))
    assert.deepEqual(asked.at(-1), { [`${source}ReuseMexericaKey`]: false })
    assert.equal(one('[data-mexerica-key]')?.getAttribute('data-mexerica-key'), 'offered')
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'not-in-use')
    assert.equal(asked.length, 3, 'three clicks, three requests, no test and no window')
  }
  assert.equal(SKY_PT_BR['Use the key already saved in Mexerica'], 'Usar a chave já salva')
})

test('Mexerica’s key is asked for only with the permission given', async () => {
  for (const source of DIRECT) {
    const found = { [`${source}MexericaKeyAvailable`]: true }
    const off = await mount(chosen(source, found, false))
    const use = off.button('Use the key already saved in Mexerica')

    assert.equal(use?.disabled, true)
    assert.match(off.text(), /Give the permission below first\./)
    // Even a click that got past the disabled button asks main for nothing it would accept.
    use?.removeAttribute('disabled')
    await off.click(use)
    assert.notEqual(off.bridge.current()[`${source}ReuseMexericaKey`], true)
    assert.equal(off.one('[data-jev-option]')?.getAttribute('data-jev-option'), 'not-in-use')

    // Asked for earlier, permission withdrawn since: the request stands and the key rests.
    const rest = await mount(
      chosen(source, { ...found, [`${source}ReuseMexericaKey`]: true }, false),
    )

    assert.equal(rest.one('[data-mexerica-key]')?.getAttribute('data-mexerica-key'), 'reusing')
    assert.match(rest.text(), /It is used only while the permission below is on\./)
    assert.equal(rest.one('[data-jev-option]')?.getAttribute('data-jev-option'), 'not-in-use')
    assert.equal(rest.button('Test connection')?.disabled, true)
    rest.button('Test connection')?.removeAttribute('disabled')
    await rest.click(rest.button('Test connection'))
    assert.deepEqual(rest.asked, [], 'no source is called without the permission')
  }
})

test('an own key comes first: Mexerica’s is offered only when Skyberga has none', async () => {
  for (const source of DIRECT) {
    const { one, option, button } = await mount(
      chosen(source, { [`${source}KeySaved`]: true, [`${source}MexericaKeyAvailable`]: true }),
    )

    assert.equal(one('[data-key-view]')?.getAttribute('data-key-view'), 'own')
    assert.equal(one('[data-mexerica-key]'), null)
    assert.equal(option(source)?.querySelector('[data-jev-note]'), null)
    assert.equal(button('Use the key already saved in Mexerica'), undefined)
    assert.ok(button(`Replace the ${KEY[source]} key`))
  }
})

test('when Mexerica’s key is gone, it is said and no other key takes its place', async () => {
  for (const source of DIRECT) {
    // Asked for, no longer there, and Skyberga's own key for that source is saved: not used.
    const { one, marks, text, button, asked, click } = await mount(
      chosen(source, { [`${source}ReuseMexericaKey`]: true, [`${source}KeySaved`]: true }),
    )

    assert.equal(one('[data-key-view]')?.getAttribute('data-key-view'), 'reuse_gone')
    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'missing')
    assert.match(
      text(),
      /The key saved in Mexerica is no longer there\. No other key is used in its place\./,
    )
    assert.deepEqual(
      marks(),
      JEV_SOURCES.map((each) => [each, each === source ? 'not-in-use' : null]),
    )
    assert.match(text(), /No other source steps in\./)
    assert.equal(button('Test connection')?.disabled, true)
    // The way out is the person's: stop asking for it, and the own key is theirs to use.
    await click(button('Stop using the key saved in Mexerica'))
    assert.deepEqual(asked, [{ [`${source}ReuseMexericaKey`]: false }])
    assert.equal(one('[data-key-view]')?.getAttribute('data-key-view'), 'own')
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'in-use')
  }
})

test('a subscription sign-in has no API: said in one line, with the two honest ways out', async () => {
  const app = { gemini: 'Antigravity', openai: 'Codex' } as const

  for (const source of DIRECT) {
    const found = { [`${source}OAuthOnly`]: true }
    const { asked, one, option, button, click, bridge, text, fields } = await mount({
      ...ON,
      ...found,
    })
    const line = `The ${app[source]} subscription sign-in does not include the Decisions API.`

    // On the option, in one line, before it is chosen.
    assert.equal(option(source)?.querySelector('[data-jev-note]')?.textContent, line)
    assert.equal(option(OTHER[source])?.querySelector('[data-jev-note]'), null)
    assert.match(
      SKY_PT_BR[line as keyof typeof SKY_PT_BR],
      new RegExp(`^O login de assinatura do ${app[source]} não serve aqui\\.$`),
    )
    await click(option(source))
    assert.equal(one('[data-mexerica-key]')?.getAttribute('data-mexerica-key'), 'oauth_only')
    assert.equal(
      one('[data-mexerica-key] [role="note"]')?.textContent,
      `${line} Add a key of your own, or use Mexerica Cloud.`,
    )
    // The sign-in is never used as a key, and is never offered as one.
    assert.equal(button('Use the key already saved in Mexerica'), undefined)
    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'missing')
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'not-in-use')
    assert.deepEqual(fields(), [])
    // Way out one: a key of their own, typed in main's window.
    await click(button(`Add the ${KEY[source]} key`))
    assert.deepEqual(asked.at(-1), ['window', source])
    assert.equal(one('[data-mexerica-key]'), null, 'with an own key the notice is gone')
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'in-use')

    // Way out two: Mexerica Cloud, by the person's click and no sooner.
    const cloud = await mount({ ...chosen(source, found), ...found } as Initial)

    assert.equal(cloud.bridge.current().decision.source, source)
    await cloud.click(cloud.button('Use Mexerica Cloud'))
    assert.deepEqual(cloud.asked, [{ source: 'cloud' }])
    assert.equal(cloud.bridge.current().decision.source, 'cloud')
    assert.equal(cloud.option('cloud')?.getAttribute('aria-checked'), 'true')
    assert.equal(bridge.current().decision.source, source)
    assert.match(text(), new RegExp(`In use now: ${TITLE[source]}`))
  }
})

test('“In use now” is on the chosen one of the five, and on none when it cannot decide', async () => {
  for (const source of DIRECT) {
    const ready = chosen(source, { [`${source}KeySaved`]: true })
    const { marks, text } = await mount({ ...ready, keySaved: true, openrouterKeySaved: true })

    assert.deepEqual(
      marks(),
      JEV_SOURCES.map((each) => [each, each === source ? 'in-use' : null]),
    )
    assert.match(text(), new RegExp(`In use now: ${TITLE[source]}`))
    for (const availability of ['missing_key', 'invalid_key', 'offline'] as const) {
      const out = await mount({
        ...ready,
        keySaved: true,
        openrouterKeySaved: true,
        decision: { ...ready?.decision, availability },
      } as Initial)

      assert.deepEqual(
        out.marks(),
        JEV_SOURCES.map((each) => [each, each === source ? 'not-in-use' : null]),
        `${source} ${availability}`,
      )
      assert.match(out.text(), /In use now: only this Mac/)
      assert.doesNotMatch(out.text(), /In use now: (Mexerica|TypeSafe|OpenRouter|Gemini|OpenAI)/)
      assert.deepEqual(out.asked, [], 'and the page asks main to change nothing')
    }
  }
})

test('a test calls the chosen source only, with consent, and names the model that answered', async () => {
  for (const source of DIRECT) {
    const { asked, button, click, one } = await mount(
      chosen(source, { [`${source}KeySaved`]: true }),
      {
        testConnection: () =>
          Promise.resolve({ ok: true, latencyMs: 183.6, model: JEV_MODELS[source] }),
      },
    )

    assert.deepEqual(asked, [], 'opening the page tests nothing')
    await click(button('Test connection'))
    assert.deepEqual(asked, [['test', source]])
    assert.equal(
      one('p[role="status"].text-status-success')?.textContent,
      `Connection working · ${JEV_MODELS[source]} answered in 184 ms`,
    )
  }
})

test('Gemini HTTP 400 identifies a refused key in Settings', async () => {
  const { button, click, text } = await mount(chosen('gemini', { geminiKeySaved: true }), {
    testConnection: async () => ({ ok: false, reason: 'gemini_invalid_key', status: 400 }),
  })

  await click(button('Test connection'))
  assert.match(text(), /Key refused · 400/)
})

test('a test result is dropped when the source, its key or the permission changes', async () => {
  for (const source of DIRECT) {
    const answers: ((value: { ok: true; latencyMs: number }) => void)[] = []
    const { button, click, option, text, one, all } = await mount(
      {
        ...chosen(source, { [`${source}KeySaved`]: true, [`${OTHER[source]}KeySaved`]: true }),
      } as Initial,
      { testConnection: () => new Promise((resolve) => answers.push(resolve)) },
    )
    const answer = () =>
      act(async () => {
        answers.shift()?.({ ok: true, latencyMs: 7 })
        await settle()
      })

    // Asked of one source, answered after the person moved to the other: not shown there.
    await click(button('Test connection'))
    await click(option(OTHER[source]))
    await answer()
    assert.doesNotMatch(text(), /Connection working/, 'the other source’s answer')
    // Nor kept for when the first is chosen again.
    await click(option(source))
    assert.doesNotMatch(text(), /Connection working/)
    // A fresh result, then the permission is withdrawn: gone, and the button is off.
    await click(button('Test connection'))
    await answer()
    assert.match(text(), /Connection working/)
    await click(one('[role="switch"][aria-label="Send screen labels to Jev"]') as never)
    assert.doesNotMatch(text(), /Connection working/)
    assert.equal(button('Test connection')?.disabled, true)
    assert.equal(all('[data-jev-option="in-use"]').length, 0)
  }
})

test('the permission names who receives the labels for the chosen source', async () => {
  const receiver = { gemini: 'Google', openai: 'OpenAI' } as const

  for (const source of DIRECT) {
    const { one } = await mount(chosen(source, { [`${source}KeySaved`]: true }))
    const line = one('[data-jev-receiver]')

    assert.equal(line?.getAttribute('data-jev-receiver'), source)
    assert.match(
      line?.textContent ?? '',
      new RegExp(
        `^Only filtered screen labels go to ${receiver[source]}\\. Never what you typed\\.`,
      ),
    )
  }
})

test('under StrictMode each source is chosen once, its window opens once and a test is one call', async () => {
  for (const source of DIRECT) {
    const { asked, option, button, click, one, text } = await mount(
      { ...ON, [`${source}KeySaved`]: true },
      {},
      true,
    )

    await click(option(source))
    await click(button(`Replace the ${KEY[source]} key`))
    await click(button('Test connection'))
    assert.deepEqual(asked, [{ source }, ['window', source], ['test', source]])
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'in-use')
    assert.match(text(), /Connection working/)
  }
})

test('under StrictMode Mexerica’s key is asked for once and stopped once', async () => {
  for (const source of DIRECT) {
    const { asked, button, click, one } = await mount(
      chosen(source, { [`${source}MexericaKeyAvailable`]: true }),
      {},
      true,
    )

    await click(button('Use the key already saved in Mexerica'))
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'in-use')
    await click(button('Stop using the key saved in Mexerica'))
    assert.deepEqual(asked, [
      { [`${source}ReuseMexericaKey`]: true },
      { [`${source}ReuseMexericaKey`]: false },
    ])
    assert.equal(one('[data-jev-option]')?.getAttribute('data-jev-option'), 'not-in-use')
  }
})

/** Something main does later, with what follows from it settled. */
const later = (run: () => unknown) =>
  act(async () => {
    run()
    await settle()
  })

/** The four sources that have a key, each chosen with its key saved and consent given. */
const KEYED = {
  byok: { field: 'keySaved', name: 'TypeSafe', model: 'jev-1.16.0' },
  openrouter: { field: 'openrouterKeySaved', name: 'OpenRouter', model: JEV_MODELS.openrouter },
  gemini: { field: 'geminiKeySaved', name: 'Gemini', model: JEV_MODELS.gemini },
  openai: { field: 'openaiKeySaved', name: 'OpenAI', model: JEV_MODELS.openai },
} as const

type Keyed = keyof typeof KEYED
type Verdict = { ok: true; latencyMs: number; model: string }

/** A source with its key saved, whose key window and whose tests end when the test says so. */
async function replacing(source: Keyed, strict = false) {
  const { field, name, model } = KEYED[source]
  const answers: ((value: Verdict) => void)[] = []
  const windows: ((how: 'saved' | 'cancelled') => void)[] = []
  const view = await mount(
    {
      enabled: true,
      [field]: true,
      decision: { source, consent: true, availability: 'available' },
    } as Initial,
    {
      testConnection: () => new Promise((resolve) => answers.push(resolve)),
      keyPrompt: () => new Promise((resolve) => windows.push(resolve)),
    },
    strict,
  )

  return {
    ...view,
    /** The oldest test still out is answered as working, in that many milliseconds. */
    answer: (latencyMs: number) => later(() => answers.shift()?.({ ok: true, latencyMs, model })),
    /** Main's key window closes, with a key saved or not. */
    close: (how: 'saved' | 'cancelled') => later(() => windows.shift()?.(how)),
    replace: () => view.click(view.button(`Replace the ${name} key`)),
    test: () => view.click(view.button('Test connection')),
    tests: () => view.asked.filter((call) => Array.isArray(call) && call[0] === 'test').length,
  }
}

// Regression (E.3.1 review, B5): the success of the old key stayed on screen under the new one.
test('a key replaced after a passed test drops that result: it was about the old key', async () => {
  for (const source of Object.keys(KEYED) as Keyed[]) {
    const { test: run, answer, replace, close, text, button, one, tests } = await replacing(source)

    await run()
    await answer(41)
    assert.match(text(), /Connection working · .* answered in 41 ms/, source)
    // A window that closes with nothing saved changes no key: the result still stands.
    await replace()
    assert.match(text(), /Connection working/, 'still the same key while the window is open')
    await close('cancelled')
    assert.match(text(), /Connection working · .* answered in 41 ms/, source)
    // A key saved in the window is another key. Nothing tested it yet.
    await replace()
    await close('saved')
    assert.doesNotMatch(text(), /Connection working|answered in/, source)
    assert.equal(one('p[role="status"].text-status-success'), null)
    assert.equal(one('[data-key-status]')?.getAttribute('data-key-status'), 'saved')
    assert.equal(button('Test connection')?.disabled, false, 'the new key can be tested')
    assert.equal(tests(), 1, 'saving a key tests nothing by itself')
    // The next result is the new key's own.
    await run()
    await answer(97)
    assert.match(text(), /Connection working · .* answered in 97 ms/, source)
    assert.equal(tests(), 2)
  }
})

test('a key replaced during a test drops the answer on its way: it is never shown', async () => {
  for (const source of Object.keys(KEYED) as Keyed[]) {
    const { test: run, answer, replace, close, text, button, tests } = await replacing(source)

    // Asked with the old key, and still out when the new key is saved.
    await run()
    assert.equal(button('Testing…')?.disabled ?? button('Test connection')?.disabled, true)
    await replace()
    await close('saved')
    assert.equal(button('Test connection')?.disabled, false, 'no test is under way for this key')
    await answer(41)
    assert.doesNotMatch(text(), /Connection working|answered in/, `${source}: the old key’s answer`)
    assert.equal(tests(), 1)
  }
})

test('the old key’s late answer is never taken for the new key’s test', async () => {
  for (const source of Object.keys(KEYED) as Keyed[]) {
    const { test: run, answer, replace, close, text, tests } = await replacing(source)

    await run()
    await replace()
    await close('saved')
    // The new key is tested while the old key's answer is still out.
    await run()
    assert.equal(tests(), 2)
    await answer(41)
    assert.doesNotMatch(text(), /Connection working|answered in/, `${source}: that was the old key`)
    await answer(97)
    assert.match(text(), /Connection working · .* answered in 97 ms/, source)
  }
})

test('under StrictMode a replaced key drops the old result once, and the new test is one call', async () => {
  for (const source of ['gemini', 'openai'] as const) {
    const view = await replacing(source, true)

    await view.test()
    await view.answer(41)
    assert.match(view.text(), /answered in 41 ms/)
    await view.replace()
    await view.close('saved')
    assert.doesNotMatch(view.text(), /Connection working/)
    await view.test()
    await view.answer(97)
    assert.match(view.text(), /answered in 97 ms/)
    assert.deepEqual(view.asked, [
      ['test', source],
      ['window', source],
      ['test', source],
    ])
  }
})

test('allowing Gemini warns about a free Google key and waits for the tick', async () => {
  const { one, button, click, bridge } = await mount(
    chosen('gemini', { geminiKeySaved: true }, false),
  )
  const consent = one('[role="switch"][aria-label="Send screen labels to Jev"]') as HTMLElement

  await click(consent)
  const warning = one('[data-jev-free-key]')

  assert.match(warning?.textContent ?? '', /free tier, Google may use these labels/)
  assert.equal(button('Allow')?.disabled, true, 'not before the tick')
  await click(one('[data-jev-free-key] input[type="checkbox"]') as unknown as HTMLElement)
  assert.equal(button('Allow')?.disabled, false)
  await click(button('Allow'))
  assert.equal(bridge.current().decision.consent, true)
})

test('allowing OpenAI asks with no free key warning', async () => {
  const { one, button, click } = await mount(chosen('openai', { openaiKeySaved: true }, false))

  await click(one('[role="switch"][aria-label="Send screen labels to Jev"]') as HTMLElement)
  assert.equal(one('[data-jev-free-key]'), null)
  assert.equal(button('Allow')?.disabled, false)
})

test('OpenRouter lists only its decision models and says so', async () => {
  const { option, click, all, text } = await mount(ON)

  await click(option('openrouter'))
  const models = all('[role="group"][aria-label="OpenRouter model"] button').map((b) =>
    b.textContent.trim(),
  )

  assert.deepEqual(models, ['Jev (TypeSafe)', 'Gemini Decision 2'])
  assert.match(text(), /Only models made for decisions are listed\./)
})

test('the new decision copy has every app language', () => {
  for (const [language, table] of Object.entries(DECISION_PROVIDERS_LOCALES))
    for (const key of Object.keys(DECISION_PROVIDERS_PT_BR))
      assert.ok(table[key as keyof typeof table]?.trim(), `${language}: ${key}`)
  assert.equal(Object.keys(DECISION_PROVIDERS_LOCALES).length, 20)
})

test('a key Mexerica already holds does not lock the permission it waits for', async () => {
  for (const source of DIRECT) {
    const { one } = await mount(chosen(source, { [`${source}MexericaKeyAvailable`]: true }, false))

    assert.equal(
      one('[role="switch"][aria-label="Send screen labels to Jev"]')?.hasAttribute('disabled'),
      false,
      source,
    )
  }
  const { one } = await mount(chosen('gemini', {}, false))

  assert.equal(
    one('[role="switch"][aria-label="Send screen labels to Jev"]')?.hasAttribute('disabled'),
    true,
    'no key at all keeps it locked',
  )
})
