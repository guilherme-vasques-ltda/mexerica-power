import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { VoicePhase } from '../../components/agent/panel/useVoiceDictation'
import type { ReactNode } from 'react'

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
mock.module('../../components/channels/ChannelFiles', () => ({ PushedFiles: () => null }))

// The microphone: `phase` is where the take is, `land` brings its words.
let phase: VoicePhase = { kind: 'idle' }
let land: ((text: string, options: { send: boolean }) => void) | undefined
let asked: { send?: boolean } | undefined

mock.module('../../components/agent/panel/useVoiceDictation', () => ({
  useVoiceDictation: (options: { teamId?: string; onText: typeof land }) => {
    land = options.onText

    return {
      available: Boolean(options.teamId),
      phase,
      elapsedMs: 0,
      levels: [],
      start: () => {},
      cancel: () => {},
      stop: (how?: { send?: boolean }) => {
        asked = how
      },
    }
  },
}))

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
// The secrets saved, on the Bot's computer or in the Vault.
const saved: string[] = []

Object.assign(dom, {
  api: {
    onAgentEvent: () => () => {},
    agentStart: async () => {},
    agentSaveSecret: async (_session: string, _name: string, value: string) => {
      saved.push(value)

      return { path: '/run/secret' }
    },
    vaultStatus: async () => ({
      thisDeviceId: 'mac',
      devices: [{ id: 'mac', state: 'enrolled' }],
    }),
    vaultItems: async () => [],
    vaultSet: async (_name: string, value: string) => void saved.push(value),
  },
})

const { createRoot } = await import('react-dom/client')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { DecisionToolPart } = await import('../../components/agent/panel/ConnectCard')
const { ConnectCardContext } = await import('../../components/agent/panel/connectCardContext')
const { questionPart } = await import('../../components/agent/panel/openQuestionParts')
const { matchInputRequest, requestQuestion } =
  await import('../../components/agent/panel/replyTarget')
const { BotChatQuestion } = await import('../../components/channels/BotChatQuestions')
const { atRevision } = await import('../../mexerica/decision-revision')
const { DecisionCard } = await import('./DecisionCard')

const ask = (extra: Partial<AgentInputRequest> = {}): AgentInputRequest => ({
  id: 'q',
  category: 'preference',
  question: 'Where do we publish?',
  options: ['Site', 'Newsletter'],
  multiSelect: true,
  askedAt: '2026-12-20T12:00:00Z',
  status: 'open',
  ...extra,
})
const several = (questions: [string, string[]][], extra: Partial<AgentInputRequest> = {}) =>
  ask({
    question: 'The guide',
    options: undefined,
    multiSelect: undefined,
    questions: questions.map(([question, options]) => ({ question, options, multiSelect: false })),
    ...extra,
  })

// Every answer, with the revision it names, as it leaves for the server.
const sent: DecisionAnswer[] = []
const send = (answer: DecisionAnswer, request: AgentInputRequest) =>
  void sent.push(atRevision(answer, request))
/** The stored card of the conversation, which keeps the question as it was first asked. */
let stored: AgentInputRequest

const inChat = (request: AgentInputRequest, open = [requestQuestion(request)]) =>
  createElement(
    ConnectCardContext.Provider,
    {
      value: {
        send: () => true,
        answer: (answer, card) => void sent.push(atRevision(answer, matchInputRequest(card, open))),
        saveSecret: async (_name, value) => {
          saved.push(value)

          return '/run/secret'
        },
        openQuestions: open,
      },
    },
    createElement(DecisionToolPart, {
      part: questionPart(requestQuestion(stored)),
      now: 0,
      teamId: 'team',
      canReply: true,
    }),
  )
const inBotChat = (request: AgentInputRequest) =>
  createElement(BotChatQuestion, {
    request: { sessionId: 's', title: 'Task', inputRequest: request },
    teamId: 'team',
    dismissible: true,
    onAnswer: (answer: DecisionAnswer) => send(answer, request),
  })
const inInbox = (request: AgentInputRequest) =>
  createElement(DecisionCard, {
    teamId: 'team',
    conversation: { sessionId: 's', title: 'Task', canManage: true } as AgentConversation,
    bot: undefined,
    request,
    keys: true,
    onAnswer: (answer) => send(answer, request),
    onSnooze: () => {},
    onDismiss: () => {},
    onOpenSource: () => {},
  })
const surfaces = { inChat, inBotChat, inInbox }

const box = dom.document.createElement('div')
const root = createRoot(box as unknown as HTMLElement)

dom.document.body.append(box)
const show = (node: ReactNode) =>
  act(async () =>
    root.render(createElement(QueryClientProvider, { client: queryClient }, node ?? null)),
  )
const buttons = () => [...box.querySelectorAll('button')]
const tap = (label: string, at = 0) =>
  act(async () =>
    buttons()
      .filter((b) => b.textContent?.endsWith(label))
      [at]?.click(),
  )
const fields = () => [...box.querySelectorAll('input')]
const type = (words: string, at = 0) =>
  act(async () => {
    const field = fields()[at]!

    field.focus()
    Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
      field,
      words,
    )
    field.dispatchEvent(new dom.Event('input', { bubbles: true }))
  })
const press = (key: string) =>
  act(async () => dom.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true })))
const picked = () =>
  buttons()
    .filter((b) => b.getAttribute('aria-checked') === 'true')
    .map((b) => b.textContent)
const words = () => fields().map((field) => field.value)
/** Types on where the caret is, as keys do; with no caret in a field they go nowhere. */
const typeOn = async (more: string) => {
  const at = fields().findIndex((field) => field === dom.document.activeElement)

  if (at >= 0) await type(fields()[at]!.value + more, at)
}
/** Return pressed where the caret is: in a field, it sends the field's own form. */
const pressReturn = () =>
  act(async () => {
    const caret = dom.document.activeElement
    const key = new dom.KeyboardEvent('keydown', { key: 'Enter', bubbles: true, cancelable: true })

    caret?.dispatchEvent(key)
    if (!key.defaultPrevented && caret instanceof dom.HTMLInputElement)
      caret.form?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }))
    await Bun.sleep(5)
  })
const CHANGED = 'The Agent changed this question. Read it again before you answer.'
/** What the card says about the change, and what a screen reader heard since the last look. */
const told = () => {
  const region = dom.document.querySelector('.sr-only[role=status]')
  const heard = region?.textContent ?? ''

  if (region) region.textContent = ''

  return [box.querySelector('[data-question-changed]')?.textContent ?? '', heard]
}
const canSend = () => buttons().some((b) => b.textContent === 'Send' && !b.disabled)

beforeEach(async () => {
  sent.length = 0
  phase = { kind: 'idle' }
  asked = undefined
  await show(null)
  told()
  // Whatever the last test pressed is over: typing here sets the text without its keys.
  dom.document.body.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'a', bubbles: true }))
})

for (const [name, surface] of Object.entries(surfaces))
  for (const category of ['preference', 'approval'] as const) {
    test(`${name}: once the Bot changes ${category} question, nothing picked is sent for it`, async () => {
      stored = ask({ category })
      await show(surface(stored))
      await tap('Site')
      // The same question read again keeps what was picked.
      await show(surface(ask({ category })))
      assert.deepEqual(picked(), ['Site'])
      assert.deepEqual(told(), ['', ''])

      const next = ask({ category, question: 'What do we delete?', revision: 1 })

      await show(surface(next))
      assert.match(box.textContent ?? '', /What do we delete\?/)
      assert.deepEqual(picked(), [])
      assert.deepEqual(told(), [CHANGED, CHANGED])
      await tap('Send')
      assert.deepEqual(sent, [])
      await tap('Newsletter')
      assert.deepEqual(told(), ['', ''])
      await tap('Send')
      assert.deepEqual(sent, [{ choices: ['Newsletter'], revision: 1 }])
    })

    test(`${name}: the words typed for ${category} stay, and only a new press sends them`, async () => {
      for (const multiSelect of [true, false]) {
        sent.length = 0
        await show(null)
        stored = ask({ category, multiSelect })
        await show(surface(stored))
        await tap('Other…')
        await type('Only the part about Pomar')
        assert.ok(dom.document.activeElement === fields()[0])
        await show(
          surface(ask({ category, multiSelect, options: ['Drafts', 'Photos'], revision: 1 })),
        )
        assert.deepEqual(words(), ['Only the part about Pomar'])
        // Return or a digit pressed for the old question finds no field and no option.
        assert.ok(dom.document.activeElement === dom.document.body)
        assert.deepEqual(told(), [CHANGED, CHANGED])
        await press('1')
        await pressReturn()
        assert.deepEqual(sent, [])
        await tap('Send')
        assert.deepEqual(sent, [{ text: 'Only the part about Pomar', revision: 1 }])
      }
    })
  }

test('the words of a form stay with their question, and a pick beside them goes', async () => {
  const cover: [string, string[]] = ['Which cover?', ['Square', 'Stalls']]
  const title: [string, string[]] = ['Which title?', ['Fair', 'Market']]

  await show(inInbox(several([cover, title])))
  await tap('Stalls')
  await tap('Other…', 1)
  await type('Pomar in spring')
  await show(inInbox(several([title, cover], { revision: 1 })))
  assert.deepEqual([picked(), words(), canSend()], [[], ['Pomar in spring'], false])
  assert.match(box.querySelector('fieldset')?.textContent ?? '', /Which title/)
  // Worded in another way, in the same place.
  await show(inInbox(several([['A title?', title[1]], cover], { revision: 2 })))
  assert.deepEqual(words(), ['Pomar in spring'])
  assert.ok(box.querySelector('fieldset')?.querySelector('input'))
  // One question left, which a click answers: its keys rest while the words are in their field.
  await show(inInbox(several([['A title?', title[1]]], { revision: 3 })))
  assert.deepEqual(words(), ['Pomar in spring'])
  await press('1')
  assert.deepEqual(sent, [])
  await tap('Send')
  assert.deepEqual(sent, [{ text: 'Pomar in spring', revision: 3 }])
})

test('a changed question warns about typed words even after leaving the field', async () => {
  for (const surface of Object.values(surfaces)) {
    await show(null)
    stored = ask()
    await show(surface(stored))
    await tap('Other…')
    await type('Pomar')
    await act(async () => fields()[0]!.blur())
    await show(surface(ask({ question: 'Which site?', revision: 1 })))
    assert.deepEqual(words(), ['Pomar'])
    assert.deepEqual(told(), [CHANGED, CHANGED])
    await pressReturn()
    assert.deepEqual(sent, [])
  }
})

test('a card where nothing was picked, typed or under way changes without a word', async () => {
  for (const surface of Object.values(surfaces))
    for (const multiSelect of [true, false]) {
      await show(null)
      stored = ask({ multiSelect })
      await show(surface(stored))
      await show(surface(ask({ multiSelect, question: 'What do we delete?', revision: 1 })))
      assert.match(box.textContent ?? '', /What do we delete/)
      assert.deepEqual(told(), ['', ''])
    }
})

test('a question that gets options shows them alone, unless it was being answered in words', async () => {
  const cover: [string, string[]] = ['Which cover?', ['Square', 'Stalls']]
  const title: [string, string[]] = ['Which title?', []]
  const now = [cover, ['Which title?', ['Fair', 'Market']]] as [string, string[]][]

  await show(inInbox(several([cover, title])))
  assert.equal(fields().length, 1)
  await show(inInbox(several(now, { revision: 1 })))
  assert.equal(fields().length, 0)
  assert.deepEqual(told(), ['', ''])
  // Alone on its card, its keys choose.
  await show(inInbox(several([now[1]!], { revision: 2 })))
  await press('1')
  assert.deepEqual(sent, [{ choices: ['Fair'], revision: 2 }])

  await show(null)
  await show(inInbox(several([cover, title])))
  await type('Pomar in spring')
  await show(inInbox(several(now, { revision: 1 })))
  assert.deepEqual(words(), ['Pomar in spring'])

  await show(null)
  await show(inInbox(several([cover, title])))
  phase = { kind: 'recording', startedAt: 0 }
  await show(inInbox(several([cover, title])))
  await show(inInbox(several(now, { revision: 1 })))
  phase = { kind: 'idle' }
  await act(async () => land?.('Pomar in autumn', { send: false }))
  assert.deepEqual(words(), ['Pomar in autumn'])
})

test('the Inbox names the keys of a field only while it has the caret', async () => {
  const hints = () => box.querySelector('footer')?.textContent ?? ''

  await show(inInbox(ask({ multiSelect: false })))
  assert.match(hints(), /Choose/)
  await tap('Other…')
  assert.match(hints(), /Send.*Close/)
  await type('Only one')
  await show(inInbox(ask({ multiSelect: false, question: 'What do we delete?', revision: 1 })))
  assert.doesNotMatch(hints(), /Send|Close|Choose/)
  await act(async () => fields()[0]?.focus())
  assert.match(hints(), /Send.*Close/)
})

test('a question that closes, or is not listed for a moment, changes nothing typed', async () => {
  stored = ask({ revision: 2 })
  await show(inChat(stored))
  await tap('Site')
  await show(inChat(stored, []))
  await show(inChat(stored))
  assert.deepEqual(picked(), ['Site'])
})

test('a reason for dismissing stays as it is typed', async () => {
  await show(inInbox(ask()))
  await tap('Dismiss')
  await type('Not now, after the fair')
  await show(inInbox(ask({ question: 'What do we delete?', revision: 1 })))
  assert.deepEqual(words(), ['Not now, after the fair'])
})

test('words dictated to be sent stay in the field when the question changed meanwhile', async () => {
  for (const changed of [false, true]) {
    sent.length = 0
    phase = { kind: 'idle' }
    await show(null)
    await show(inInbox(ask()))
    await tap('Other…')
    phase = { kind: 'recording', startedAt: 0 }
    await show(inInbox(ask({})))
    // ↑, the last button of the bar.
    await act(async () =>
      box
        .querySelector<HTMLElement>('[data-card-answer-field]')!
        .querySelectorAll('button')[2]
        ?.click(),
    )
    assert.deepEqual(asked, { send: true })
    if (changed) await show(inInbox(ask({ question: 'What do we delete?', revision: 1 })))
    phase = { kind: 'idle' }
    await act(async () => land?.('Both of them', { send: true }))
    assert.deepEqual(sent, changed ? [] : [{ text: 'Both of them' }])
    assert.deepEqual(words(), ['Both of them'])
  }
})

test('a secret typed for the question as it was is not kept', async () => {
  const secret = (extra: Partial<AgentInputRequest> = {}) =>
    ask({
      category: 'credential',
      question: 'The key of the site',
      options: undefined,
      multiSelect: undefined,
      secretName: 'API_KEY',
      ...extra,
    })

  for (const surface of Object.values(surfaces))
    for (const secretDestination of [undefined, 'vault'] as const) {
      await show(null)
      stored = secret({ secretDestination } as Partial<AgentInputRequest>)
      await show(surface(stored))
      await type('hunt')
      await show(surface({ ...stored }))
      assert.deepEqual(words(), ['hunt'])
      assert.deepEqual(told(), ['', ''])
      await show(surface({ ...stored, question: 'The key of the newsletter', revision: 1 }))
      assert.deepEqual(words(), [''])
      assert.deepEqual(told(), [CHANGED, CHANGED])
      // The rest of it, and Return, still on their way.
      await typeOn('er2')
      await pressReturn()
      assert.deepEqual(words(), [''])
      assert.deepEqual(saved, [])
      await type('hunter3')
      assert.deepEqual(told(), ['', ''])
      await pressReturn()
      assert.deepEqual(saved.splice(0), ['hunter3'])
      sent.length = 0
      assert.deepEqual(sent, [])
    }
})
