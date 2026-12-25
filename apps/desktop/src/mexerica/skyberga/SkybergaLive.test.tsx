// Live mode in the panel, contract 1.4, as the Desktop runs it: on the preload adapter, with
// the in-memory controllers standing in for main. What is shown as live comes only from a
// snapshot main sent and this page could read.
import assert from 'node:assert/strict'

import { afterEach, onTestFinished, spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, StrictMode } from 'react'

const dom = new Window({ url: 'https://app.mexerica.test/hud' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { SkybergaHudApp } = await import('./SkybergaHudApp')
const { createMemoryBridge } = await import('./memory-bridge.ts')
const { createMemoryLiveBridge } = await import('./memory-live.ts')
const { createMemorySettingsBridge, DEFAULT_SETTINGS } = await import('./memory-settings.ts')
const { resolveSkybergaPreloadApi } = await import('./preload-adapter.ts')
const { LIVE_ERROR_COPY } = await import('./live-view.ts')
const { sky } = await import('./copy.ts')
const { LIVE_ERRORS, LIVE_PAUSE_REASONS, isLiveErrorFor } =
  await import('../../../../../packages/skyberga/src/v1.4.ts')
const { skybergaFixtures, v14Fixtures, FIXTURE_NOW } =
  await import('../../../../../packages/skyberga/src/fixtures.ts')
const { createRoot } = await import('react-dom/client')

type Props = Parameters<typeof SkybergaHudApp>[0]
type Api = NonNullable<Props['api']>
type Snapshot = NonNullable<Awaited<ReturnType<Api['session']['getSnapshot']>>>
type Live = NonNullable<ReturnType<ReturnType<typeof createMemoryLiveBridge>['current']>>
type Command = Parameters<ReturnType<typeof createMemoryLiveBridge>['command']>[0]

const sessions = skybergaFixtures as Record<keyof typeof skybergaFixtures, Snapshot>
const { snapshots, configs } = v14Fixtures
// The session the panel shows is the one Live runs in.
const SESSION: Snapshot = { ...sessions.idle, sessionId: 'live-demo', generation: 3 }
const SCOPE = { sessionId: 'live-demo', generation: 3 }
const ALLOWED = { liveConfig: configs.gemini, liveConsent: true }
const SAVED_VOICE = {
  liveConfig: {
    provider: 'openai_live',
    credentialSource: 'voice_connection',
    voiceEnabled: true,
    videoEnabled: false,
    maxFps: 0,
  },
  liveConsent: true,
  openaiLiveVoiceConnection: 'available',
} as const
const VOICE_OFFER = {
  offerId: 'voice-offer-demo',
  payer: 'personal_openai_api',
  expiresAt: FIXTURE_NOW + 15_000,
  maxDurationMs: 300_000,
} as const
const { offerId, payer } = VOICE_OFFER
const VOICE_CALL_CONSENT = { offerId, payer }
const mounted: { unmount: () => void }[] = []

afterEach(async () => {
  for (const root of mounted.splice(0)) await act(() => root.unmount())
  dom.document.body.innerHTML = ''
})

const settle = async () => {
  for (let turn = 0; turn < 12; turn++) await Promise.resolve()
}
const settled = (run: () => unknown) =>
  act(async () => {
    run()
    await settle()
  })

type Side = {
  live?: Live | null
  session?: Snapshot | null
  settings?: object
  /** Main's answer to a command, instead of the stand-in's. */
  answer?: (command: Command) => unknown
  noLive?: boolean
  /** Main's answer to the first read of Live, instead of the stand-in's. */
  read?: unknown
  prepareVoice?: (scope: typeof SCOPE) => unknown
  noVoiceOffers?: boolean
}

/** Main's side as a preload exposes it, with every Live command it was sent. */
function main(options: Side = {}) {
  const { live = null, session = SESSION, settings = ALLOWED, answer, noLive } = options
  const memory = createMemoryLiveBridge(live, { now: () => FIXTURE_NOW, scope: SCOPE })
  const sent: Command[] = []
  const prepared: (typeof SCOPE)[] = []
  const held: ((reply: unknown) => void)[] = []
  const bridge = createMemoryBridge(session, { now: () => FIXTURE_NOW })
  const store = createMemorySettingsBridge({ enabled: true, ...settings })
  const reads: ((value: unknown) => void)[] = []
  const state = { slowRead: false, hold: false, screenSettings: 0 }
  const focus = new Set<(target?: unknown) => void>()
  const raw = {
    session: bridge,
    settings: {
      ...store,
      load: () => (state.slowRead ? new Promise((resolve) => reads.push(resolve)) : store.load()),
    },
    getCropPreviewSrc: () => Promise.resolve(null),
    onFocusRequest: (listener: (target?: unknown) => void) => {
      focus.add(listener)

      return () => focus.delete(listener)
    },
    ...(noLive
      ? {}
      : {
          live: {
            getSnapshot: () =>
              'read' in options ? Promise.resolve(options.read) : memory.getSnapshot(),
            onSnapshot: memory.onSnapshot,
            onCaption: memory.onCaption,
            openScreenSettings: () => {
              state.screenSettings++

              return Promise.resolve()
            },
            ...(!options.noVoiceOffers && {
              prepareVoiceConnection: (scope: typeof SCOPE) => {
                prepared.push(scope)

                return Promise.resolve(
                  options.prepareVoice ? options.prepareVoice(scope) : VOICE_OFFER,
                )
              },
            }),
            command: (command: Command) => {
              sent.push(command)
              if (state.hold) return new Promise((resolve) => held.push(resolve))

              return answer ? Promise.resolve(answer(command)) : memory.command(command)
            },
          },
        }),
  }

  return {
    raw,
    memory,
    sent,
    prepared,
    held,
    bridge,
    store,
    reads,
    focus,
    /** How many times the panel asked main to open the Screen Recording list. */
    screenSettings: () => state.screenSettings,
    /** From now on main takes its time to answer a read of Settings. */
    slowReads() {
      state.slowRead = true
    },
    /** From now on main takes its time to answer a Live command. */
    holdAnswers() {
      state.hold = true
    },
  }
}

async function mount(
  side: ReturnType<typeof main>,
  { strict = false, ...extra }: Partial<Props> & { strict?: boolean } = {},
) {
  const container = dom.document.createElement('div')
  const events: unknown[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const props: Props = {
    api: resolveSkybergaPreloadApi({ mexericaSkyberga: side.raw }),
    conversationId: 'conversation-demo',
    now: () => FIXTURE_NOW,
    onSend: () => null,
    onClose: () => events.push('close'),
    onOpenSettings: (part) => events.push(['settings', part]),
    ...extra,
  }
  const app = createElement(SkybergaHudApp, props)

  mounted.push(root)
  await settled(() => root.render(strict ? createElement(StrictMode, null, app) : app))
  const all = (selector: string) => [...container.querySelectorAll(selector)]
  const one = (selector: string) => container.querySelector(selector)
  const button = (name: string) =>
    all('button').find(
      (b) => b.textContent.trim() === name || b.getAttribute('aria-label') === name,
    ) as unknown as HTMLButtonElement | undefined

  return {
    container,
    events,
    all,
    one,
    button,
    later: settled,
    text: () => container.textContent,
    click: (name: string) => settled(() => button(name)?.click()),
    entry: () => one('[data-live-entry]') as unknown as HTMLButtonElement | null,
    notices: () => all('[data-live-notice]').map((n) => n.getAttribute('data-live-notice')),
    media: () =>
      all('[data-live-medium]').map(
        (m) =>
          `${String(m.getAttribute('data-live-medium'))}:${String(m.getAttribute('data-live-on'))}`,
      ),
    key: (name: string, init: object = {}) =>
      settled(() =>
        dom.document.dispatchEvent(
          new dom.KeyboardEvent('keydown', {
            key: name,
            bubbles: true,
            cancelable: true,
            ...init,
          }) as never,
        ),
      ),
    unmount: () => {
      mounted.splice(mounted.indexOf(root), 1)

      return act(() => root.unmount())
    },
  }
}

// Base UI numbers its fields per mount: that number is not part of what is drawn.
const drawn = (html: string) => html.replace(/base-ui-[\w-]+/g, 'id')
const types = (side: ReturnType<typeof main>) => side.sent.map((c) => c.type)
const paused = (reason: string, more: Partial<Live> = {}): Live =>
  ({
    ...snapshots.protected_app,
    ...more,
    broadcast: {
      ...snapshots.protected_app.broadcast,
      pausedReason: reason,
      provider: more.config?.provider ?? snapshots.protected_app.broadcast.provider,
    },
  }) as Live

test('with no Live bridge the panel is exactly the panel of 1.3', async () => {
  const without = await mount(main({ noLive: true }))
  const html = drawn(without.container.innerHTML)

  assert.equal(without.entry(), null)
  assert.deepEqual(without.notices(), [])
  assert.doesNotMatch(html, /data-live/)
  // With the bridge and Live off, only the way in is added: nothing else moves.
  const withLive = await mount(main())
  const button = withLive.entry()

  assert.equal(button?.getAttribute('data-live-entry'), 'off')
  assert.equal(button?.getAttribute('aria-pressed'), 'false')
  assert.deepEqual(withLive.notices(), [])
  button?.remove()
  assert.equal(drawn(withLive.container.innerHTML), html)
})

test('turning Live on is never one click: the panel first says what goes live and to whom', async () => {
  const side = main()
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(types(side), [])
  assert.deepEqual(side.prepared, [])
  assert.deepEqual(hud.notices(), ['question'])
  assert.match(
    hud.text(),
    /Your microphone and your screen go live to Gemini Live, through Mexerica Cloud, until you stop\./,
  )
  await hud.click('Not now')
  assert.deepEqual(hud.notices(), [])
  assert.deepEqual(types(side), [])
  await hud.later(() => hud.entry()?.click())
  await hud.click('Turn Live on')
  // The start carries the session's scope and exactly the config Settings holds.
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'startLive', config: configs.gemini }])
  assert.deepEqual(hud.notices(), ['on-air'])
  assert.equal(hud.entry()?.getAttribute('data-live-entry'), 'on')
  assert.equal(hud.entry()?.getAttribute('aria-pressed'), 'true')
  assert.equal(hud.entry()?.getAttribute('data-live-airing'), 'true')
})

test('each saved Voice call names the payer before sending audio, and can be canceled or ended', async () => {
  const side = main({ settings: SAVED_VOICE })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(types(side), [])
  assert.deepEqual(side.prepared, [SCOPE])
  const question = hud.one('[data-live-question]')?.textContent ?? ''

  assert.match(question, /audio goes directly between this Mac and OpenAI/)
  assert.match(question, /Billed to: the OpenAI account linked to this Voice connection/)
  assert.match(question, /this Mac ends the call/)
  await hud.click('Cancel')
  assert.deepEqual(types(side), [])
  await hud.later(() => hud.entry()?.click())
  await hud.click('Start call')
  assert.deepEqual(side.sent, [
    {
      ...SCOPE,
      type: 'startLive',
      config: SAVED_VOICE.liveConfig,
      voiceConnectionConsent: VOICE_CALL_CONSENT,
    },
  ])
  assert.deepEqual(hud.media(), ['mic:true'])
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(types(side), ['startLive', 'stopLive'])
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(hud.notices(), ['question'])
  assert.deepEqual(types(side), ['startLive', 'stopLive'])
})

test('re-reading saved Voice settings closes an old question across account and permission changes', async () => {
  const side = main({ settings: SAVED_VOICE })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  const oldAnswer = hud.button('Start call')

  assert.ok(oldAnswer)
  side.slowReads()
  await hud.later(() => side.focus.forEach((listener) => listener('composer')))
  assert.deepEqual(hud.notices(), [])
  await hud.later(() => side.reads.shift()?.({ ...side.store.current(), ...SAVED_VOICE }))
  await hud.later(() => oldAnswer.click())
  assert.deepEqual(types(side), [])
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(hud.notices(), ['question'])

  await hud.later(() => side.focus.forEach((listener) => listener('composer')))
  await hud.later(() =>
    side.reads.shift()?.({ ...side.store.current(), openaiLiveVoiceConnection: 'not_authorized' }),
  )
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(hud.notices(), ['setup-voiceConnection'])
  assert.match(hud.text(), /Check the OpenAI connection in Settings › Voice/)
  assert.deepEqual(types(side), [])
})

test('a saved Voice call refused by the provider never asks the person to add another key', async () => {
  const side = main({
    settings: SAVED_VOICE,
    answer: () => ({ ok: false, error: 'live_policy_denied' }),
  })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  await hud.click('Start call')
  assert.match(hud.text(), /Check the OpenAI connection in Settings › Voice/)
  assert.doesNotMatch(hud.text(), /Add the key|with your own key/)
  assert.deepEqual(types(side), ['startLive'])
})

test('resuming a saved Voice call after pause or mute asks before starting another call', async () => {
  for (const [reason, action] of [
    ['protected_app', 'Continue Live'],
    ['mic_muted', 'Unmute microphone'],
  ] as const) {
    const side = main({
      settings: SAVED_VOICE,
      live: {
        ...snapshots.protected_app,
        ...SCOPE,
        config: SAVED_VOICE.liveConfig,
        broadcast: {
          ...snapshots.protected_app.broadcast,
          provider: 'openai_live',
          pausedReason: reason,
        },
      },
    })
    const hud = await mount(side)

    await hud.click(action)
    assert.deepEqual(types(side), [])
    assert.ok(hud.button('Start call'))
    await hud.click('Cancel')
    assert.deepEqual(types(side), [])
    await hud.click(action)
    await hud.click('Start call')
    assert.deepEqual(side.sent, [
      reason === 'mic_muted'
        ? { ...SCOPE, type: 'unmuteMic', voiceConnectionConsent: VOICE_CALL_CONSENT }
        : {
            ...SCOPE,
            type: 'startLive',
            config: SAVED_VOICE.liveConfig,
            voiceConnectionConsent: VOICE_CALL_CONSENT,
          },
    ])
    await hud.unmount()
  }
})

test('an expired, unconfirmed or absent saved Voice offer never starts a call', async () => {
  let now = FIXTURE_NOW
  const expired = main({ settings: SAVED_VOICE })
  const hud = await mount(expired, { now: () => now })

  await hud.later(() => hud.entry()?.click())
  assert.ok(hud.button('Start call'))
  now = VOICE_OFFER.expiresAt
  await hud.click('Start call')
  assert.deepEqual(expired.sent, [])
  assert.match(hud.text(), /The call confirmation expired/)
  await hud.unmount()

  for (const options of [
    { noVoiceOffers: true },
    { prepareVoice: () => null },
    { prepareVoice: () => ({ ...VOICE_OFFER, payer: 'mexerica' }) },
  ]) {
    const side = main({ settings: SAVED_VOICE, ...options })
    const refused = await mount(side)

    await refused.later(() => refused.entry()?.click())
    assert.equal(refused.button('Start call'), undefined)
    assert.deepEqual(side.sent, [])
    assert.match(refused.text(), /I could not use your saved Voice connection/)
    await refused.unmount()
  }
})

test('canceling a pending Voice offer discards a late answer', async () => {
  const waited = Promise.withResolvers<unknown>()
  const side = main({ settings: SAVED_VOICE, prepareVoice: () => waited.promise })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(hud.notices(), ['preparing-voice-connection'])
  await hud.click('Cancel')
  await hud.later(() => waited.resolve(VOICE_OFFER))
  assert.deepEqual(hud.notices(), [])
  assert.deepEqual(side.sent, [])
})

test('Live cannot start without a chosen config and its own permission', async () => {
  for (const [settings, notice, words] of [
    [{}, 'setup-config', /Live mode is not set up yet/],
    [
      { liveConfig: configs.gemini, liveConsent: false },
      'setup-consent',
      /Live mode needs your permission/,
    ],
    // The permission for Jev is another permission: it does not start Live.
    [
      {
        liveConfig: configs.gemini,
        decision: { ...DEFAULT_SETTINGS.decision, consent: true },
      },
      'setup-consent',
      /The permission for Jev does not count here/,
    ],
  ] as const) {
    const side = main({ settings })
    const hud = await mount(side)

    await hud.later(() => hud.entry()?.click())
    assert.deepEqual(hud.notices(), [notice])
    assert.match(hud.text(), words)
    assert.equal(hud.button('Turn Live on'), undefined)
    await hud.click('Open Settings')
    assert.deepEqual(hud.events, [['settings', 'jev']])
    assert.deepEqual(types(side), [])
    await hud.unmount()
  }
  const opened: string[] = []
  const hud = await mount(main({ settings: {} }), { onOpenLiveSettings: () => opened.push('live') })

  await hud.later(() => hud.entry()?.click())
  await hud.click('Open Settings')
  assert.deepEqual([opened, hud.events], [['live'], []])
})

test('while Settings is being read again, Live cannot be started and an open question closes', async () => {
  const side = main()
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(hud.notices(), ['question'])
  side.slowReads()
  // Main asks for the keyboard: the panel reads Settings again, and until then knows nothing.
  await hud.later(() => side.focus.forEach((listener) => listener('composer')))
  assert.deepEqual(hud.notices(), [])
  assert.equal(hud.entry()?.disabled, true)
  assert.equal(hud.entry()?.title, 'Reading the Live settings…')
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(types(side), [])
  // The answer says the permission is gone: the button comes back, and the click asks to set up.
  await hud.later(() => side.reads.shift()?.({ ...side.store.current(), liveConsent: false }))
  assert.equal(hud.entry()?.disabled, false)
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(hud.notices(), ['setup-consent'])
  assert.deepEqual(types(side), [])
})

test('the yes counts only for the config that was on screen when it was asked', async () => {
  const side = main()
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  const yes = hud.button('Turn Live on')

  // Settings changes under the open question: another provider, not yet allowed.
  await side.store.update({ liveConfig: configs.openai })
  await hud.later(() => side.focus.forEach((listener) => listener('composer')))
  assert.deepEqual(hud.notices(), [])
  await hud.later(() => yes?.click())
  assert.deepEqual(types(side), [])
})

test('listening shows the microphone and the screen as main said, and nothing more', async () => {
  const hud = await mount(main({ live: snapshots.listening }))

  assert.deepEqual(hud.notices(), ['on-air'])
  assert.equal(hud.one('[data-live-state]')?.getAttribute('data-live-state'), 'listening')
  assert.equal(hud.one('[data-live-state]')?.textContent, 'Listening')
  assert.equal(hud.one('[data-live-badge]')?.textContent, 'Live now')
  assert.equal(hud.one('[data-live-origin]')?.textContent, 'Gemini Live · Mexerica Cloud')
  assert.deepEqual(hud.media(), ['mic:true', 'screen:true'])
  assert.match(hud.text(), /Microphone live/)
  assert.match(hud.text(), /Screen live/)
  assert.ok(hud.button('Mute microphone'))
  // Nothing is being spoken: there is nothing to interrupt.
  assert.equal(hud.button('Interrupt speech'), undefined)
  // One Stop, in the header, even with the session resting.
  assert.ok(hud.button('Stop'))
  assert.equal(hud.button('Close'), undefined)
})

test('on the air, the panel shows what Live heard, said and is doing, one line each', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)
  const region = () => hud.one('[data-live-captions]')
  const lines = () =>
    hud
      .all('[data-live-caption]')
      .map((line) => `${String(line.getAttribute('data-live-caption'))}=${line.textContent}`)

  assert.equal(region()?.getAttribute('aria-live'), 'polite')
  assert.equal(region()?.getAttribute('aria-label'), 'What Live heard, said and is doing')
  assert.deepEqual(lines(), [])
  await hud.later(() => {
    side.memory.caption({ ...SCOPE, kind: 'step', text: 'Clicking Save' })
    side.memory.caption({ ...SCOPE, kind: 'user', text: 'Open Safari' })
    side.memory.caption({ ...SCOPE, kind: 'model', text: 'Opening Safari' })
  })
  assert.deepEqual(lines(), [
    'user=You: Open Safari',
    'model=Skyberga: Opening Safari',
    'step=Now: Clicking Save',
  ])
  await hud.later(() => side.memory.caption({ ...SCOPE, kind: 'user', text: 'And search' }))
  assert.deepEqual(lines()[0], 'user=You: And search')
})

test('a caption of an old generation, another session or an unreadable shape is dropped', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)

  await hud.later(() => {
    side.memory.caption({ ...SCOPE, generation: 2, kind: 'user', text: 'old' })
    side.memory.caption({ ...SCOPE, sessionId: 'other', kind: 'user', text: 'other' })
    side.memory.caption({ ...SCOPE, kind: 'user', text: 'bad\nline' })
    side.memory.caption({ ...SCOPE, kind: 'user', text: 'x', token: 'private' })
    side.memory.caption({ ...SCOPE, kind: 'debug', text: 'x' })
  })
  assert.equal(hud.all('[data-live-caption]').length, 0)
})

test('the caption lines go away when Live leaves the air, and a long line shows its end', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)
  const long = 'start ' + 'word '.repeat(30) + 'end'

  await hud.later(() => side.memory.caption({ ...SCOPE, kind: 'model', text: long.trim() }))
  const line = hud.one('[data-live-caption="model"]')

  assert.ok(line?.textContent?.startsWith('Skyberga: …'))
  assert.ok(line?.textContent?.endsWith('end'))
  assert.doesNotMatch(line?.textContent ?? '', /start/)
  assert.equal(line?.getAttribute('title'), long.trim())
  await hud.click('End Live mode')
  assert.equal(hud.one('[data-live-captions]'), null)
  assert.equal(hud.all('[data-live-caption]').length, 0)
})

test('a preload with no caption channel shows Live as before, with no line', async () => {
  const side = main({ live: snapshots.listening })
  const live = { ...side.raw.live! } as Partial<NonNullable<typeof side.raw.live>>

  delete live.onCaption
  const hud = await mount({ ...side, raw: { ...side.raw, live } })

  assert.deepEqual(hud.notices(), ['on-air'])
  assert.equal(hud.all('[data-live-caption]').length, 0)
})

test('speaking is told apart from listening, and its animation yields to reduced motion', async () => {
  const hud = await mount(main({ live: snapshots.speaking }))
  const state = hud.one('[data-live-state]')

  assert.equal(state?.getAttribute('data-live-state'), 'speaking')
  assert.equal(state?.textContent, 'Speaking')
  assert.ok(hud.button('Interrupt speech'))
  assert.match(hud.text(), /Esc interrupts the speech/)
  const moving = hud.all('[data-live-notice="on-air"] [class*="animate-"]')

  assert.ok(moving.length > 0)
  for (const part of moving) assert.match(part.className, /motion-reduce:animate-none/)
})

test('OpenAI Realtime with the person’s key is named as such', async () => {
  const hud = await mount(
    main({ live: snapshots.openai, session: { ...SESSION, sessionId: 'openai-demo' } }),
  )

  assert.equal(hud.one('[data-live-origin]')?.textContent, 'OpenAI Realtime · Own key')
  assert.doesNotMatch(hud.text(), /Gemini/)
})

test('mute and unmute are one command each, under the stream’s scope', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)

  await hud.click('Mute microphone')
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'muteMic' }])
  assert.deepEqual(hud.media(), ['mic:false', 'screen:true'])
  assert.match(hud.text(), /Microphone off air/)
  assert.equal(hud.button('Mute microphone'), undefined)
  await hud.click('Unmute microphone')
  assert.deepEqual(side.sent.at(-1), { ...SCOPE, type: 'unmuteMic' })
  assert.deepEqual(hud.media(), ['mic:true', 'screen:true'])
})

test('the button interrupts speech as manual, and Esc as escape, only while speaking', async () => {
  const side = main({ live: snapshots.speaking })
  const hud = await mount(side)

  await hud.click('Interrupt speech')
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'bargeIn', cause: 'manual' }])
  assert.deepEqual(hud.notices(), ['paused'])
  assert.equal(hud.one('[data-live-pause]')?.getAttribute('data-live-pause'), 'user_interrupted')
  // Paused: Esc has no speech to interrupt.
  await hud.key('Escape')
  assert.equal(side.sent.length, 1)

  const other = main({ live: snapshots.speaking })
  const second = await mount(other)

  // A held key, or one a text being composed owns, is not an interruption.
  await second.key('Escape', { repeat: true })
  await second.key('Escape', { isComposing: true })
  await second.key('Enter')
  assert.deepEqual(types(other), [])
  await second.key('Escape')
  assert.deepEqual(other.sent, [{ ...SCOPE, type: 'bargeIn', cause: 'escape' }])
  const listening = main({ live: snapshots.listening })
  const third = await mount(listening)

  await third.key('Escape')
  assert.deepEqual(types(listening), [])
})

test('the one Stop ends Live first and then the session', async () => {
  const side = main({ live: snapshots.listening, session: { ...sessions.acting, ...SCOPE } })
  const hud = await mount(side)

  await hud.click('Stop')
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'stopLive' }])
  assert.deepEqual(
    side.bridge.commands.map((c) => c.type),
    ['stop'],
  )
  assert.deepEqual(hud.notices(), [])
  assert.equal(hud.entry()?.getAttribute('data-live-entry'), 'off')
  // With Live off, Stop is the session's alone.
  const quiet = main({ session: { ...sessions.acting, ...SCOPE } })
  const second = await mount(quiet)

  await second.click('Stop')
  assert.deepEqual(types(quiet), [])
  assert.deepEqual(
    quiet.bridge.commands.map((c) => c.type),
    ['stop'],
  )
})

test('with no session left, a stream still on the air keeps Stop in the header', async () => {
  const side = main({ live: snapshots.listening, session: null })
  const hud = await mount(side)

  // Where there would be only Close, there is Stop: something is still going out.
  assert.ok(hud.button('Stop'))
  assert.equal(hud.button('Close'), undefined)
  await hud.click('Stop')
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'stopLive' }])
  assert.deepEqual(side.bridge.commands, [])
  assert.deepEqual(hud.events, [])
  // Nothing left to stop: the way out is Close again.
  assert.equal(hud.button('Stop'), undefined)
  assert.ok(hud.button('Close'))
})

test('the Live button ends Live with one click, and leaves the session alone', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)

  assert.equal(hud.entry()?.getAttribute('aria-label'), 'End Live mode')
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'stopLive' }])
  assert.deepEqual(side.bridge.commands, [])
  assert.deepEqual(hud.notices(), [])
})

test('each pause says its reason and that microphone and screen are paused', async () => {
  for (const reason of LIVE_PAUSE_REASONS) {
    const side = main({ live: paused(reason) })
    const hud = await mount(side)
    const notice = hud.one('[data-live-pause]')

    assert.deepEqual(hud.notices(), ['paused'], reason)
    assert.equal(notice?.getAttribute('data-live-pause'), reason)
    assert.equal(hud.one('[data-live-notice="paused"]')?.getAttribute('role'), 'alert')
    assert.match(notice?.textContent ?? '', /^Live paused: /, reason)
    assert.doesNotMatch(hud.text(), /Ready to help/)
    assert.equal(
      hud.one('[data-live-paused-media]')?.textContent,
      'Microphone and screen are paused. Nothing is being sent.',
    )
    assert.match(
      hud.text(),
      reason === 'screen_permission'
        ? /Live comes back on its own once you allow it\./
        : /Live does not come back on its own\./,
      reason,
    )
    // Nothing is shown as live, and there is nothing to mute or interrupt.
    assert.deepEqual(hud.media(), [], reason)
    assert.equal(hud.one('[data-live-state]'), null)
    assert.equal(hud.button('Mute microphone'), undefined)
    assert.equal(hud.button('Interrupt speech'), undefined)
    assert.ok(hud.button('End Live'), reason)
    // The Live button says a stream exists, and does not look on the air.
    assert.equal(hud.entry()?.getAttribute('data-live-entry'), 'on', reason)
    assert.equal(hud.entry()?.getAttribute('data-live-airing'), 'false', reason)
    assert.deepEqual(types(side), [], reason)
    await hud.unmount()
  }
})

test('a pause shared with the session names what comes back with it, and how to keep it off', async () => {
  for (const [comesBack, line] of [
    ['both', /The microphone and the screen come back together with Skyberga\. End Live to keep/],
    ['mic', /The microphone comes back together with Skyberga\. End Live to keep/],
    ['screen', /The screen comes back together with Skyberga\. End Live to keep/],
  ] as const) {
    const live = paused('user_interrupted')
    const side = main({
      live: { ...live, broadcast: { ...live.broadcast, comesBack } } as typeof live,
    })
    const hud = await mount(side)

    assert.match(hud.text(), line)
    assert.doesNotMatch(hud.text(), /Live does not come back on its own/)
    await hud.click('End Live')
    assert.deepEqual(types(side), ['stopLive'])
    await hud.unmount()
  }
})

test('without the Screen Recording grant, the pause opens that list and says Live comes back alone', async () => {
  const side = main({ live: paused('screen_permission') })
  const hud = await mount(side)

  assert.deepEqual(hud.notices(), ['paused'])
  assert.match(hud.text(), /Live paused: Screen Recording is off/)
  assert.equal(hud.button('Continue Live'), undefined)
  await hud.click('Open Screen Recording')
  assert.equal(side.screenSettings(), 1)
  // Opening the list sends no Live command: main goes on by itself once the grant is given.
  assert.deepEqual(types(side), [])
  await hud.unmount()
})

test('a microphone pause opens the System Settings list that solves it, and can go on from there', async () => {
  for (const [reason, open] of [
    ['mic_permission', 'Open microphone permission'],
    ['mic_unavailable', 'Open Sound settings'],
  ] as const) {
    const side = main({ live: paused(reason) })
    const hud = await mount(side)

    await hud.click(open)
    assert.equal(side.screenSettings(), 1)
    assert.deepEqual(types(side), [])
    assert.ok(hud.button('Continue Live'))
    await hud.unmount()
  }
})

test('a start that a pause stopped shows only the pause, not a second notice', async () => {
  const side = main({
    settings: { liveConfig: configs.openai, liveConsent: true },
    answer: () => {
      side.memory.publish({ ...paused('screen_permission'), revision: 50 })

      return { ok: false, error: 'live_screen_unavailable' }
    },
  })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  await hud.click('Turn Live on')
  assert.deepEqual(hud.notices(), ['paused'])
  assert.equal(hud.one('[data-live-error]'), null)
  await hud.unmount()
})

test('GPT-Live shows one local microphone problem, never on-air, failed provider or paused screen', async () => {
  const voice = {
    ...configs.gemini,
    provider: 'openai_live',
    credentialSource: 'byok',
    videoEnabled: false,
    maxFps: 0,
  } as const
  const side = main({
    settings: { liveConfig: voice, liveConsent: true },
    answer: () => {
      side.memory.publish(paused('mic_unavailable', { config: voice, revision: 50 }))

      return { ok: false, error: 'live_mic_unavailable' }
    },
  })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  await hud.click('Turn Live on')
  assert.deepEqual(hud.notices(), ['paused'])
  assert.match(hud.text(), /Live paused: microphone not available/)
  assert.doesNotMatch(hud.text(), /Ready to help|disconnected|screen is paused|screen are paused/)
  assert.equal(
    hud.one('[data-live-paused-media]')?.textContent,
    'The microphone is paused. Nothing is being sent.',
  )
  assert.ok(hud.button('Continue Live'))
  assert.ok(hud.button('End Live'))
})

test('a pause never lifts on its own: going on is a click, and a new start of the same stream', async () => {
  const side = main({ live: paused('protected_app') })
  const hud = await mount(side)

  // Main says the same pause again, and time passes: nothing is sent.
  await hud.later(() => side.memory.publish(paused('protected_app', { revision: 9 })))
  assert.deepEqual(types(side), [])
  await hud.click('Continue Live')
  assert.deepEqual(side.sent, [
    { sessionId: 'live-demo', generation: 4, type: 'startLive', config: configs.gemini },
  ])
  assert.deepEqual(hud.notices(), ['on-air'])
})

test('going on needs the permission Settings holds now', async () => {
  const side = main({
    live: paused('window_lost'),
    settings: { liveConfig: configs.gemini, liveConsent: false },
  })
  const hud = await mount(side)

  assert.equal(hud.button('Continue Live'), undefined)
  assert.ok(hud.one('[data-live-resume-changed]'))
  await hud.click('Open Settings')
  assert.deepEqual(hud.events, [['settings', 'jev']])
  assert.deepEqual(types(side), [])
  // Another config than the one that was running counts the same.
  const other = main({
    live: paused('window_lost'),
    settings: { liveConfig: configs.openai, liveConsent: true },
  })
  const second = await mount(other)

  assert.equal(second.button('Continue Live'), undefined)
  assert.ok(second.one('[data-live-resume-changed]'))
})

test('a muted microphone with no screen offers to unmute, and a withdrawn permission to open Settings', async () => {
  const voice = { ...configs.gemini, videoEnabled: false, maxFps: 0 }
  const side = main({
    live: paused('mic_muted', { config: voice }),
    settings: { liveConfig: voice, liveConsent: true },
  })
  const hud = await mount(side)

  assert.equal(hud.button('Continue Live'), undefined)
  await hud.click('Unmute microphone')
  assert.deepEqual(side.sent, [{ sessionId: 'live-demo', generation: 4, type: 'unmuteMic' }])
  assert.deepEqual(hud.notices(), ['on-air'])
  assert.deepEqual(hud.media(), ['mic:true'])
  const revoked = main({
    live: paused('consent_revoked'),
    settings: { liveConfig: configs.gemini, liveConsent: false },
  })
  const second = await mount(revoked)

  assert.equal(second.button('Continue Live'), undefined)
  await second.click('Open Settings')
  assert.deepEqual(second.events, [['settings', 'jev']])
  await second.click('End Live')
  assert.deepEqual(revoked.sent, [{ sessionId: 'live-demo', generation: 4, type: 'stopLive' }])
})

test('each of the closed errors is said as main said it, with no other provider offered', async () => {
  for (const error of LIVE_ERRORS) {
    // The error is shown for a stream it can be about: the person's key of that provider.
    const config = [
      configs.gemini,
      configs.openai,
      { ...configs.gemini, credentialSource: 'byok' as const },
      { ...configs.gemini, provider: 'gemini_duplex' as const, credentialSource: 'byok' as const },
      {
        ...configs.openai,
        provider: 'openai_live' as const,
        credentialSource: 'byok' as const,
        videoEnabled: false,
        maxFps: 0,
      },
    ].find((candidate) => isLiveErrorFor(candidate, error))

    assert.ok(config, error)
    const side = main({
      settings: { liveConfig: config, liveConsent: true },
      answer: () => ({ ok: false, error }),
    })
    const hud = await mount(side)

    await hud.later(() => hud.entry()?.click())
    await hud.click('Turn Live on')
    const notice = hud.one('[data-live-error]')
    const copy = LIVE_ERROR_COPY[error]

    assert.equal(notice?.getAttribute('data-live-error'), error)
    assert.equal(hud.one('[data-live-notice="error"]')?.getAttribute('role'), 'alert')
    assert.match(hud.text(), new RegExp(sky(copy.title).replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
    for (const line of copy.lines) assert.ok(hud.text().includes(sky(line)), `${error}: ${line}`)
    // Nothing is live, and no button moves to another provider or credential.
    assert.deepEqual(hud.media(), [], error)
    assert.equal(hud.entry()?.getAttribute('data-live-entry'), 'off')
    assert.equal(Boolean(hud.button('Open Settings')), copy.settings, error)
    assert.equal(
      hud
        .all('[data-live-notice="error"] button')
        .some((b) => /Use |Switch|Try /.test(b.textContent)),
      false,
    )
    assert.equal(side.sent.length, 1, error)
    await hud.click('Got it')
    assert.deepEqual(hud.notices(), [], error)
    await hud.unmount()
  }
})

test('an error about another provider is never shown under this stream', async () => {
  const side = main({ answer: () => ({ ok: false, error: 'openai_realtime_missing_key' }) })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  await hud.click('Turn Live on')
  assert.equal(hud.one('[data-live-error]')?.getAttribute('data-live-error'), 'live_comm_error')
  assert.doesNotMatch(hud.text(), /OpenAI/)
})

test('an answer this page cannot read is a lost connection: Live is not shown as on', async () => {
  const answers: unknown[] = [
    undefined,
    { ok: true },
    { ok: true, snapshot: snapshots.openai },
    // Main started another provider than the one asked for: not an answer to this start.
    {
      ok: true,
      snapshot: {
        ...snapshots.listening,
        config: { ...configs.gemini, provider: 'openai_realtime' },
        broadcast: { ...snapshots.listening.broadcast, provider: 'openai_realtime' },
      },
    },
  ]

  for (const reply of answers) {
    const hud = await mount(main({ answer: () => reply }))

    await hud.later(() => hud.entry()?.click())
    await hud.click('Turn Live on')
    assert.equal(hud.one('[data-live-error]')?.getAttribute('data-live-error'), 'live_comm_error')
    assert.deepEqual(hud.media(), [])
    assert.equal(hud.one('[data-live-state]'), null)
    assert.equal(hud.entry()?.getAttribute('data-live-entry'), 'off')
    await hud.unmount()
  }
})

test('a push this page cannot read turns the state unknown: not live, and not safely off', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)

  assert.deepEqual(hud.media(), ['mic:true', 'screen:true'])
  await hud.later(() =>
    side.memory.publish({
      ...snapshots.listening,
      revision: 9,
      broadcast: { ...snapshots.listening.broadcast, micLive: 'yes' },
    }),
  )
  assert.deepEqual(hud.notices(), ['unknown'])
  assert.deepEqual(hud.media(), [])
  assert.equal(hud.one('[data-live-state]'), null)
  assert.match(hud.text(), /I cannot read the state of Live mode/)
  // Stop is still there, and still sends the stop under the last scope that could be read.
  await hud.click('Stop Live')
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'stopLive' }])
  assert.deepEqual(hud.notices(), [])
})

test('an unknown state is lifted only by a newer word that can be read', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)

  await hud.later(() => side.memory.publish('garbage'))
  assert.deepEqual(hud.notices(), ['unknown'])
  // An old snapshot, though readable, says nothing new.
  await hud.later(() => side.memory.publish(snapshots.listening))
  assert.deepEqual(hud.notices(), ['unknown'])
  await hud.later(() => side.memory.publish(snapshots.speaking))
  assert.deepEqual(hud.notices(), ['on-air'])
})

test('a first read that cannot be read leaves the state unknown', async () => {
  const hud = await mount(main({ read: { broadcast: { micLive: true } } }))

  assert.deepEqual(hud.notices(), ['unknown'])
  assert.deepEqual(hud.media(), [])
  assert.ok(hud.button('Stop'))
})

test('a late answer never puts an old stream, with its microphone live, back on screen', async () => {
  const side = main({ live: snapshots.listening })
  const hud = await mount(side)

  side.holdAnswers()
  await hud.click('Mute microphone')
  // While the answer is on its way, the buttons that change the stream wait.
  assert.equal(hud.button('Mute microphone')?.disabled, true)
  // Main pauses for a password field before the answer arrives.
  await hud.later(() => side.memory.publish(paused('secure_input')))
  assert.deepEqual(hud.notices(), ['paused'])
  // The late answer speaks of the old generation, listening with the microphone live.
  await hud.later(() =>
    side.held.shift()?.({ ok: true, snapshot: { ...snapshots.listening, revision: 30 } }),
  )
  assert.deepEqual(hud.notices(), ['paused'])
  assert.deepEqual(hud.media(), [])
  assert.equal(hud.one('[data-live-pause]')?.getAttribute('data-live-pause'), 'secure_input')
})

test('interrupting is never held back by a command still on its way', async () => {
  const side = main({ live: snapshots.speaking })
  const hud = await mount(side)

  side.holdAnswers()
  await hud.click('Mute microphone')
  assert.equal(hud.button('Interrupt speech')?.disabled, false)
  await hud.click('Interrupt speech')
  assert.deepEqual(types(side), ['muteMic', 'bargeIn'])
})

test('while Live is on, push to talk is not offered: the microphone is with Live', async () => {
  const calls: string[] = []
  const dictation = {
    available: true,
    phase: { kind: 'idle' },
    start: () => void calls.push('start'),
    stop: () => void calls.push('stop'),
    cancel: () => void calls.push('cancel'),
  }
  const useDictation = (() => dictation) as never
  const TAKEN = 'The microphone is with Live mode'
  const micOf = (hud: Awaited<ReturnType<typeof mount>>) =>
    hud.button('Hold to talk') as unknown as HTMLButtonElement
  const press = (hud: Awaited<ReturnType<typeof mount>>) =>
    hud.later(() =>
      micOf(hud).dispatchEvent(new dom.Event('pointerdown', { bubbles: true }) as never),
    )
  const on = await mount(main({ live: snapshots.listening }), { useDictation })

  assert.equal(micOf(on).title, TAKEN)
  assert.equal(micOf(on).getAttribute('aria-disabled'), 'true')
  await press(on)
  assert.deepEqual(calls, [])
  await on.unmount()
  // With Live off the microphone is the person's to hold, as before.
  const side = main()
  const off = await mount(side, { useDictation })

  assert.equal(micOf(off).title, 'Hold to talk')
  assert.equal(micOf(off).getAttribute('aria-disabled'), 'false')
  await press(off)
  assert.deepEqual(calls, ['start'])
  // Live takes the microphone in the middle of a hold: that take is thrown away, not sent.
  await off.later(() => side.memory.publish(snapshots.listening))
  assert.deepEqual(calls, ['start', 'cancel'])
  assert.equal(micOf(off).title, TAKEN)
})

test('with no session there is nothing to start Live in', async () => {
  const side = main({ session: null })
  const hud = await mount(side)

  assert.equal(hud.entry()?.disabled, true)
  assert.equal(hud.entry()?.title, 'Start a session to use Live mode')
  await hud.later(() => hud.entry()?.click())
  assert.deepEqual(types(side), [])
})

test('under StrictMode the stream is heard once and every control still works', async () => {
  const side = main()
  const hud = await mount(side, { strict: true })

  await hud.later(() => hud.entry()?.click())
  await hud.click('Turn Live on')
  assert.deepEqual(types(side), ['startLive'])
  assert.deepEqual(hud.notices(), ['on-air'])
  await hud.click('Mute microphone')
  await hud.click('Unmute microphone')
  await hud.later(() => side.memory.publish({ ...snapshots.speaking, revision: 40 }))
  assert.equal(hud.one('[data-live-state]')?.getAttribute('data-live-state'), 'speaking')
  await hud.key('Escape')
  assert.deepEqual(types(side), ['startLive', 'muteMic', 'unmuteMic', 'bargeIn'])
  assert.deepEqual(side.sent.at(-1), { ...SCOPE, type: 'bargeIn', cause: 'escape' })
  assert.deepEqual(hud.notices(), ['paused'])
  await hud.click('Stop')
  assert.equal(side.sent.at(-1)?.type, 'stopLive')
  assert.deepEqual(hud.notices(), [])
  // A closed panel hears nothing more and sends nothing more.
  await hud.unmount()
  side.memory.publish({ ...snapshots.listening, generation: 9, revision: 1 })
  assert.equal(side.sent.length, 5)
})

test('with acting allowed, turning Live on moves the session to Act first and starts Live there', async () => {
  const side = main({ settings: { ...ALLOWED, allowAct: true } })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  assert.match(hud.text(), /Live acts here on its own/)
  assert.deepEqual(types(side), [])
  await hud.click('Turn Live on')
  const moved = side.bridge.current()!

  assert.equal(moved.mode, 'act')
  assert.deepEqual(
    side.bridge.commands.map((command) => command.type),
    ['setMode'],
  )
  assert.deepEqual(side.sent, [
    {
      sessionId: moved.sessionId,
      generation: moved.generation,
      type: 'startLive',
      config: configs.gemini,
    },
  ])
})

test('with acting allowed and the session already in Act, Live starts with no mode change', async () => {
  const side = main({
    settings: { ...ALLOWED, allowAct: true },
    session: { ...SESSION, mode: 'act' },
  })
  const hud = await mount(side)

  await hud.later(() => hud.entry()?.click())
  assert.match(hud.text(), /Live acts here on its own/)
  await hud.click('Turn Live on')
  assert.deepEqual(side.bridge.commands, [])
  assert.deepEqual(side.sent, [{ ...SCOPE, type: 'startLive', config: configs.gemini }])
})

test('when main refuses the move to Act, Live does not start', async () => {
  const side = main({ settings: { ...ALLOWED, allowAct: true } })
  const hud = await mount(side)

  side.bridge.command = async () => ({ ok: false, error: 'policy_denied' }) as never
  await hud.later(() => hud.entry()?.click())
  await hud.click('Turn Live on')
  assert.deepEqual(side.sent, [])
})

test('with acting off in Settings, the question says nothing about clicking', async () => {
  const hud = await mount(main())

  await hud.later(() => hud.entry()?.click())
  assert.doesNotMatch(hud.text(), /acts here on its own/)
})

test('with the screen going live, the question says a switched window is seen without asking again', async () => {
  const hud = await mount(main())

  await hud.later(() => hud.entry()?.click())
  assert.match(hud.text(), /If you switch to another window or app, Live sees the new one/)
  const voice = { ...configs.gemini, videoEnabled: false, maxFps: 0 }
  const voiceOnly = await mount(main({ settings: { liveConfig: voice, liveConsent: true } }))

  await voiceOnly.later(() => voiceOnly.entry()?.click())
  assert.doesNotMatch(voiceOnly.text(), /If you switch to another window/)
})

const spending = (spentMicroUsd: number, capMicroUsd: number, from: Live = snapshots.listening) =>
  ({
    ...from,
    revision: 10 + spentMicroUsd,
    broadcast: { ...from.broadcast, liveMs: 60_000, spentMicroUsd, capMicroUsd },
  }) as Live
const asksCap = (hud: Awaited<ReturnType<typeof mount>>) => hud.notices().includes('cap')
const raises = (side: ReturnType<typeof main>) => side.sent.filter((c) => c.type === 'raiseCap')

test('close to the cap the panel asks once, and only a yes allows a step more', async () => {
  const side = main({ live: spending(700_000, 1_000_000) })
  const hud = await mount(side)

  assert.equal(asksCap(hud), false)
  await hud.later(() => side.memory.publish(spending(800_000, 1_000_000)))
  assert.equal(asksCap(hud), true)
  assert.match(hud.text(), /Allow \$1\.00 more for this session\?/)
  assert.deepEqual(raises(side), [], 'the question alone allows nothing')
  await hud.click('Keep the cap')
  assert.equal(asksCap(hud), false)
  await hud.later(() => side.memory.publish(spending(900_000, 1_000_000)))
  assert.equal(asksCap(hud), false, 'and it is not asked again at the same cap')
  assert.deepEqual(raises(side), [])
})

test('a yes names the cap that was shown, and the question goes away', async () => {
  const live = spending(800_000, 1_000_000)
  const side = main({ live })
  const clock = spyOn(Date, 'now').mockReturnValue(1000)

  onTestFinished(() => clock.mockRestore())
  const hud = await mount(side)

  clock.mockReturnValue(1499)
  await hud.click('Allow $1.00 more')
  assert.deepEqual(raises(side), [], 'a click meant for what was there before spends nothing')
  clock.mockReturnValue(1500)
  await hud.click('Allow $1.00 more')
  assert.deepEqual(raises(side), [
    {
      sessionId: live.sessionId,
      generation: live.generation,
      type: 'raiseCap',
      capMicroUsd: 1_000_000,
    },
  ])
  assert.equal(asksCap(hud), false)
  assert.equal(side.memory.current()?.broadcast.capMicroUsd, 2_000_000)
})

test('a yes counts only after the button has been there a moment, each time it comes', async () => {
  const side = main({ live: spending(100_000, 1_000_000) })
  const clock = spyOn(Date, 'now').mockReturnValue(1000)

  onTestFinished(() => clock.mockRestore())
  const hud = await mount(side)
  const yes = async (at: number) => {
    clock.mockReturnValue(at)
    await hud.click('Allow $1.00 more')

    return raises(side).length
  }

  side.holdAnswers()
  clock.mockReturnValue(60_000)
  await hud.later(() => side.memory.publish(spending(800_000, 1_000_000)))
  assert.equal(await yes(60_499), 0, 'the question came with the panel already open')
  clock.mockReturnValue(90_000)
  await hud.later(() => side.memory.publish(spending(1_000_000, 1_000_000, paused('cost_cap'))))
  assert.equal(await yes(90_499), 0, 'and the button came again when Live stopped at the cap')
  assert.equal(await yes(90_500), 1)
})

test('stopped at the cap Live offers the same step, but not past the highest cap', async () => {
  const at = async (capMicroUsd: number) => {
    const hud = await mount(main({ live: spending(capMicroUsd, capMicroUsd, paused('cost_cap')) }))

    assert.deepEqual(hud.notices(), ['paused'])

    assert.equal(
      hud.text().includes('Or allow $1.00 more, for this session only.'),
      hud.button('Allow $1.00 more') !== undefined,
      'the text says what the button does',
    )

    return hud.button('Allow $1.00 more') !== undefined
  }

  assert.equal(await at(1_000_000), true)
  assert.equal(await at(20_000_000), false)
})
