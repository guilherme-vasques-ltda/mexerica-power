import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { DecisionQuestion } from '../../components/agent/panel/decisionFormModel'
import type { ReactNode } from 'react'

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
mock.module('../../components/channels/ChannelFiles', () => ({ PushedFiles: () => null }))

const dom = new Window()

Object.defineProperty(dom.navigator, 'onLine', { configurable: true, value: true })
for (const [key, value] of Object.entries({
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { DecisionOptions } = await import('../../components/agent/panel/DecisionOptions')
const { ChoiceCard } = await import('../../components/agent/panel/ChoiceCard')
const { ConnectCardContext } = await import('../../components/agent/panel/connectCardContext')
const { DecisionCard } = await import('../../views/inbox/DecisionCard')

const ask = (question: string, options: string[], multiSelect = false) => ({
  question,
  options,
  multiSelect,
})
const three = [
  ask('Which audience?', ['Customers', 'Leads']),
  ask('Which format?', ['Square', 'Vertical']),
  ask('Which cover?', ['Sunset', 'Sea']),
]

async function mount(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(node))
  const all = <T = HTMLButtonElement,>(selector: string) =>
    [...container.querySelectorAll(selector)] as unknown as T[]
  const headers = () => all('[data-step-header]')
  const button = (label: string) => {
    const found = all('button').find(
      (item) => item.textContent === label && !item.closest('[hidden]'),
    )

    assert.ok(found, `${label} is shown`)

    return found
  }

  return {
    container,
    headers,
    button,
    /** Which sections are open. */
    open: () => headers().map((header) => header.getAttribute('aria-expanded') === 'true'),
    press: (label: string) => act(async () => button(label).click()),
    header: (index: number) => act(async () => headers()[index]!.click()),
    done: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const form = (questions: DecisionQuestion[], sent: DecisionAnswer[] = []) =>
  createElement(DecisionOptions, {
    questions,
    disabled: false,
    typeable: true,
    onSubmit: (answer: DecisionAnswer) => void sent.push(answer),
  })

const focused = () => dom.document.activeElement as unknown

test('one question at a time: each pick opens the next pending one and nothing is sent', async () => {
  const sent: DecisionAnswer[] = []
  const card = await mount(form(three, sent))

  assert.deepEqual(card.open(), [true, false, false])
  for (const header of card.headers()) {
    const panel = header.getAttribute('aria-controls')

    assert.ok(panel && card.container.querySelector(`[id="${panel}"]`), 'header controls its panel')
  }
  assert.match(card.headers()[1]!.textContent ?? '', /To answer/)

  await card.press('Customers')
  assert.deepEqual(card.open(), [false, true, false])
  assert.equal(focused(), card.headers()[1])
  assert.match(card.headers()[0]!.textContent ?? '', /Which audience\?.*Customers/)
  assert.equal(
    dom.document.querySelector('[role="status"].sr-only')?.textContent,
    'Question 2 of 3',
  )

  await card.press('Square')
  await card.press('Sea')
  assert.deepEqual(card.open(), [false, false, false])
  assert.equal(focused(), card.button('Send'))
  assert.deepEqual(sent, [])

  // Reopened and changed with nothing pending: it closes with the new summary.
  await card.header(0)
  assert.deepEqual(card.open(), [true, false, false])
  await card.press('Leads')
  assert.deepEqual(card.open(), [false, false, false])
  assert.match(card.headers()[0]!.textContent ?? '', /Leads/)
  assert.equal(focused(), card.button('Send'))
  assert.deepEqual(sent, [])

  await card.press('Send')
  assert.deepEqual(sent, [
    { questions: [{ choices: ['Leads'] }, { choices: ['Square'] }, { choices: ['Sea'] }] },
  ])
  await card.done()
})

test('the next pending question is looked for after this one, then from the start', async () => {
  const card = await mount(form(three))

  await card.header(1)
  await card.press('Square')
  assert.deepEqual(card.open(), [false, false, true])
  await card.press('Sea')
  assert.deepEqual(card.open(), [true, false, false])
  await card.done()
})

test('Other does not advance; its words stay in the closed section and in its summary', async () => {
  const sent: DecisionAnswer[] = []
  const card = await mount(form(three, sent))

  await card.press('Other…')
  assert.deepEqual(card.open(), [true, false, false])
  const field = card.container.querySelector('input') as unknown as HTMLInputElement

  await act(async () => {
    const setValue = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

    setValue.call(field, 'Partners')
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
  assert.deepEqual(card.open(), [true, false, false])
  await act(async () => {
    field
      .closest('form')!
      .dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
  })
  assert.deepEqual(card.open(), [false, true, false])
  assert.deepEqual(sent, [])
  assert.equal(card.container.querySelector('input'), field, 'the field stays mounted')
  assert.ok(field.closest('[hidden]'))
  assert.match(card.headers()[0]!.textContent ?? '', /Partners/)
  await card.done()
})

test('a double click does not pick in the question that opens under the pointer', async () => {
  const card = await mount(form(three))
  const click = (label: string, detail: number) =>
    act(async () => {
      card
        .button(label)
        .dispatchEvent(
          new dom.MouseEvent('click', { bubbles: true, cancelable: true, detail }) as never,
        )
    })

  await click('Customers', 1)
  await click('Square', 2)
  assert.match(card.headers()[1]!.textContent ?? '', /To answer|Which format\?/)
  assert.deepEqual(card.open(), [false, true, false])
  assert.equal(card.button('Square').getAttribute('aria-checked'), 'false')
  await click('Square', 1)
  assert.deepEqual(card.open(), [false, false, true])
  await card.done()
})

for (const [name, questions] of [
  ['a question without options', [three[0]!, ask('Anything else?', [])]],
  ['a multiple selection', [three[0]!, ask('Which channels?', ['Email', 'Chat'], true)]],
  ['a single question', [ask('Which channels?', ['Email', 'Chat'], true)]],
] as const)
  test(`a form with ${name} stays as it was`, async () => {
    const card = await mount(form([...questions]))

    assert.equal(card.headers().length, 0)
    assert.equal(card.container.querySelector('[hidden]'), null)
    await card.done()
  })

test('the conversation card shows one question at a time', async () => {
  const card = await mount(
    createElement(
      ConnectCardContext.Provider,
      { value: { send: () => true, answer: () => false } },
      createElement(ChoiceCard, {
        toolCallId: 'q1',
        category: 'approval',
        question: 'Prepare the campaign',
        options: [],
        questions: three,
        state: 'open',
      }),
    ),
  )

  assert.deepEqual(card.open(), [true, false, false])
  await card.press('Customers')
  assert.deepEqual(card.open(), [false, true, false])
  await card.done()
})

test('a question the Bot changed opens by itself, with its notice', async () => {
  const at = (revision: number, questions: DecisionQuestion[]) =>
    createElement(DecisionOptions, {
      questions,
      revision,
      disabled: false,
      typeable: true,
      onSubmit: () => {},
    })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const radio = (label: string) =>
    [...container.querySelectorAll('[role="radio"]')].find(
      (item) => item.textContent === label,
    ) as unknown as HTMLButtonElement

  await act(() => root.render(at(1, three)))
  await act(async () => radio('Customers').click())
  await act(async () => radio('Square').click())
  await act(() =>
    root.render(at(2, [ask('Which audience?', ['Partners', 'Press']), ...three.slice(1)])),
  )
  const notices = [...container.querySelectorAll('[data-question-changed]')]

  assert.ok(notices.length > 0)
  for (const notice of notices) assert.equal(notice.closest('[hidden]'), null)
  assert.equal(radio('Partners').closest('[hidden]'), null)
  await act(() => root.unmount())
  container.remove()
})

test('a recovered draft opens at its first pending question, and discarding it at the first', async () => {
  const request: AgentInputRequest = {
    id: 'call-draft',
    revision: 1,
    category: 'preference',
    question: 'Plan the launch',
    options: [],
    questions: three,
    askedAt: '2026-11-30T09:00:00Z',
    status: 'open',
  }
  const inbox = () =>
    createElement(DecisionCard, {
      teamId: 'team',
      conversation: { sessionId: 'task-draft', title: 'Launch' } as AgentConversation,
      bot: undefined,
      request,
      keys: true,
      onAnswer: () => {},
      onSnooze: () => {},
      onDismiss: () => {},
      onOpenSource: () => {},
    })
  const first = await mount(inbox())

  await first.press('Customers')
  await first.done()

  const card = await mount(inbox())

  assert.match(card.container.textContent ?? '', /Answer draft restored/)
  assert.deepEqual(card.open(), [false, true, false])
  assert.match(card.headers()[0]!.textContent ?? '', /Customers/)
  await card.press('Discard draft')
  assert.deepEqual(card.open(), [true, false, false])
  assert.doesNotMatch(card.headers()[0]!.textContent ?? '', /Customers/)
  await card.done()

  const full = await mount(inbox())

  await full.press('Customers')
  await full.press('Square')
  await full.press('Sea')
  await full.done()

  const again = await mount(inbox())

  assert.deepEqual(again.open(), [false, false, false])
  assert.equal(again.button('Send').disabled, false)
  await again.done()
})

test('the Inbox card shows one question at a time', async () => {
  const request: AgentInputRequest = {
    id: 'call-steps',
    category: 'approval',
    question: 'Prepare the campaign',
    options: [],
    questions: three,
    askedAt: '2026-11-30T09:00:00Z',
    status: 'open',
  }
  const card = await mount(
    createElement(DecisionCard, {
      teamId: 'team',
      conversation: { sessionId: 'task-1', title: 'Campaign' } as AgentConversation,
      bot: undefined,
      request,
      keys: true,
      onAnswer: () => {},
      onSnooze: () => {},
      onDismiss: () => {},
      onOpenSource: () => {},
    }),
  )

  assert.deepEqual(card.open(), [true, false, false])
  await card.press('Customers')
  assert.deepEqual(card.open(), [false, true, false])
  await card.done()
})
