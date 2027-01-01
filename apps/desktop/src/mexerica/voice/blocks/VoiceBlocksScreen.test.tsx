// Settings > Voice as it renders for each offer a server may send, with made-up keys only.
import assert from 'node:assert/strict'

import { afterEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

import type {
  ReadAloud,
  ReadReserveChange,
} from '../../../../shared/mexerica/voice/bot-voice-areas'

// Reads not set below never answer: the screen renders what it was given.
const stored = new Map([['nuphos.locale', 'en']])
const dom = new Window()
const speechPreviews: unknown[][] = []
const callPreviews: unknown[][] = []
const stoppedPreviews: string[] = []
const stoppedCalls: string[] = []
const noop = () => null
const unanswered = () => new Promise(noop)
let changeVoiceKey: (action: string, provider: string, secret?: string) => Promise<unknown> =
  unanswered
let readVoiceKeys: () => Promise<unknown> = unanswered
let localDictation: () => Promise<unknown> = unanswered

Object.assign(dom, {
  api: new Proxy(
    {
      apiUrlSync: () => 'https://voice.example.test',
      globalDictationGetState: async () => ({ enabled: true, shortcut: 'Alt+Shift+D' }),
      mexericaVoiceKeys: () => readVoiceKeys(),
      mexericaTestVoiceKey: (provider: string) => changeVoiceKey('test', provider),
      mexericaSaveVoiceKey: (provider: string, secret: string) =>
        changeVoiceKey('save', provider, secret),
      mexericaRemoveVoiceKey: (provider: string) => changeVoiceKey('remove', provider),
      mexericaLocalDictation: () => localDictation(),
      onMexericaStopReading: () => noop,
      mexericaSpeak: (_request: string, ...args: unknown[]) => {
        speechPreviews.push(args)

        return unanswered()
      },
      mexericaStopSpeaking: async (request: string) => {
        stoppedPreviews.push(request)
      },
      mexericaLiveCallOptions: async (provider: string) => ({
        provider,
        models: ['fixture-model'],
        defaultModel: 'fixture-model',
        voices: ['marin'],
        defaultVoice: 'marin',
      }),
      mexericaLiveCallPreview: (_request: string, ...args: unknown[]) => {
        callPreviews.push(args)

        return unanswered()
      },
      mexericaStopLiveCallPreview: async (request: string) => {
        stoppedCalls.push(request)
      },
    },
    { get: (api, name) => Reflect.get(api, name) ?? unanswered },
  ),
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
  localStorage: {
    getItem: (name: string) => stored.get(name) ?? null,
    setItem: (name: string, text: string) => stored.set(name, text),
  },
})) {
  Object.defineProperty(globalThis, key, { configurable: true, value })
}
const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { useVoiceSettingsNav, voiceKey } = await import('../use-voice')
const { LOCAL_DICTATION_KEY } = await import('../use-local-dictation')
const { settingsNavGroups } = await import('../../../views/settings/settingsNav')
const { VoiceSettingsSection } = await import('../VoiceSettingsSection')
const { stopReading } = await import('../read-aloud')
const { applyBotArea, undoBotArea, useBotArea } = await import('../use-bot-voice-areas')
const { ownsVoiceBot } = await import('../own-voice-bots')
const { useBotAreaEdit } = await import('./use-bot-area-edit')

const USER = 'user-1'
const at = (...rest: string[]) => [...voiceKey(USER), ...rest]
const offer = {
  version: 1,
  call: [],
  keys: ['openai', 'google', 'xai'],
  realtime: [],
  tts: [],
  stt: ['openai', 'google', 'xai'],
  speechVoices: [],
  limits: { maxCallSeconds: 1800, silenceSeconds: 60 },
}
const relay = {
  protocol: 1,
  providers: ['openai', 'google'],
  audio: ['pcm16'],
  maxCallSeconds: 1800,
  silenceChoices: [30, 60],
  geminiTerms: 1,
}
const key = (provider: string) => ({ provider, last4: 'f1x7', status: 'ok', checkedAt: null })
const TABS = ['Reading and dictation', 'Live voice', 'Transcription and translation', 'Audio tools']

function seed(voice: object | null, keys: object[] = []) {
  queryClient.setQueryData(at('capabilities'), voice)
  queryClient.setQueryData(at('keys'), keys)
}

function show(voice: object | null, keys: object[] = []) {
  seed(voice, keys)

  return renderToStaticMarkup(createElement(VoiceSettingsSection, { userId: USER }))
}

let mounted: ReturnType<typeof createRoot> | undefined

async function mount(voice: object | null, keys: object[] = [], teamId?: string) {
  seed(voice, keys)
  if (teamId) queryClient.setQueryData(at('capabilities', teamId), voice)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted = root
  await act(async () => root.render(createElement(VoiceSettingsSection, { userId: USER, teamId })))

  return container
}

const connectionDialog = () => dom.document.querySelector('[role="dialog"]')

async function click(label: string, scope = connectionDialog() ?? dom.document.body) {
  const button = [...scope.querySelectorAll('button')].find((item) => {
    const labelledBy = item.getAttribute('aria-labelledby')
    const name = labelledBy && dom.document.getElementById(labelledBy)?.textContent

    return (item.getAttribute('aria-label') || name || item.textContent)?.startsWith(label)
  })

  assert.ok(button, `Missing ${label}`)
  await act(async () => button.click())
}

async function updateQueries(update: () => void) {
  await act(async () => {
    update()
    await new Promise((resolve) => setTimeout(resolve, 0))
  })
}

const order = (html: string, words: string[]) => words.map((word) => html.indexOf(word))
const activePanel = () =>
  dom.document.querySelector('[role="tabpanel"]:not([inert])')?.textContent ?? ''

afterEach(async () => {
  const root = mounted

  mounted = undefined
  if (root) await act(() => root.unmount())
  dom.document.body.replaceChildren()
  stopReading()
  stored.delete(`mexerica.voice.readAloud.${USER}`)
  speechPreviews.length = 0
  callPreviews.length = 0
  stoppedPreviews.length = 0
  stoppedCalls.length = 0
  changeVoiceKey = unanswered
  readVoiceKeys = unanswered
  queryClient.clear()
})

test('a server that announces the new screen puts one shared action above the voice tabs', () => {
  const html = show({ ...offer, settingsV2: true })
  const places = order(html, [
    'Voice settings',
    'Add connection',
    ...TABS,
    'Read aloud',
    'Dictation (microphone)',
  ])

  assert.ok(
    places.every((place) => place >= 0),
    html,
  )
  assert.deepEqual(
    places,
    [...places].sort((a, b) => a - b),
  )
  assert.equal(html.split('Add connection').length, 2)
  assert.equal(html.match(/role="tabpanel"/g)?.length, TABS.length)
  assert.equal(html.match(/hidden=""[^>]*role="tabpanel"/g)?.length, TABS.length - 1)
  assert.ok(html.includes('costs more'), html)
  assert.ok(!html.includes('Engine'), html)
})

test('audio permissions and Bot voices each belong to a single panel', async () => {
  const container = await mount({ ...offer, settingsV2: true, botVoice: true })
  const tools = 'Audio tools for Agents'
  const voices = "Agents' voices"

  for (const tab of [...TABS, TABS[0]]) {
    await click(tab)
    assert.equal(activePanel().includes(tools), tab === 'Audio tools', tab)
    assert.equal(activePanel().includes(voices), tab === 'Reading and dictation', tab)
    assert.equal(container.textContent?.split(tools).length, 2)
    assert.equal(container.textContent?.split(voices).length, 2)
  }
})

test('a fixed dictation model is named once without a selector or unrelated Muse notice', async () => {
  const container = await mount(
    {
      ...offer,
      settingsV2: true,
      dictation: { providers: ['meta'], museTerms: 2 },
      modelCatalog: {
        version: 1,
        dictationModels: { openai: 'gpt-transcribe' },
        tts: [],
        stt: [
          { provider: 'openai', model: 'gpt-transcribe', funding: 'personal' },
          { provider: 'meta', model: 'muse-voice-transcribe-1.0', funding: 'personal' },
        ],
      },
    },
    [key('openai')],
  )

  assert.equal(activePanel().split('GPT-Transcribe').length, 2)
  assert.doesNotMatch(activePanel(), /notice about Meta|terms for Muse|accept this notice/i)
  assert.equal(container.querySelector('[role="combobox"][aria-label="Model"]'), null)
})

test('the old server does not imply a specific dictation model', async () => {
  await mount({ ...offer, settingsV2: true }, [key('openai')])
  assert.match(activePanel(), /Not reported/)
  assert.doesNotMatch(activePanel(), /GPT-Transcribe|Whisper/)
})

test('the tools tab does not inherit the team Bot editor or grant access on connection', async () => {
  queryClient.setQueryData(at('audio-tools', 'elevenlabs'), {
    enabled: false,
    tools: [],
    bots: { mode: 'all', except: [] },
    skill: false,
  })
  const container = await mount(
    {
      ...offer,
      settingsV2: true,
      botVoiceAreas: { version: 1, maxBots: 50, tuning: { readAloud: [], live: [] } },
      audioTools: {
        services: ['elevenlabs'],
        tools: ['speech', 'sound_effects', 'clean_audio'],
        dailyLimit: 20,
      },
    },
    [key('elevenlabs')],
    'team',
  )

  await click('Audio tools')
  const editor = container.querySelector('aside')

  assert.ok(editor?.closest('[hidden]'))
  assert.match(activePanel(), /narrate a text, create a sound effect or remove noise/)
  assert.doesNotMatch(activePanel(), /Dictation \(microphone\)|Live conversation/)
  const toggle = container.querySelector('[role="tabpanel"]:not([inert]) [role="switch"]')

  assert.equal(toggle?.getAttribute('aria-checked'), 'false')
  await click('Live voice')
  assert.equal(editor.closest('[hidden]'), null)
  assert.doesNotMatch(activePanel(), /Audio tools for Agents/)
})

test('a server before it, or with its switch off, keeps the earlier screen', () => {
  for (const html of [show(offer), show({ ...offer, settingsV2: false })]) {
    assert.ok(html.includes('Engine'), html)
    for (const title of [TABS[0], TABS[2], 'Add connection', 'Audio tools for Agents'])
      assert.ok(!html.includes(title), title)
  }
})

test('a server without voice shows no block', () => {
  const html = show(null)

  for (const title of TABS) assert.ok(!html.includes(title), title)
})

test('without a key, reading and dictation show their defaults and keep the shortcut', async () => {
  const container = await mount({ ...offer, settingsV2: true })
  const html = container.innerHTML

  assert.ok(html.includes('Standard dictation'), html)
  assert.ok(html.includes('Included'), html)
  assert.ok(html.includes('This computer’s voice'), html)
  assert.ok(html.includes('Free'), html)
  assert.ok(html.includes('Needs connecting'), html)
  assert.ok(!html.includes('Paid to the provider, with your key'), html)
  assert.ok(html.includes('Coming soon'), html)
  assert.match(container.textContent ?? '', /Dictate in other apps/)
  await click('Live voice')
  assert.match(
    container.textContent ?? '',
    /Live conversation is not available on this server right now./,
  )
  assert.doesNotMatch(activePanel(), /Dictation \(microphone\)/)
  await click('Add connection')
  assert.match(dom.document.body.textContent ?? '', /No key/)
})

test('a working key is marked as paid and connected without exposing its suffix', async () => {
  const container = await mount({ ...offer, settingsV2: true, relay }, [key('openai')])
  let html = container.innerHTML

  assert.ok(html.includes('Paid to the provider, with your key'), html)
  await click('Live voice')
  html = container.innerHTML
  assert.ok(html.includes('Who answers the call'), html)
  assert.ok(html.includes('costs more'), html)
  assert.ok(!html.includes('not available on this server right now'), html)
  assert.match(container.textContent ?? '', /files and tool results/)
  await click('Add connection')
  const dialog = dom.document.querySelector('[role="dialog"]')

  assert.match(
    dialog?.textContent ?? '',
    /OpenAI.*Used for: Dictation, Live conversation.*Connected/s,
  )
  await click('OpenAI')
  assert.match(dialog?.textContent ?? '', /TestRemove/)
  assert.ok(dialog?.querySelector('input[type="password"]'))
  assert.doesNotMatch(dom.document.body.innerHTML, /f1x7/)
})

for (const [action, button] of [
  ['test', 'Test'],
  ['save', 'Save'],
  ['remove', 'Remove'],
]) {
  test(`a pending key ${action} survives folding the row and reopening the dialog`, async () => {
    const reply = Promise.withResolvers<ReturnType<typeof key> | undefined>()
    const requests: string[][] = []
    const saved = [key('openai')]
    const draft = 'fixture-draft'

    readVoiceKeys = async () => saved
    changeVoiceKey = (kind, provider, secret) => {
      requests.push([kind, provider, ...(secret ? [secret] : [])])

      return reply.promise
    }

    const container = await mount({ ...offer, settingsV2: true }, saved)
    const field = () =>
      connectionDialog()?.querySelector<HTMLInputElement>('input[type="password"]')
    const enterDraft = async () => {
      const input = field()

      assert.ok(input)
      await act(() => {
        Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set?.call(
          input,
          draft,
        )
        input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      })
    }
    const assertBlocked = async () => {
      assert.equal(field()?.value, '')
      await enterDraft()
      for (const label of ['Test', 'Save', 'Remove']) {
        const control = Array.from(connectionDialog()?.querySelectorAll('button') ?? []).find(
          (item) => item.textContent?.startsWith(label),
        )

        assert.equal(control?.disabled, true, label)
        await click(label)
      }
      assert.equal(requests.length, 1)
    }

    await click('Add connection')
    await click('OpenAI')
    await enterDraft()
    await click(button)
    assert.deepEqual(requests, [[action, 'openai', ...(action === 'save' ? [draft] : [])]])
    assert.doesNotMatch(
      JSON.stringify(
        queryClient
          .getMutationCache()
          .getAll()
          .map((mutation) => mutation.state.variables),
      ),
      /fixture-draft/,
    )

    await click('OpenAI')
    assert.equal(field(), null)
    await click('OpenAI')
    await assertBlocked()
    await click('Close modal')
    assert.equal(field(), null)
    await act(async () => new Promise((resolve) => setTimeout(resolve, 200)))
    assert.equal(connectionDialog(), null)
    await click('Add connection', container)
    await click('OpenAI')
    await assertBlocked()
    await click('Close modal')
    if (action === 'remove') saved.splice(0, 1)
    await updateQueries(() => reply.resolve(saved[0]))
    await click('Add connection', container)
    await click('OpenAI')
    assert.equal(field()?.value, '')
    const text = connectionDialog()?.textContent ?? ''

    if (action === 'test') assert.match(text, /This key works\./)
    if (action === 'remove') assert.match(text, /No key/)
    if (action === 'save') assert.match(text, /Connected/)
    await enterDraft()
    assert.equal(
      Array.from(connectionDialog()?.querySelectorAll('button') ?? []).find(
        (item) => item.textContent === 'Save',
      )?.disabled,
      false,
    )
  })
}

test('previews use only the shown provider, voice, model and the localized sample or language', async () => {
  const choice = { model: 'eleven_v4_turbo', voice: 'fixture-voice' }
  const sample =
    "Hi, I'm Mexerica! I'm here to help you organize your day and bring your ideas to life."

  stored.set(`mexerica.voice.readAloud.${USER}`, 'elevenlabs')
  queryClient.setQueryData(at('speech-voices'), {
    elevenlabs: {
      models: [choice.model, 'eleven_v4'],
      voices: [choice.voice],
      chosen: choice,
    },
  })
  const container = await mount(
    {
      ...offer,
      keys: [...offer.keys, 'elevenlabs'],
      tts: ['elevenlabs'],
      speechVoices: ['elevenlabs'],
      settingsV2: true,
      relay,
    },
    [key('openai'), key('elevenlabs')],
  )

  assert.ok(container.textContent?.includes(sample))
  await click('Listen to a preview')
  assert.deepEqual(speechPreviews, [['elevenlabs', sample, choice]])
  await click('Live voice')
  assert.equal(stoppedPreviews.length, 1)
  await updateQueries(noop)
  const preview = container.querySelector<HTMLButtonElement>('button[aria-label="Hear preview"]')

  assert.ok(preview)
  await act(async () => preview.click())
  assert.deepEqual(callPreviews, [['openai', 'marin', 'en', 'fixture-model']])
  await click('Transcription and translation')
  assert.equal(stoppedCalls.length, 1)
  assert.doesNotMatch(activePanel(), /Who answers the call/)
})

test('a server that offers no provider still shows what works without one', async () => {
  const container = await mount({ ...offer, settingsV2: true, stt: [], tts: [], keys: [] })
  const html = container.innerHTML

  assert.ok(html.includes('Dictation (microphone)'), html)
  assert.ok(html.includes('Standard dictation'), html)
  assert.ok(html.includes('This computer’s voice'), html)
  assert.ok(!html.includes('Needs connecting'), html)
  assert.ok(!html.includes('Add connection'), html)
  await click('Live voice')
  assert.match(
    container.textContent ?? '',
    /Live conversation is not available on this server right now./,
  )
})

test('transcription has no file control and preserves the unavailable and retention notices', async () => {
  const container = await mount({ ...offer, settingsV2: true })

  await click('Transcription and translation')
  assert.match(
    container.textContent ?? '',
    /Transcribing audio and video is not available on this server./,
  )
  assert.match(container.textContent ?? '', /Nothing is processed here/)
  assert.equal(container.querySelector('input[type="file"]'), null)
  await updateQueries(() => {
    queryClient.setQueryData(at('transcription', 'capabilities'), {
      version: 1,
      personalKey: true,
      managed: false,
      overage: false,
    })
    queryClient.setQueryData(at('transcription', 'keys'), [])
  })
  assert.match(container.textContent ?? '', /Mamute keeps the audio and the text for 7 days/)
  await click('Add connection')
  await click('Mamute')
  const dialog = dom.document.querySelector('[role="dialog"]')

  assert.match(dialog?.textContent ?? '', /Used for: Transcribe audio and video/)
  assert.equal(dialog?.querySelectorAll('input[type="password"]').length, 1)
})

test('Deepgram uses one account for both tabs and a retired key stays removable', async () => {
  queryClient.setQueryData(at('transcription', 'capabilities'), {
    version: 1,
    personalKey: true,
    managed: false,
    overage: false,
    choice: { providers: ['mamute', 'deepgram'], sources: ['whatsapp', 'files', 'meetings'] },
  })
  queryClient.setQueryData(at('transcription', 'keys'), [key('deepgram')])
  await mount({ ...offer, settingsV2: true, dictation: { providers: ['deepgram'] } })
  await click('Add connection')
  await click('Deepgram')
  const dialog = dom.document.querySelector('[role="dialog"]')

  assert.match(dialog?.textContent ?? '', /Used for: Dictation, Transcribe audio and video/)
  assert.match(dialog?.textContent ?? '', /Get a Deepgram key/)
  assert.equal(dialog?.querySelectorAll('input[type="password"]').length, 1)
  await updateQueries(() => {
    queryClient.setQueryData(at('capabilities'), { ...offer, settingsV2: true })
    queryClient.setQueryData(at('transcription', 'capabilities'), {
      version: 1,
      personalKey: false,
      managed: true,
      overage: false,
    })
  })
  assert.match(dialog?.textContent ?? '', /Deepgram.*Remove/s)
  assert.doesNotMatch(dialog?.textContent ?? '', /Get a Deepgram key|f1x7/)
  assert.equal(dialog?.querySelector('input[type="password"]'), null)
  await updateQueries(() => queryClient.setQueryData(at('transcription', 'keys'), []))
  assert.doesNotMatch(dialog?.textContent ?? '', /Deepgram/)
})

test('no visible word of jargon on the new screen', () => {
  const html = show({ ...offer, settingsV2: true, relay }, [key('google')])

  for (const word of ['Engine', 'relay', 'STT', 'TTS', 'US$']) assert.ok(!html.includes(word), word)
})

test("the Bots' voices row shows only where the server keeps a voice per Bot", () => {
  assert.ok(!show({ ...offer, settingsV2: true }).includes('Agents&#x27; voices'))
  assert.ok(show({ ...offer, settingsV2: true, botVoice: 1 }).includes('Agents&#x27; voices'))
})

test('only active Bots owned by the signed-in person are targets for the new voice areas', () => {
  const bot = {
    sessionId: 'fixture',
    avatar: 'fixture',
    isOwner: true,
    title: 'Bot',
    firstMessage: '',
    messageCount: 0,
    createdAt: '',
    lastActiveAt: '',
  }

  assert.equal(ownsVoiceBot(USER, bot), true)
  assert.equal(ownsVoiceBot(USER, { ...bot, isOwner: false, canManage: true }), false)
  assert.equal(ownsVoiceBot(USER, { ...bot, isOwner: undefined }), false)
  assert.equal(ownsVoiceBot(USER, { ...bot, archivedAt: 'before' }), false)
  assert.equal(ownsVoiceBot(USER, { ...bot, group: true }), false)
})

test('one refused Bot does not undo successful saves; Undo sends each successful Bot’s returned revision', async () => {
  const originalBatch = window.api.mexericaSaveBotVoiceAreaBatch
  const originalSave = window.api.mexericaSaveBotVoiceArea
  const received: unknown[] = []
  const newValue = { transcription: true, translation: true }

  window.api.mexericaSaveBotVoiceAreaBatch = async (...args) => {
    received.push(args)

    return {
      results: [
        {
          ok: true,
          botId: 'first',
          view: { value: newValue, revision: 'after', inherited: false },
          before: null,
        },
        { ok: false, botId: 'second', code: 'bot_voice_conflict' },
      ],
    }
  }
  window.api.mexericaSaveBotVoiceArea = async (...args) => {
    received.push(args)

    return {
      view: {
        value: { transcription: false, translation: false },
        revision: 'restored',
        inherited: true,
      },
      before: newValue,
    }
  }
  try {
    const bots = [
      { botId: 'first', ifRevision: 'first-r0' },
      { botId: 'second', ifRevision: 'second-r0' },
    ]
    const result = await applyBotArea(USER, 'team', 'tools', newValue, bots)
    const undone = await undoBotArea(
      USER,
      'team',
      'tools',
      result.filter((entry) => entry.ok),
    )

    assert.deepEqual(
      undone.map((outcome) => outcome.status),
      ['fulfilled'],
    )
    assert.deepEqual(received, [
      ['team', 'tools', { value: newValue, bots }],
      ['team', 'first', 'tools', { value: null, ifRevision: 'after' }],
    ])
  } finally {
    window.api.mexericaSaveBotVoiceAreaBatch = originalBatch
    window.api.mexericaSaveBotVoiceArea = originalSave
  }
})

const draftTeam = 'draft-team'
const draftBot = 'draft-bot'
const beforeRead: ReadAloud = {
  enabled: true,
  choice: { provider: 'elevenlabs', model: 'eleven_v4', voice: 'FixtureVoice0001' },
}
const beforeView = { value: beforeRead, revision: 'r0', inherited: false, reserve: null }
const saveReserve: ReadReserveChange = {
  primaryProvider: 'elevenlabs',
  choice: { provider: 'google', model: 'gemini-3.8-flash-tts', voice: 'Kore' },
  acceptedNoticeVersion: 1,
}

function ReserveDraftProbe({ single }: { single: boolean }) {
  const scope = useBotArea(USER, draftTeam, 'readAloud', draftBot, single, 1)
  const { value, edit, apply, edited, reservePrimaryPending } = useBotAreaEdit({
    userId: USER,
    teamId: draftTeam,
    area: 'readAloud',
    bot: single ? ({ sessionId: draftBot } as never) : undefined,
    view: single ? scope.data : undefined,
    initialView: beforeView,
    slots: [{ botId: draftBot, ifRevision: 'r0' }],
    reserveVersion: 1,
    listed: 1,
  })

  return (
    <>
      <output>{edited ? `Draft: ${value.choice?.voice}` : 'No draft'}</output>
      <output>{reservePrimaryPending ? 'Save primary first' : 'Reserve allowed'}</output>
      <button
        type="button"
        onClick={() =>
          edit({
            enabled: true,
            choice: { provider: 'elevenlabs', model: 'eleven_v4', voice: 'FixtureVoice0002' },
          })
        }
      >
        Change voice
      </button>
      <button type="button" onClick={() => edit({ enabled: true, choice: saveReserve.choice })}>
        Change service
      </button>
      <button type="button" onClick={() => void apply(undefined, saveReserve)}>
        Save reserve
      </button>
      <button type="button" onClick={() => void apply(value)}>
        Save voice
      </button>
    </>
  )
}

async function mountReserveDraft(single: boolean) {
  queryClient.setQueryData(
    [...at('bot-areas', draftTeam, 'readAloud', 'bot', draftBot), 1],
    beforeView,
  )
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  mounted = root
  await act(async () => root.render(createElement(ReserveDraftProbe, { single })))

  return container
}

test('saving only a reserve keeps the primary voice draft and rebases it on the returned revision', async () => {
  const original = window.api.mexericaSaveBotVoiceArea
  const writes: unknown[] = []

  window.api.mexericaSaveBotVoiceArea = async (_team, _bot, _area, change) => {
    writes.push(change)

    return {
      view: {
        ...beforeView,
        value: 'value' in change ? change.value : beforeRead,
        revision: `r${writes.length}`,
      },
      before: beforeRead,
      beforeReserve: null,
    }
  }
  try {
    const ui = await mountReserveDraft(true)

    await click('Change voice', ui)
    await click('Save reserve', ui)
    await updateQueries(noop)
    assert.ok(ui.textContent.includes('Draft: FixtureVoice0002'))
    await click('Save voice', ui)
    assert.deepEqual(writes, [
      { reserve: saveReserve, ifRevision: 'r0' },
      {
        value: {
          enabled: true,
          choice: { provider: 'elevenlabs', model: 'eleven_v4', voice: 'FixtureVoice0002' },
        },
        ifRevision: 'r1',
      },
    ])
  } finally {
    window.api.mexericaSaveBotVoiceArea = original
  }
})

for (const single of [true, false]) {
  test(`reserve activation waits for the new primary to be saved (${single ? 'one Bot' : 'All'})`, async () => {
    const originalSingle = window.api.mexericaSaveBotVoiceArea
    const originalBatch = window.api.mexericaSaveBotVoiceAreaBatch
    let writes = 0
    const unexpected = async () => {
      writes++

      return null
    }

    window.api.mexericaSaveBotVoiceArea = unexpected
    window.api.mexericaSaveBotVoiceAreaBatch = unexpected
    try {
      const ui = await mountReserveDraft(single)

      await click('Change service', ui)
      assert.ok(ui.textContent.includes('Save primary first'))
      await click('Save reserve', ui)
      assert.equal(writes, 0)
      assert.ok(ui.textContent.includes('Draft: Kore'))
    } finally {
      window.api.mexericaSaveBotVoiceArea = originalSingle
      window.api.mexericaSaveBotVoiceAreaBatch = originalBatch
    }
  })
}

test('dictation on this computer shows with no voice on the server, and only where the app has it', async () => {
  const listed = async () => {
    const groups: string[] = []
    const Nav = () => {
      const items = useVoiceSettingsNav(settingsNavGroups('user'), USER)

      groups.splice(
        0,
        groups.length,
        ...items.flatMap((group) => group.items.map(({ key }) => key)),
      )

      return null
    }
    const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)

    await act(async () => root.render(createElement(Nav)))
    await updateQueries(() => {})
    await act(() => root.unmount())

    return groups.includes('account.voice')
  }

  for (const [state, shown] of [
    ['off', false],
    ['missing', true],
  ] as const) {
    localDictation = async () => ({ state, bytes: 200e6 })
    queryClient.removeQueries({ queryKey: LOCAL_DICTATION_KEY })
    for (const voice of [null, { ...offer, stt: [] }]) {
      const screen = await mount(voice)

      await updateQueries(() => {})
      assert.equal(screen.textContent?.includes('On this computer'), shown)
      await act(() => mounted?.unmount())
      mounted = undefined
    }
    seed(null)
    assert.equal(await listed(), shown)
  }
  localDictation = unanswered
  queryClient.removeQueries({ queryKey: LOCAL_DICTATION_KEY })
})
