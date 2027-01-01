import assert from 'node:assert/strict'

import { afterEach, beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { UserInfo } from '../../types'

const dom = new Window({ url: 'http://localhost/' })

let said = ''
let failure: Error | undefined
let live = 0
let copied: string[] = []
let clipboardWorks = true

class FakeRecorder {
  static readonly isTypeSupported = () => true
  state = 'inactive'
  mimeType = 'audio/webm'
  ondataavailable: ((event: { data: Blob }) => void) | null = null
  onstop: (() => void) | null = null
  start() {
    this.state = 'recording'
  }
  stop() {
    this.state = 'inactive'
    this.ondataavailable?.({ data: new Blob([said]) })
    this.onstop?.()
  }
}

Object.defineProperty(dom.navigator, 'mediaDevices', {
  value: {
    getUserMedia: async () => {
      live += 1

      return {
        getTracks: () => [
          {
            stop: () => {
              live -= 1
            },
          },
        ],
      }
    },
  },
})
Object.defineProperty(dom.navigator, 'clipboard', {
  value: {
    writeText: async (text: string) => {
      if (!clipboardWorks) throw new Error('denied')
      copied.push(text)
    },
  },
})
Object.defineProperty(dom, 'matchMedia', {
  value: () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} }),
})
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  localStorage: dom.localStorage,
  navigator: dom.navigator,
  Element: dom.Element,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  MediaRecorder: FakeRecorder,
  AudioContext: undefined,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: (run: () => void) => setTimeout(run, 0),
  cancelAnimationFrame: clearTimeout,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
mock.module('../../lib/analytics', () => ({ trackError: () => {} }))
mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../voice/use-dictation-transcriber', () => ({
  useOwnKeyDictation: () => async () => true,
  usePersonalDictation: () => ({ offered: false, held: async () => null }),
  useDictationTranscriber: () => async (_team: string, file: { bytes: Uint8Array }) => {
    if (failure) throw failure

    return { text: new TextDecoder().decode(file.bytes), language: 'en' }
  },
}))

const { createRoot } = await import('react-dom/client')
const { ToastProvider } = await import('../../components/ui/ToastProvider')
const { toastManager } = await import('../../components/ui/toast')
const { DecisionOptions } = await import('../../components/agent/panel/DecisionOptions')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')

const container = dom.document.createElement('div')

dom.document.body.append(container)
let root: ReturnType<typeof createRoot>
let sent: DecisionAnswer[]
let revision: number

const COLOR = 'Which color for the cover?'
const DEADLINE = 'Which deadline?'
const FORMAT = 'Which format?'

/** The card once the Agent asks `questions`, each time a new version of the same request. */
const ask = (...questions: string[]) =>
  act(async () => {
    revision += 1
    root.render(
      <CurrentUserContext.Provider value={{ id: 'ana' } as UserInfo}>
        <ToastProvider>
          <DecisionOptions
            questions={questions.map((question) => ({ question, options: [], multiSelect: false }))}
            disabled={false}
            typeable
            revision={revision}
            unsent={{ id: 'request', scope: 'request', of: String(revision) }}
            voiceTeamId="team"
            onSubmit={(answer) => sent.push(answer)}
          />
        </ToastProvider>
      </CurrentUserContext.Provider>,
    )
  })
const settle = () =>
  act(async () => {
    await new Promise((done) => setTimeout(done, 20))
  })
const named = (name: string) =>
  [...dom.document.querySelectorAll('button')].filter(
    (button) => button.textContent === name || button.getAttribute('aria-label') === name,
  )
const press = async (name: string, at = 0) => {
  await act(async () => named(name)[at]!.click())
  await settle()
}
/** The words under each question, by its text. */
const answers = () =>
  Object.fromEntries(
    [...container.querySelectorAll('fieldset')].map((set) => [
      set.querySelector('legend span:not([aria-hidden])')?.textContent ?? '',
      set.querySelector('input')?.value,
    ]),
  )
const type = (words: string, at: number) =>
  act(async () => {
    const field = container.querySelectorAll('input')[at]!

    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      words,
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
const warned = () => container.querySelector('[data-question-changed]') !== null
const page = () => dom.document.body.textContent

beforeEach(() => {
  sent = []
  copied = []
  clipboardWorks = true
  failure = undefined
  revision = 0
  root = createRoot(container as unknown as HTMLElement)
})
afterEach(async () => {
  await act(async () => toastManager.close())
  await act(async () => root.unmount())
  assert.equal(live, 0, 'the microphone is off')
})

test('words dictated go with their question when the Agent only reorders them', async () => {
  await ask(COLOR, DEADLINE)
  await type('friday', 1)
  await press('Voice input')
  said = 'blue'
  await ask(DEADLINE, COLOR)
  assert.ok(warned())
  assert.deepEqual(
    [...container.querySelectorAll('fieldset')].map((set) => set.querySelector('input') === null),
    [false, true],
    'the recording shows under the question it is for',
  )
  await press('Stop and send')
  assert.deepEqual(answers(), { [DEADLINE]: 'friday', [COLOR]: 'blue' })
  assert.ok(warned(), 'the words arriving are no new look at the question')
  await type('thursday', 0)
  assert.ok(warned(), 'editing the deadline does not review the color')
  await type('green', 1)
  assert.equal(warned(), false)
})

test('words dictated for a question that is gone enter no other, and wait to be copied', async () => {
  await ask(COLOR, DEADLINE)
  await press('Voice input')
  said = 'blue'
  await press('Stop and send')
  assert.deepEqual(answers(), { [COLOR]: 'blue', [DEADLINE]: '' })

  await press('Voice input')
  said = 'dark blue'
  await ask(FORMAT, DEADLINE)
  await press('Stop and send')
  assert.deepEqual(answers(), { [FORMAT]: 'blue', [DEADLINE]: '' })
  assert.deepEqual(sent, [])
  assert.ok(warned())
  assert.match(page(), /dark blue/)
  clipboardWorks = false
  await press('Copy')
  assert.match(page(), /Could not copy/)
  clipboardWorks = true
  await press('Copy')
  assert.deepEqual(copied, ['dark blue'])
})

test('new dictation under the revised question confirms its words', async () => {
  await ask(COLOR, DEADLINE)
  await type('blue', 0)
  await ask(FORMAT, DEADLINE)
  await type('friday', 1)
  assert.equal(named('Send').length, 0)
  await press('Voice input')
  said = 'and square'
  await press('Stop and insert text')
  assert.equal(warned(), false)
  assert.deepEqual(sent, [])
  await press('Send')
  assert.deepEqual(sent, [{ questions: [{ text: 'blue and square' }, { text: 'friday' }] }])
})

test('trying a failed recording again follows the question it was made for', async () => {
  await ask(COLOR, DEADLINE)
  await press('Voice input')
  said = 'blue'
  failure = new Error('fetch failed')
  await press('Stop and insert text')
  failure = undefined
  await ask(FORMAT, DEADLINE)
  // Another one meanwhile, for the question now in that place.
  await press('Voice input')
  said = 'square'
  await press('Stop and insert text')
  await press('Try again')
  assert.deepEqual(answers(), { [FORMAT]: 'square', [DEADLINE]: '' })
  assert.match(page(), /blue/)
})

test('a recording whose question is taken off the card stops, and says so', async () => {
  await ask(COLOR, DEADLINE, FORMAT)
  await press('Voice input')
  await ask(DEADLINE, FORMAT)
  await settle()
  assert.equal(live, 0)
  assert.ok(warned())
  assert.match(page(), /Dictation stopped/)
  assert.deepEqual(answers(), { [DEADLINE]: '', [FORMAT]: '' })
})

test("a card's only question keeps the words in its field once reworded, still to be sent", async () => {
  await ask(COLOR)
  await press('Reply…')
  await press('Voice input')
  said = 'blue'
  await ask(FORMAT)
  await press('Stop and insert text')
  assert.equal(container.querySelector('input')?.value, 'blue')
  assert.ok(warned())
  assert.deepEqual(sent, [])
})

test('leaving the card while recording says nothing about a change', async () => {
  await ask(COLOR, DEADLINE)
  await press('Voice input')
  await act(async () => root.render(<ToastProvider>{null}</ToastProvider>))
  await settle()
  assert.doesNotMatch(page(), /Dictation stopped/)
})
