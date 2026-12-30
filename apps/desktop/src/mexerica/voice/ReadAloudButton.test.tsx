// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { afterEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import { atlasError, decideErrorToast, safeApiErrorDescription } from '../../api/errors'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const spoken: string[] = []
const descriptions: string[] = []
const area = { value: { enabled: true, choice: { provider: 'google' } }, revision: 'one' }
const tooLarge = atlasError({ code: 'voice_audio_too_large', message: 'Provider output too large' })
const interrupted = atlasError({
  code: 'voice_audio_interrupted',
  message: 'The audio was interrupted',
})
const sizeHint = 'This audio is too large to play. You can still read the reply in the chat.'
const interruptedHint = 'The audio was interrupted, and you can still read the reply in the chat.'
const networkHint = 'Check your connection and try again.'
let scoped = false
let failure = tooLarge
let waitForStop = false
let stopped = 0
let rejectSpeech: ((error: Error) => void) | undefined

async function speak(path: string) {
  spoken.push(path)
  if (waitForStop)
    return new Promise<never>((_, reject) => {
      rejectSpeech = reject
    })
  throw failure
}

Object.assign(dom, {
  api: {
    mexericaSpeak: () => speak('account'),
    mexericaSpeakAsBot: () => speak('agent'),
    mexericaReadingStarted: async () => {},
    onMexericaStopReading: () => {},
    mexericaStopSpeaking: async () => {
      stopped++
    },
  },
})

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'owner' }) }))
mock.module('./own-voice-bots', () => ({ useOwnVoiceBot: () => scoped }))
mock.module('./use-voice', () => ({
  refreshVoiceCapabilities: () => {},
  useTranscriptionKeysQuery: () => ({}),
  useVoiceCapabilities: () => ({ tts: ['google'], botVoiceAreas: scoped }),
  useVoiceKeys: () => [{ provider: 'google', status: 'ok' }],
}))
mock.module('./use-bot-voice-areas', () => ({
  useBotArea: () => ({ data: area }),
  readBotArea: async () => area,
}))
mock.module('./use-bot-voice', () => ({ useBotVoice: () => ({}) }))
mock.module('./use-voice-reserve', () => ({ accountReserveFor: async () => undefined }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    apiError: (
      _title: string,
      error: unknown,
      opts?: { safeDescription?: (code: string | undefined) => string },
    ) => {
      if (opts?.safeDescription) {
        const description = safeApiErrorDescription(error, opts.safeDescription, networkHint)

        if (description) descriptions.push(description)
      } else {
        const decision = decideErrorToast(error)

        if (decision.action === 'show') descriptions.push(decision.description)
      }
    },
  },
}))

const { createRoot } = await import('react-dom/client')
const { ReadAloudButton } = await import('./ReadAloudButton')
const { saveReadAloudVoice } = await import('./read-aloud')
const container = dom.document.createElement('div')
const line = 'The complete reply stays available here. '.repeat(120)
const bot = { teamId: 'team', sessionId: 'agent' }
let root: ReturnType<typeof createRoot>

dom.document.body.append(container)

async function mount() {
  saveReadAloudVoice('owner', 'google')
  root = createRoot(container as unknown as HTMLElement)
  await act(async () =>
    root.render(
      <>
        <p>{line}</p>
        <ReadAloudButton text={line} bot={bot} />
      </>,
    ),
  )
}

async function click(label = 'Read aloud') {
  const button = container.querySelector(`[aria-label="${label}"]`)

  assert.ok(button instanceof dom.HTMLButtonElement, label)
  await act(async () => button.click())
}

afterEach(async () => {
  await act(async () => root.unmount())
  descriptions.length = 0
  spoken.length = 0
  scoped = false
  failure = tooLarge
  waitForStop = false
  rejectSpeech = undefined
  stopped = 0
})

test.each([
  ['oversized account audio', false, tooLarge, sizeHint],
  ['oversized agent audio', true, tooLarge, sizeHint],
  ['interrupted account audio', false, interrupted, interruptedHint],
  ['interrupted agent audio', true, interrupted, interruptedHint],
] as const)(
  '%s keeps the written reply and stops after one request',
  async (_kind, enabled, error, hint) => {
    scoped = enabled
    failure = error
    await mount()
    await click()
    assert.deepEqual(descriptions, [hint])
    assert.deepEqual(spoken, [scoped ? 'agent' : 'account'])
    assert.equal(container.querySelector('p')?.textContent, line)
    assert.ok(container.querySelector('[aria-label="Read aloud"]'))
  },
)

test('a bad text or an offline voice keeps its own explanation', async () => {
  scoped = true
  failure = atlasError({ code: 'voice_text_invalid', message: 'Empty text' })
  await mount()
  await click()
  failure = new Error('Failed to fetch')
  await click()
  assert.deepEqual(descriptions, ['Something went wrong', networkHint])
})

test('stopping cancels once and discards a late interruption', async () => {
  waitForStop = true
  await mount()
  await click()
  await click('Stop reading')
  assert.ok(rejectSpeech)
  await act(async () => rejectSpeech?.(interrupted))
  assert.equal(stopped, 1)
  assert.deepEqual(spoken, ['account'])
  assert.deepEqual(descriptions, [])
})
