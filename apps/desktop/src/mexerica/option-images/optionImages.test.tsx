import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { DecisionAnswer } from '../../api/agent-chat-types'
import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { ReactNode } from 'react'

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => 'ADMINISTRATOR' }))
mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
mock.module('../../components/channels/ChannelFiles', () => ({ PushedFiles: () => null }))
mock.module('../../components/agent/panel/ImageLightbox', () => ({
  ImageLightbox: ({
    index,
    onIndexChange,
  }: {
    index: number | null
    onIndexChange: (index: number | null) => void
  }) =>
    index === null
      ? null
      : createElement('button', { 'data-viewer': '', onClick: () => onIndexChange(null) }),
}))

const dom = new Window()
const reads: Record<string, unknown>[] = []
let gone = new Set<string>()

Object.assign(dom, {
  api: {
    fileTransferReadOne: async (args: { fileId: string }) => {
      reads.push(args)

      return gone.has(args.fileId) ? null : new Uint8Array([1])
    },
  },
})
Object.defineProperty(dom.navigator, 'onLine', { configurable: true, value: true })
for (const [key, value] of Object.entries({
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  HTMLInputElement: dom.HTMLInputElement,
  HTMLTextAreaElement: dom.HTMLTextAreaElement,
  KeyboardEvent: dom.KeyboardEvent,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  IntersectionObserver: class {
    constructor(private seen: (entries: { isIntersecting: boolean }[]) => void) {}
    observe() {
      this.seen([{ isIntersecting: true }])
    }
    disconnect() {}
  },
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { ChoiceCard } = await import('../../components/agent/panel/ChoiceCard')
const { CardConversationContext, ConnectCardContext } =
  await import('../../components/agent/panel/connectCardContext')
const { ClosedOptionDetailsContext, DecisionAnswersContext } =
  await import('../../components/agent/panel/decisionAnswers')
const { DecisionCard } = await import('../../views/inbox/DecisionCard')
const { requestQuestion } = await import('../../components/agent/panel/replyTarget')
const { unsentPlace } = await import('../../views/inbox/unsentAnswers')
const { clickOptions } = await import('../../components/agent/panel/decisionFormModel')
const { parseOptionDetails } = await import('./model')

const id = (digit: string) => digit.repeat(24)
const image = (fileId: string, alt: string) => ({
  groupId: id('a'),
  fileId,
  contentType: 'image/png',
  alt,
})
const details = [
  { option: 'Blue', effect: 'Calmer.', image: image(id('1'), 'Blue cover') },
  { option: 'Green', image: image(id('2'), 'Green cover') },
]
const request = (patch: Partial<AgentInputRequest> = {}): AgentInputRequest => ({
  id: 'call-1',
  category: 'preference',
  question: 'Which cover?',
  options: ['Blue', 'Green', 'Neither'],
  optionDetails: details,
  askedAt: '2026-11-30T09:00:00Z',
  status: 'open',
  ...patch,
})

async function mount(node: ReactNode) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  await act(() => root.render(node))
  await settle()
  const all = (selector: string) =>
    [...container.querySelectorAll(selector)] as unknown as HTMLButtonElement[]
  const button = (name: string) => {
    const found = all('button').find(
      (item) => (item.getAttribute('aria-label') ?? item.textContent) === name,
    )

    assert.ok(found, `${name} is shown`)

    return found
  }
  const radio = (option: string) => {
    const found = all('[role="radio"]').find((item) => item.textContent?.includes(option))

    assert.ok(found, `${option} can be picked`)

    return found
  }

  return {
    container,
    all,
    button,
    radio,
    press: async (target: HTMLButtonElement) => {
      await act(async () => target.click())
      await settle()
    },
    done: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const chat = (
  open: AgentInputRequest[],
  sent: DecisionAnswer[],
  extra: { closed?: object; recorded?: string } = {},
) =>
  createElement(
    CardConversationContext.Provider,
    { value: { teamId: 'team', sessionId: 'task-1' } },
    createElement(
      ClosedOptionDetailsContext.Provider,
      { value: new Map(extra.closed ? [['call-1', extra.closed as never]] : []) },
      createElement(
        DecisionAnswersContext.Provider,
        { value: new Map(extra.recorded ? [['call-1', { option: extra.recorded }]] : []) },
        createElement(
          ConnectCardContext.Provider,
          {
            value: {
              send: () => {},
              answer: (answer: DecisionAnswer) => void sent.push(answer),
              openQuestions: open.map(requestQuestion),
            },
          },
          createElement(ChoiceCard, {
            toolCallId: 'call-1',
            category: 'preference',
            question: 'Which cover?',
            options: ['Blue', 'Green', 'Neither'],
            state: open.length ? 'open' : 'closed',
          }),
        ),
      ),
    ),
  )

test('a reference that cannot be trusted is text only', () => {
  for (const bad of [
    { groupId: '../x' },
    { fileId: 'f' },
    { contentType: 'image/svg+xml' },
    { alt: '' },
    { crop: { x: 0.6, y: 0, width: 0.5, height: 1 } },
    { crop: { x: 0, y: 0, width: 0, height: 1 } },
    { crop: { x: 0, y: 0, width: '1', height: 1 } },
  ])
    assert.deepEqual(
      parseOptionDetails([{ option: 'Blue', effect: 'e', image: { ...details[0].image, ...bad } }]),
      [{ option: 'Blue', effect: 'e' }],
      JSON.stringify(bad),
    )
  assert.equal(parseOptionDetails('x'), undefined)
  assert.equal(parseOptionDetails([{ effect: 'no option' }]), undefined)
})

test('only a picture takes the click and the digit keys away from a single question', () => {
  const ask = (optionDetails?: object[]) => [
    { question: 'q', options: ['Blue'], multiSelect: false, optionDetails: optionDetails as never },
  ]

  assert.equal(clickOptions(ask(details)), undefined)
  assert.deepEqual(clickOptions(ask([{ option: 'Blue', effect: 'e' }])), ['Blue'])
})

test('enlarging does not pick, picking does not send, and Send sends once', async () => {
  reads.length = 0
  const sent: DecisionAnswer[] = []
  const card = await mount(chat([request()], sent))

  assert.match(card.container.textContent ?? '', /Calmer\./)
  assert.equal(card.container.querySelector('button button'), null)
  assert.ok(reads.length && reads.every((read) => read.sessionId === 'task-1'))
  assert.equal(card.all('img').length, 2)

  const zoom = card.button('Enlarge image: Blue')

  await card.press(zoom)
  assert.ok(card.container.querySelector('[data-viewer]'))
  assert.equal(card.radio('Blue').getAttribute('aria-checked'), 'false')
  await card.press(card.button(''))
  assert.equal(dom.document.activeElement as unknown, zoom)

  await act(async () => {
    dom.dispatchEvent(new dom.KeyboardEvent('keydown', { key: '1' }))
  })
  await card.press(card.radio('Blue'))
  assert.equal(card.radio('Blue').getAttribute('aria-checked'), 'true')
  assert.deepEqual(sent, [])

  const send = card.button('Send')

  await card.press(send)
  await act(async () => send.click())
  assert.deepEqual(sent, [{ choices: ['Blue'] }])
  await card.done()
})

test('without a picture a click still answers at once', async () => {
  const sent: DecisionAnswer[] = []
  const card = await mount(
    chat([request({ optionDetails: [{ option: 'Blue', effect: 'Calmer.' }] })], sent),
  )

  assert.match(card.container.textContent ?? '', /Calmer\./)
  assert.equal(card.all('[role="radio"]').length, 0)
  await card.press(card.all('button').find((item) => item.textContent?.includes('Blue'))!)
  assert.deepEqual(sent, [{ choices: ['Blue'] }])
  await card.done()
})

test('a picture that cannot be read says what it shows, can be tried again and picked', async () => {
  gone = new Set([id('1')])
  const card = await mount(chat([request()], []))

  assert.match(card.radio('Blue').textContent ?? '', /Blue cover/)
  assert.equal(card.all('img').length, 1)
  gone = new Set()
  await card.press(card.button('Try loading the image again: Blue'))
  assert.equal(card.all('img').length, 2)
  await card.press(card.radio('Blue'))
  assert.equal(card.radio('Blue').getAttribute('aria-checked'), 'true')
  await card.done()
})

test('once answered, the choice and its picture stay under View details', async () => {
  const card = await mount(
    chat([], [], { closed: { requestId: 'call-1', optionDetails: details }, recorded: 'Blue' }),
  )
  const more = card.container.querySelector('details')

  assert.match(card.container.textContent ?? '', /Answered: Blue/)
  assert.match(more?.textContent ?? '', /Calmer\./)
  assert.equal(more?.querySelectorAll('img').length, 2)
  await card.done()
})

test('the Inbox reads from the asking conversation, with several questions', async () => {
  reads.length = 0
  const answers: DecisionAnswer[] = []
  const card = await mount(
    createElement(DecisionCard, {
      teamId: 'team',
      conversation: { sessionId: 'task-9', title: 'Launch' } as AgentConversation,
      bot: undefined,
      request: request({
        options: [],
        optionDetails: undefined,
        questions: [
          { question: 'Which cover?', options: ['Blue', 'Green'], optionDetails: details },
          { question: 'When?', options: ['Now', 'Later'] },
        ],
      }),
      keys: true,
      onAnswer: (answer: DecisionAnswer) => void answers.push(answer),
      onSnooze: () => {},
      onDismiss: () => {},
      onOpenSource: () => {},
    }),
  )

  assert.ok(reads.length && reads.every((read) => read.sessionId === 'task-9'))
  await card.press(card.radio('Green'))
  await card.press(card.radio('Now'))
  assert.deepEqual(answers, [])
  await card.press(card.button('Send'))
  assert.deepEqual(answers, [{ questions: [{ choices: ['Green'] }, { choices: ['Now'] }] }])
  await card.done()
})

test('changing only a picture is a change of the question', () => {
  const place = (fileId: string) =>
    unsentPlace(
      'team',
      'task-1',
      requestQuestion(
        request({ optionDetails: [{ option: 'Blue', image: image(fileId, 'Blue cover') }] }),
      ),
    )?.of

  assert.notEqual(place(id('1')), place(id('3')))
})
