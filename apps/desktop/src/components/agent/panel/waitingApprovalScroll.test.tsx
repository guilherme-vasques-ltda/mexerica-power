import assert from 'node:assert/strict'

import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { afterEach, beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ToolApprovalDetails } from '../../../api/agent-chat-types'
import type { AgentApprovalCard } from '../../../api/agent-input-request'
import type { Tab } from './model'
import type { ReplyQuestion } from './replyTarget'
import type { Root } from 'react-dom/client'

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
Object.defineProperty(globalThis, 'ResizeObserver', {
  configurable: true,
  value: class {
    observe() {}
    unobserve() {}
    disconnect() {}
  },
})

let answers: string[]
let details: PromiseWithResolvers<ToolApprovalDetails>
let questions: ReplyQuestion[] | undefined
/** How much taller than CARD the card now is. */
let taller: number
const own: Record<string, unknown> = {
  agentNativeCuaSummary: () => details.promise,
  agentDecideToolApproval: (_session: string, id: string) => {
    answers.push(id)

    return Promise.resolve({ ok: true })
  },
}

// Every other bridge call stays pending.
Object.defineProperty(dom, 'api', {
  value: new Proxy(own, { get: (api, key: string) => api[key] ?? (() => new Promise(() => {})) }),
})

const { Conversation } = await import('./Conversation')
const { CardConversationContext, ConnectCardContext } = await import('./connectCardContext')
const { createRoot } = await import('react-dom/client')

const VIEW = 600
const CHAT = 2_000
const CARD = 200
const CALL = { call: { title: 'Can I see the screen of the fair laptop? (Computer)' } }
const waiting = (id: string): AgentApprovalCard => ({
  waitId: id,
  toolCallId: id,
  toolName: 'local_cua',
  askedAt: new Date(1).toISOString(),
  status: 'waiting',
  canAnswer: true,
  chatClosable: true,
})

let host: HTMLElement
let root: Root
const client = new QueryClient()

beforeEach(() => {
  answers = []
  questions = undefined
  taller = 0
  details = Promise.withResolvers()
  host = document.createElement('div')
  document.body.append(host)
  root = createRoot(host)
})
afterEach(async () => {
  await act(() => root.unmount())
  host.remove()
})

const card = () => host.querySelector('[data-decision-card]')
const view = () => host.querySelector<HTMLElement>('[data-quote-scroll-root]')!
const belowView = () => view().scrollHeight - view().scrollTop - VIEW
const jumpButton = () => host.querySelector<HTMLElement>('[title="Jump to latest"]')!
/** Past the frames and the last timer of a follow. */
const settle = () => act(() => Bun.sleep(200))
const arrive = () => act(async () => details.resolve(CALL))

/** A chat taller than its window; the card, once drawn, makes it taller still. */
function layOut(el: HTMLElement) {
  let top = 0
  const height = () => CHAT + (card() ? CARD + taller : 0)

  Object.defineProperties(el, {
    clientHeight: { get: () => VIEW },
    scrollHeight: { get: height },
    scrollTop: {
      get: () => Math.min(top, height() - VIEW),
      set: (next: number) => {
        top = Math.max(0, Math.min(next, height() - VIEW))
      },
    },
  })
}

async function open(...cards: AgentApprovalCard[]) {
  const tab = {
    id: 'chat',
    sessionId: 'chat',
    title: 'Pomar',
    messages: [{ id: 'm', role: 'assistant', createdAt: 1, parts: [{ type: 'text', text: 'Hi' }] }],
    approvalCards: cards,
    streaming: false,
    connected: true,
    credentialAccess: { mode: 'all' },
  } as unknown as Tab

  await act(() =>
    root.render(
      <QueryClientProvider client={client}>
        <CardConversationContext.Provider value={{ teamId: 'team', sessionId: 'chat' }}>
          <ConnectCardContext.Provider
            value={{
              send: () => {},
              openQuestions: questions,
              answer: async (_answer, of) => {
                answers.push(of.toolCallId)

                return true
              },
              dismiss: async () => true,
              snooze: () => {},
            }}
          >
            <Conversation tab={tab} teamId="team" />
          </ConnectCardContext.Provider>
        </CardConversationContext.Provider>
      </QueryClientProvider>,
    ),
  )
  if (!Object.hasOwn(view(), 'scrollHeight')) layOut(view())
  await settle()
}

test('a card whose details come after the chat went to its end is shown whole', async () => {
  await open(waiting('w1'))
  assert.equal(card(), null)
  assert.equal(belowView(), 0)
  await arrive()
  assert.ok(card())
  await settle()
  assert.equal(belowView(), 0)
  // The chat moved it under the pointer: a click on its way to something else is no answer.
  const approve = [...host.querySelectorAll('button')].find((button) =>
    button.textContent?.startsWith('Approve'),
  )

  await act(async () => approve?.click())
  assert.deepEqual(answers, [])
})

test('so is one that a later read of the chat brings, and the one that takes its place', async () => {
  await open()
  await open(waiting('w1'))
  await arrive()
  await settle()
  assert.ok(card())
  assert.equal(belowView(), 0)
  details = Promise.withResolvers()
  await open(waiting('w2'))
  assert.equal(card(), null)
  await arrive()
  await settle()
  assert.ok(card())
  assert.equal(belowView(), 0)
})

test('who reads the history is not moved, and gets the button to the end', async () => {
  await open(waiting('w1'))
  // For a moment after its own scroll, the chat takes no scroll as the reader's.
  await act(() => Bun.sleep(300))
  view().scrollTop = 500
  await act(async () => {
    view().dispatchEvent(new dom.Event('scroll', { bubbles: true }) as never)
  })
  assert.equal(jumpButton().inert, true)
  await arrive()
  await settle()
  assert.ok(card())
  assert.equal(view().scrollTop, 500)
  assert.equal(jumpButton().inert, false)
  await act(async () => jumpButton().click())
  assert.equal(belowView(), 0)
})

const ask = (id: string): ReplyQuestion => ({
  id,
  question: `Which photo goes on the cover (${id})?`,
  options: ['The square', 'The stalls'],
})
const choose = () =>
  act(async () =>
    [...host.querySelectorAll('button')]
      .find((button) => button.textContent?.endsWith('The square'))
      ?.click(),
  )

/** The reader goes up, once the chat's own scroll is over. */
async function readHistory() {
  await act(() => Bun.sleep(300))
  view().scrollTop = 500
  await act(async () => {
    view().dispatchEvent(new dom.Event('scroll', { bubbles: true }) as never)
  })
}

test('a question read after the chat went to its end is shown whole, as is one in its place', async () => {
  await open()
  assert.equal(belowView(), 0)
  for (const id of ['q1', 'q2']) {
    questions = []
    await open()
    questions = [ask(id)]
    await open()
    assert.ok(card())
    assert.equal(belowView(), 0)
  }
  // The next one comes in the same read that takes this one away, a taller card.
  taller = 100
  questions = [ask('q3')]
  await open()
  assert.equal(belowView(), 0)
})

test('a click on its way as a question moves the chat is no answer to it, and a later one is', async () => {
  await open()
  questions = [ask('q1')]
  await open()
  await choose()
  assert.deepEqual(answers, [])
  await act(() => Bun.sleep(1_000))
  await choose()
  assert.deepEqual(answers, ['q1'])
})

test('a question already there as the chat opens takes an answer at once', async () => {
  questions = [ask('q1')]
  await open()
  assert.equal(belowView(), 0)
  await choose()
  assert.deepEqual(answers, ['q1'])
})

test('a question moves nobody who reads the history, as it comes or leaves', async () => {
  await open()
  await readHistory()
  assert.equal(jumpButton().inert, true)
  questions = [ask('q1')]
  await open()
  assert.ok(card())
  assert.equal(view().scrollTop, 500)
  assert.equal(jumpButton().inert, false)
  questions = []
  await open()
  assert.equal(card(), null)
  assert.equal(view().scrollTop, 500)
})
