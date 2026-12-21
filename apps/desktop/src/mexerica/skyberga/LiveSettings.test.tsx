// Live mode in Settings, contract 1.4, as the Desktop runs it: the settings page on the
// preload adapter, with the in-memory settings standing in for main. The provider, the
// credential and what goes live are the person's own choices, and no key is typed here.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  CustomEvent: dom.CustomEvent,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { SkybergaSettingsApp } = await import('./SkybergaSettingsApp')
const { createMemorySettingsBridge } = await import('./memory-settings.ts')
const { resolveSkybergaPreloadApi } = await import('./preload-adapter.ts')
const { v14Fixtures } = await import('../../../../../packages/skyberga/src/fixtures.ts')
const { isLiveConfig, LIVE_CREDENTIAL_SOURCES, LIVE_PROVIDERS } =
  await import('../../../../../packages/skyberga/src/v1.4.ts')
const { createRoot } = await import('react-dom/client')

type Initial = NonNullable<Parameters<typeof createMemorySettingsBridge>[0]>
type Options = NonNullable<Parameters<typeof createMemorySettingsBridge>[1]>

const { configs } = v14Fixtures
const SECRET = 'AIzaSy-live-9f8e7d6c5b4a3f2e'
// What this page sends: the person's choices, without the time main allows an interruption.
const chosen = ({ bargeInBudgetMs: _budget, ...config }: (typeof configs)['gemini' | 'openai']) =>
  config
const GEMINI = chosen(configs.gemini)
const VOICE_CONNECTION = {
  provider: 'openai_live',
  credentialSource: 'voice_connection',
  voiceEnabled: true,
  videoEnabled: false,
  maxFps: 0,
} as const
const mounted: { unmount: () => void }[] = []
const unsubscribe = () => null

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve()
}
const later = (run: () => unknown) =>
  act(async () => {
    run()
    await settle()
  })

/** Main's side of the settings as a preload exposes it, with every call recorded. */
function main(initial: Initial = {}, options: Options & { refuseLive?: boolean } = {}) {
  const store = createMemorySettingsBridge({ enabled: true, ...initial }, options)
  const calls: { name: string; args: unknown[] }[] = []
  const changed = new Set<() => void>()
  const recorded =
    <A extends unknown[], R>(name: string, run: (...args: A) => R) =>
    (...args: A): R => {
      calls.push({ name, args })

      return run(...args)
    }
  const settings = {
    load: recorded('load', () => store.load()),
    onLiveChange(listener: () => void) {
      changed.add(listener)

      return () => changed.delete(listener)
    },
    update: recorded('update', (patch: Parameters<typeof store.update>[0]) =>
      // A main that knows nothing of Live refuses the fields it does not have.
      options.refuseLive ? Promise.reject(new Error('unknown field')) : store.update(patch),
    ),
    pickApp: recorded('pickApp', () => store.pickApp()),
    openKeyPrompt: recorded('openKeyPrompt', (...args: Parameters<typeof store.openKeyPrompt>) =>
      store.openKeyPrompt(...args),
    ),
    testConnection: recorded('testConnection', () => Promise.resolve({ ok: true, latencyMs: 9 })),
  }
  const raw = {
    liveKeychain: {
      openKeyPrompt: recorded(
        'liveKeyPrompt',
        async (provider: 'gemini_live' | 'openai_realtime') => {
          const saved =
            (await options.keyPrompt?.(provider === 'gemini_live' ? 'gemini' : 'openai')) ===
            'saved'

          if (saved) {
            const key = provider === 'gemini_live' ? 'geminiLiveKeySaved' : 'openaiRealtimeKeySaved'

            store.current()[key] = true
          }

          return { saved }
        },
      ),
    },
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
    refresh: () => changed.forEach((listener) => listener()),
    updates: () => calls.filter((call) => call.name === 'update').map((call) => call.args[0]),
    called: (name: string) => calls.filter((call) => call.name === name),
  }
}

async function mount(side: ReturnType<typeof main>, strict = false) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const api = resolveSkybergaPreloadApi({ mexericaSkyberga: side.raw })
  const app = createElement(SkybergaSettingsApp, { api })

  mounted.push(root)
  await later(() => root.render(strict ? createElement(StrictMode, null, app) : app))
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const one = (selector: string) => container.querySelector(selector) as unknown as HTMLElement
  const button = (name: string) =>
    all('button').find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined
  const toggle = (name: string) =>
    one(`[role="switch"][aria-label="${name}"]`) as unknown as HTMLButtonElement
  const click = (element: HTMLElement | undefined | null) => later(() => element?.click())

  return {
    container,
    all,
    one,
    button,
    toggle,
    click,
    text: () => container.textContent,
    provider: (name: string) => one(`[data-live-provider="${name}"]`),
    credential: (name: string) => one(`[data-live-credential="${name}"]`),
    choose: (kind: 'provider' | 'credential', name: string) =>
      click(one(`[data-live-${kind}="${name}"]`)),
    checked: (kind: 'provider' | 'credential') =>
      all(`[data-live-${kind}]`)
        .filter((r) => r.getAttribute('aria-checked') === 'true')
        .map((r) => r.getAttribute(`data-live-${kind}`)),
    status: () => one('[data-live-ready]'),
    key: () => one('[data-live-key]'),
    question: () => one('[data-live-consent-question]'),
  }
}

test('nothing about Live is chosen for the person: no provider, no credential, nothing live', async () => {
  const side = main()
  const page = await mount(side)

  assert.deepEqual(
    page.all('[data-live-provider]').map((r) => r.getAttribute('data-live-provider')),
    [...LIVE_PROVIDERS],
  )
  assert.deepEqual(
    page.all('[data-live-credential]').map((r) => r.getAttribute('data-live-credential')),
    LIVE_CREDENTIAL_SOURCES.filter((value) => value !== 'voice_connection'),
  )
  assert.match(page.provider('gemini_live').textContent, /^Gemini Live/)
  assert.match(page.provider('openai_realtime').textContent, /^OpenAI Realtime/)
  assert.match(page.credential('cloud').textContent, /^Mexerica Cloud/)
  assert.match(page.credential('byok').textContent, /^Own key/)
  assert.deepEqual(page.checked('provider'), [])
  assert.deepEqual(page.checked('credential'), [])
  assert.equal(page.toggle('Voice').getAttribute('aria-checked'), 'false')
  assert.equal(page.toggle('Screen').getAttribute('aria-checked'), 'false')
  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  assert.equal(
    page.status().textContent,
    'Available · setup required Missing: the provider, where the credential comes from, voice or screen.',
  )
  // The permission cannot be given for nothing.
  assert.equal(page.toggle('Allow Live mode').disabled, true)
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false')
  // There is no subscription sign-in to choose, and none is ever used.
  assert.equal(page.all('[data-live-credential]').length, 2)
  assert.match(page.text(), /never uses a subscription sign-in/)
  assert.deepEqual(side.updates(), [])
})

test('a config is saved only when it is whole, and always without the permission', async () => {
  const side = main()
  const page = await mount(side)

  await page.choose('provider', 'gemini_live')
  await page.choose('credential', 'cloud')
  // A provider and a credential, with nothing to go live, is not a config yet.
  assert.deepEqual(side.updates(), [])
  assert.deepEqual(page.checked('provider'), ['gemini_live'])
  assert.deepEqual(page.checked('credential'), ['cloud'])
  assert.equal(page.status().textContent, 'Available · setup required Missing: voice or screen.')
  await page.click(page.toggle('Voice'))
  assert.deepEqual(side.updates(), [
    {
      liveConfig: {
        provider: 'gemini_live',
        credentialSource: 'cloud',
        voiceEnabled: true,
        videoEnabled: false,
        maxFps: 0,
      },
      liveConsent: false,
    },
  ])
  assert.equal(
    page.status().textContent,
    'Chosen, without permission: Gemini Live through Mexerica Cloud, with microphone only.',
  )
  await page.click(page.toggle('Screen'))
  // The screen goes at the contract's ceiling of one frame per second, never more.
  assert.deepEqual(side.updates().at(-1), {
    liveConfig: GEMINI,
    liveConsent: false,
  })
  for (const patch of side.updates())
    assert.equal(isLiveConfig((patch as { liveConfig: unknown }).liveConfig), true)
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false')
  assert.equal(page.toggle('Allow Live mode').disabled, false)
})

test('the choices can be made in any order, and nothing is sent before they are whole', async () => {
  const side = main()
  const page = await mount(side)

  await page.click(page.toggle('Screen'))
  await page.choose('credential', 'byok')
  assert.deepEqual(side.updates(), [])
  await page.choose('provider', 'openai_realtime')
  assert.deepEqual(side.updates(), [
    {
      liveConfig: {
        provider: 'openai_realtime',
        credentialSource: 'byok',
        voiceEnabled: false,
        videoEnabled: true,
        maxFps: 1,
      },
      liveConsent: false,
    },
  ])
})

test('GPT-Live only uses saved Voice after choosing it and separately allowing Live', async () => {
  const side = main({ openaiLiveVoiceConnection: 'available' })
  const page = await mount(side)

  await page.choose('provider', 'openai_live')
  assert.deepEqual(side.updates(), [])
  assert.deepEqual(page.checked('credential'), [])
  assert.equal(page.toggle('Screen').disabled, true)
  assert.equal(page.toggle('Screen').getAttribute('aria-checked'), 'false')
  assert.match(page.text(), /Connection owner: you, in your Mexerica account/)
  assert.match(page.text(), /Billed to: the OpenAI account linked to this Voice connection/)

  await page.choose('credential', 'voice_connection')
  assert.deepEqual(side.updates(), [{ liveConfig: VOICE_CONNECTION }])
  assert.equal(page.key(), null)
  assert.equal(side.called('liveKeyPrompt').length, 0)
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false')
  await page.click(page.toggle('Allow Live mode'))
  assert.match(page.question().textContent, /Billed to: the OpenAI account/)
  assert.match(page.question().textContent, /audio goes directly between this Mac and OpenAI/)
  await page.click(page.button('Cancel'))
  assert.equal(page.question(), null)
  assert.equal(side.updates().length, 1)
  assert.equal(dom.document.activeElement, page.toggle('Allow Live mode'))
  await page.click(page.toggle('Allow Live mode'))
  await page.click(page.button('Allow'))
  assert.deepEqual(side.updates().at(-1), {
    liveConsent: true,
    liveConsentFor: VOICE_CONNECTION,
  })
  assert.equal(page.status().getAttribute('data-live-ready'), 'true')

  await page.click(page.toggle('Allow Live mode'))
  assert.deepEqual(side.updates().at(-1), { liveConsent: false })
  await page.choose('credential', 'byok')
  assert.deepEqual(side.updates().at(-1), {
    liveConfig: { ...VOICE_CONNECTION, credentialSource: 'byok' },
    liveConsent: false,
  })
  assert.equal(page.key()?.getAttribute('data-live-key'), 'openai_realtime')
})

test('each unready Voice state says why, opens Voice settings and never silently uses a local key', async () => {
  const cases = [
    ['server_unsupported', /This server does not offer saved Voice connections/],
    ['not_connected', /There is no saved OpenAI Voice connection/],
    ['not_authorized', /not available to your current account/],
    ['unavailable', /I could not check your Voice connection/],
  ] as const

  for (const [openaiLiveVoiceConnection, reason] of cases) {
    const side = main({ openaiLiveVoiceConnection, liveConfig: VOICE_CONNECTION })
    const page = await mount(side)
    let opened: unknown
    const subscribed = (event: Event) => {
      opened = (event as CustomEvent<unknown>).detail
    }

    dom.addEventListener('mexerica:open-settings', subscribed)
    try {
      assert.match(page.text(), reason)
      assert.equal(page.toggle('Allow Live mode').disabled, true)
      assert.equal(page.status().getAttribute('data-live-ready'), 'false')
      assert.equal(page.credential('voice_connection').hasAttribute('data-disabled'), true)
      assert.equal(page.key(), null)
      await page.click(page.button('Open Voice settings'))
      assert.equal(opened, 'account.voice')
      assert.deepEqual(side.updates(), [])
    } finally {
      dom.removeEventListener('mexerica:open-settings', subscribed)
    }
  }
})

test('a Voice refresh invalidates the open permission even when the next account has Voice too', async () => {
  const side = main({ openaiLiveVoiceConnection: 'available', liveConfig: VOICE_CONNECTION })
  const page = await mount(side)

  await page.click(page.toggle('Allow Live mode'))
  const allow = page.button('Allow')

  assert.ok(allow)
  await later(side.refresh)
  assert.equal(page.question(), null)
  await page.click(allow)
  assert.deepEqual(side.updates(), [])
  await page.click(page.toggle('Allow Live mode'))
  side.store.current().openaiLiveVoiceConnection = 'not_authorized'
  await later(side.refresh)
  assert.equal(page.question(), null)
  assert.equal(page.toggle('Allow Live mode').disabled, true)
  assert.deepEqual(side.updates(), [])
})

test('an older host without Voice availability keeps the local GPT-Live key flow', async () => {
  const side = main()
  const page = await mount(side)

  await page.choose('provider', 'openai_live')
  assert.equal(page.credential('voice_connection'), null)
  assert.equal(page.one('[data-live-voice-connection]'), null)
  assert.equal(page.key()?.getAttribute('data-live-key'), 'openai_realtime')
  assert.deepEqual(side.updates(), [
    { liveConfig: { ...VOICE_CONNECTION, credentialSource: 'byok' }, liveConsent: false },
  ])
})

test('a refused saved Voice selection does not grant permission or switch credentials', async () => {
  const side = main({ openaiLiveVoiceConnection: 'available' }, { refuseLive: true })
  const page = await mount(side)

  await page.choose('provider', 'openai_live')
  await page.choose('credential', 'voice_connection')
  assert.match(page.text(), /I could not save that/)
  assert.equal(page.toggle('Allow Live mode').disabled, true)
  assert.equal(page.key(), null)
  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  assert.deepEqual(side.updates(), [{ liveConfig: VOICE_CONNECTION }])
})

test('at least one of voice and screen stays on', async () => {
  const side = main({ liveConfig: configs.gemini, liveConsent: true })
  const page = await mount(side)

  assert.equal(page.toggle('Voice').disabled, false)
  assert.equal(page.toggle('Screen').disabled, false)
  assert.equal(page.one('[data-live-one-medium]'), null)
  await page.click(page.toggle('Voice'))
  assert.deepEqual((side.updates().at(-1) as { liveConfig: object }).liveConfig, {
    ...GEMINI,
    voiceEnabled: false,
  })
  // The screen is the last one on: it cannot be turned off.
  assert.equal(page.toggle('Screen').getAttribute('aria-checked'), 'true')
  assert.equal(page.toggle('Screen').disabled, true)
  assert.equal(page.one('[data-live-one-medium]').textContent, 'At least one of the two stays on.')
  const before = side.updates().length

  await page.click(page.toggle('Screen'))
  assert.equal(side.updates().length, before)
  await page.click(page.toggle('Voice'))
  await page.click(page.toggle('Screen'))
  assert.deepEqual((side.updates().at(-1) as { liveConfig: object }).liveConfig, {
    ...GEMINI,
    videoEnabled: false,
    maxFps: 0,
  })
  assert.equal(page.toggle('Voice').disabled, true)
})

test('the Live permission is two steps, names what it covers, and is taken back in one', async () => {
  const side = main({ liveConfig: configs.openai })
  const page = await mount(side)

  await page.click(page.toggle('Allow Live mode'))
  assert.deepEqual(side.updates(), [])
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false')
  assert.match(page.question().textContent, /Allow sending live to OpenAI Realtime\?/)
  assert.match(
    page.question().textContent,
    /Goes live: microphone and screen\. To: OpenAI Realtime, with your own key\./,
  )
  await page.click(page.button('Not now'))
  assert.equal(page.question(), null)
  assert.deepEqual(side.updates(), [])
  await page.click(page.toggle('Allow Live mode'))
  await page.click(page.button('Allow'))
  // The yes goes alone: it never rides with a change of what it covers.
  assert.deepEqual(side.updates(), [{ liveConsent: true, liveConsentFor: configs.openai }])
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'true')
  await page.click(page.toggle('Allow Live mode'))
  assert.deepEqual(side.updates().at(-1), { liveConsent: false })
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false')
  assert.equal(page.question(), null)
})

test('any change of what the permission covers takes the permission back', async () => {
  const changes: [string, (page: Awaited<ReturnType<typeof mount>>) => Promise<void>][] = [
    ['provider', (page) => page.choose('provider', 'openai_realtime')],
    ['credential', (page) => page.choose('credential', 'byok')],
    ['voice', (page) => page.click(page.toggle('Voice'))],
    ['screen', (page) => page.click(page.toggle('Screen'))],
  ]

  for (const [name, change] of changes) {
    const side = main({ liveConfig: configs.gemini, liveConsent: true, geminiLiveKeySaved: true })
    const page = await mount(side)

    assert.equal(page.status().getAttribute('data-live-ready'), 'true', name)
    await change(page)
    const patch = side.updates().at(-1) as { liveConfig: unknown; liveConsent: unknown }

    assert.equal(side.updates().length, 1, name)
    assert.equal(isLiveConfig(patch.liveConfig), true, name)
    assert.equal(patch.liveConsent, false, name)
    assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false', name)
    assert.equal(page.status().getAttribute('data-live-ready'), 'false', name)
    assert.match(page.status().textContent, /^Chosen, without permission: /, name)
    dom.document.body.innerHTML = ''
  }
})

test('a question about one config closes when the config changes under it', async () => {
  const side = main({ liveConfig: configs.gemini })
  const page = await mount(side)

  await page.click(page.toggle('Allow Live mode'))
  const yes = page.button('Allow')

  assert.match(page.question().textContent, /Gemini Live, through Mexerica Cloud/)
  await page.choose('provider', 'openai_realtime')
  assert.equal(page.question(), null)
  // The old button, were it still pressed, allows nothing.
  await page.click(yes)
  assert.equal(
    side.updates().some((patch) => (patch as { liveConsent?: boolean }).liveConsent === true),
    false,
  )
})

test('the permission for Jev and the permission for Live are two', async () => {
  const side = main({ liveConfig: configs.gemini })
  const page = await mount(side)

  await page.click(page.toggle('Send screen labels to Jev'))
  await page.click(page.button('Allow'))
  assert.equal((await side.store.load()).decision.consent, true)
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false')
  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  assert.match(page.text(), /The permission for Jev does not count here\./)
  await page.click(page.toggle('Allow Live mode'))
  await page.click(page.button('Allow'))
  assert.equal(page.status().getAttribute('data-live-ready'), 'true')
  // Taking the Live one back leaves the other as it was.
  await page.click(page.toggle('Allow Live mode'))
  assert.equal((await side.store.load()).decision.consent, true)
  // Nothing in the Live section calls a provider from this page.
  assert.deepEqual(side.called('testConnection'), [])
})

test('with the person’s own key, the key is asked for by name in a window of main', async () => {
  for (const [provider, source, title] of [
    ['gemini_live', 'gemini_live', 'Gemini key'],
    ['openai_realtime', 'openai_realtime', 'OpenAI key'],
  ] as const) {
    const side = main({}, { keyPrompt: () => Promise.resolve('saved') })
    const page = await mount(side)

    await page.choose('credential', 'byok')
    // No provider yet: there is no key to speak of, and no button.
    assert.equal(page.key().getAttribute('data-live-key'), 'none')
    assert.equal(page.key().textContent, 'Choose the provider to see its key.')
    assert.deepEqual(side.called('openKeyPrompt'), [])
    await page.choose('provider', provider)
    assert.equal(page.key().getAttribute('data-live-key'), source)
    assert.match(page.key().textContent, new RegExp(title))
    assert.equal(page.one('[data-live-key-status]').getAttribute('data-live-key-status'), 'missing')
    await page.click(page.key().querySelector('button') as unknown as HTMLElement)
    // Main is asked with the one word that names the source, and nothing typed on this page.
    assert.deepEqual(
      side.called('liveKeyPrompt').map((call) => call.args),
      [[source]],
    )
    assert.equal(page.one('[data-live-key-status]').getAttribute('data-live-key-status'), 'saved')
    assert.match(page.key().textContent, /Saved in the macOS Keychain\. It is never shown again\./)
    assert.equal(page.key().querySelector('button')?.textContent, 'Replace')
    assert.deepEqual(side.called('openKeyPrompt'), [])
    dom.document.body.innerHTML = ''
  }
})

test('there is no field for a key, and no piece of one is ever on the page', async () => {
  const side = main(
    { liveConfig: { ...configs.openai }, liveConsent: true },
    { keyPrompt: () => Promise.resolve('saved') },
  )
  const page = await mount(side)
  const live = page.status().closest('section') as unknown as HTMLElement

  await page.click(page.key().querySelector('button') as unknown as HTMLElement)
  await page.choose('provider', 'gemini_live')
  await page.click(page.key().querySelector('button') as unknown as HTMLElement)
  // Not a password field, not a text field, not an editable region: nothing to type a key in.
  // (The only inputs are the hidden ones Base UI draws behind each radio.)
  assert.equal(
    live.querySelectorAll('input:not([type="radio"]), textarea, [contenteditable]').length,
    0,
  )
  assert.equal(live.querySelectorAll('input[type="radio"]').length, 6)
  assert.equal(page.all('input[type="password"]').length, 0)
  assert.equal(
    page.all('input').some((input) => /key|chave|token|secret/i.test(input.outerHTML)),
    false,
  )
  assert.doesNotMatch(page.container.innerHTML, new RegExp(SECRET.slice(0, 6)))
  assert.doesNotMatch(page.container.innerHTML, /sk-[A-Za-z0-9]|AIza|•{2,}/)
  // The window answers that a key was saved, and nothing else about it.
  for (const call of side.called('liveKeyPrompt')) assert.equal(call.args.length, 1)
  assert.deepEqual(
    side.called('liveKeyPrompt').map((call) => call.args[0]),
    ['openai_realtime', 'gemini_live'],
  )
})

test('a cancelled key window saves nothing, and Live is not ready without its key', async () => {
  const side = main(
    { liveConfig: { ...configs.openai }, liveConsent: true },
    { keyPrompt: () => Promise.resolve('cancelled') },
  )
  const page = await mount(side)

  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  assert.equal(
    page.status().textContent,
    'The key is missing. Live does not start without it, and no other credential is used.',
  )
  await page.click(page.key().querySelector('button') as unknown as HTMLElement)
  assert.equal(page.one('[data-live-key-status]').getAttribute('data-live-key-status'), 'missing')
  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  // Mexerica Cloud is still only the person's to choose: the page did not move to it.
  assert.deepEqual(page.checked('credential'), ['byok'])
  assert.deepEqual(side.updates(), [])
})

test('a key Mexerica holds, or the key of the other provider, does not make Live ready', async () => {
  const side = main({
    liveConfig: { ...configs.openai },
    liveConsent: true,
    geminiKeySaved: true,
    openaiMexericaKeyAvailable: true,
    openaiOAuthOnly: false,
  })
  const page = await mount(side)

  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  assert.equal(page.one('[data-live-key-status]').getAttribute('data-live-key-status'), 'missing')
  assert.equal(page.key().querySelectorAll('button').length, 1)
})

test('disabling Skyberga dismisses a pending Live permission and reactivation needs consent', async () => {
  const side = main({ liveConfig: configs.gemini })
  const page = await mount(side)

  await page.click(page.toggle('Allow Live mode'))
  assert.equal(page.all('[data-live-consent-question]').length, 1)
  await page.click(page.toggle('Use Skyberga on this Mac'))
  assert.equal(page.all('[data-live-consent-question]').length, 0)
  assert.equal(page.toggle('Allow Live mode').disabled, true)
  await page.click(page.toggle('Use Skyberga on this Mac'))
  assert.equal(page.toggle('Allow Live mode').getAttribute('aria-checked'), 'false')
  assert.equal(side.store.current().liveConsent, false)
})

test('with Skyberga off, every Live control is off too', async () => {
  const side = main({ enabled: false, liveConfig: { ...configs.openai } })
  const page = await mount(side)
  const live = page.status().closest('section') as unknown as HTMLElement

  assert.equal(page.status().textContent, 'Skyberga is off')
  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  const controls = [...live.querySelectorAll('button, [role="radio"]')]

  assert.ok(controls.length >= 7)
  for (const control of controls)
    assert.ok(
      (control as unknown as HTMLButtonElement).disabled ||
        control.getAttribute('aria-disabled') === 'true' ||
        control.hasAttribute('data-disabled'),
      control.outerHTML.slice(0, 120),
    )
})

test('settings main sends wrong about Live are refused whole, never half believed', async () => {
  for (const wrong of [
    { liveConfig: { ...configs.gemini, maxFps: 5 } },
    { liveConfig: { ...configs.gemini, credentialSource: 'oauth' } },
    { liveConfig: { ...configs.gemini, voiceEnabled: false, videoEnabled: false } },
    { liveConsent: true },
  ]) {
    const side = main()

    side.raw.settings.load = () =>
      side.store.load().then((state) => ({ ...state, ...wrong })) as never
    const page = await mount(side)

    assert.equal(page.status(), null, JSON.stringify(wrong))
    assert.equal(page.all('[role="switch"]').length, 0)
    assert.ok(page.all('[role="alert"]').length > 0)
    dom.document.body.innerHTML = ''
  }
})

test('from a main that does not save Live, the page says so and shows nothing as chosen', async () => {
  const side = main({}, { refuseLive: true })
  const page = await mount(side)

  await page.choose('provider', 'gemini_live')
  await page.choose('credential', 'cloud')
  await page.click(page.toggle('Voice'))
  assert.equal(side.updates().length, 1)
  assert.ok(
    page.all('[role="alert"]').some((note) => /could not|not saved|couldn/i.test(note.textContent)),
  )
  // Not saved is not chosen: the page is not ready, and the permission cannot be given.
  assert.equal(page.status().getAttribute('data-live-ready'), 'false')
  assert.match(page.status().textContent, /^Available · setup required/)
  assert.equal(page.toggle('Allow Live mode').disabled, true)
})

test('under StrictMode each choice is one request, and the key window opens once', async () => {
  const side = main({}, { keyPrompt: () => Promise.resolve('saved') })
  const page = await mount(side, true)

  await page.choose('provider', 'gemini_live')
  await page.choose('credential', 'byok')
  await page.click(page.toggle('Voice'))
  assert.equal(side.updates().length, 1)
  await page.click(page.key().querySelector('button') as unknown as HTMLElement)
  assert.equal(side.called('liveKeyPrompt').length, 1)
  assert.equal(side.called('openKeyPrompt').length, 0)
  await page.click(page.toggle('Allow Live mode'))
  await page.click(
    page.one('[data-live-free-key] input[type="checkbox"]') as unknown as HTMLElement,
  )
  await page.click(page.button('Allow'))
  assert.deepEqual(side.updates().at(-1), {
    liveConsent: true,
    liveConsentFor: side.store.current().liveConfig,
  })
  assert.equal(side.updates().length, 2)
  assert.equal(page.status().getAttribute('data-live-ready'), 'true')
  assert.equal(
    page.status().textContent,
    'Ready: Gemini Live with your own key, with microphone only.',
  )
})

test('Live through the own Google key warns about a free key and waits for a confirmation', async () => {
  const side = main({}, { keyPrompt: () => Promise.resolve('saved') })
  const page = await mount(side)

  await page.choose('provider', 'gemini_duplex')
  await page.click(page.key().querySelector('button') as unknown as HTMLElement)
  await page.click(page.toggle('Allow Live mode'))
  const warning = page.one('[data-live-free-key]')

  assert.match(warning?.textContent ?? '', /free tier, Google may use what goes live/)
  assert.match(warning?.textContent ?? '', /billing turned on/)
  assert.equal(page.button('Allow').hasAttribute('disabled'), true)
  await page.click(page.button('Allow'))
  assert.equal(
    side.updates().filter((update) => 'liveConsent' in update && update.liveConsent).length,
    0,
  )
  await page.click(
    page.one('[data-live-free-key] input[type="checkbox"]') as unknown as HTMLElement,
  )
  assert.equal(page.button('Allow').hasAttribute('disabled'), false)
  await page.click(page.button('Allow'))
  assert.equal(side.updates().at(-1)?.liveConsent, true)
})

test('Live through Mexerica Cloud or another provider asks with no free key warning', async () => {
  for (const liveConfig of [configs.gemini, configs.openai]) {
    const side = main({ liveConfig }, { keyPrompt: () => Promise.resolve('saved') })
    const page = await mount(side)

    await page.click(page.toggle('Allow Live mode'))
    assert.ok(page.question(), liveConfig.provider)
    assert.equal(page.one('[data-live-free-key]'), null, liveConfig.provider)
    await page.unmount?.()
  }
})
