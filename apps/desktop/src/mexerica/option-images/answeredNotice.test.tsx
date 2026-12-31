import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ReactNode } from 'react'

mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))
mock.module('../../components/channels/ChannelFiles', () => ({ PushedFiles: () => null }))
mock.module('../../components/agent/panel/ImageLightbox', () => ({ ImageLightbox: () => null }))

const dom = new Window()
const reads: { fileId: string; sessionId: string }[] = []

Object.assign(dom, {
  api: {
    fileTransferReadOne: async (args: { fileId: string; sessionId: string }) => {
      reads.push(args)

      return new Uint8Array([1])
    },
  },
})
Object.defineProperty(dom.navigator, 'onLine', { configurable: true, value: true })
for (const [key, value] of Object.entries({
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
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
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const { createRoot } = await import('react-dom/client')
const { AnsweredNotice } = await import('../../components/agent/panel/AnsweredNotice')
const { CardConversationContext } = await import('../../components/agent/panel/connectCardContext')
const { ClosedOptionDetailsContext } = await import('../../components/agent/panel/decisionAnswers')

const id = (digit: string) => digit.repeat(24)
const detail = (option: string, digit: string) => ({
  option,
  effect: `${option} leads here.`,
  image: { groupId: id('a'), fileId: id(digit), contentType: 'image/png', alt: `${option} cover` },
})
const one = { optionDetails: [detail('Blue', '1'), detail('Green', '2')] }
const two = {
  questions: [
    { question: 'Which cover?', optionDetails: [detail('Blue', '1')] },
    { question: 'Which back?', optionDetails: [detail('Stripes', '3')] },
  ],
}

async function mount(
  answers: { question: string; answer: string }[],
  options: string[][],
  recorded: object | undefined,
  conversation: object | null = { teamId: 'team', sessionId: 'asker' },
) {
  reads.length = 0
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  await act(() =>
    root.render(
      createElement(
        CardConversationContext.Provider,
        { value: conversation as never },
        createElement(
          ClosedOptionDetailsContext.Provider,
          { value: new Map(recorded ? [['q1', recorded as never]] : []) },
          createElement(AnsweredNotice, {
            notice: {
              requestId: 'q1',
              answeredBy: 'Sam',
              question: answers[0].question,
              options: answers.length === 1 ? options[0] : [],
              answers,
            },
            sentAt: '2026-12-12T00:00:00Z',
            snapshot: { options },
          }),
        ),
      ),
    ),
  )
  await settle()
  const lines = () => [...container.querySelectorAll('button[aria-expanded]')]

  return {
    container,
    text: () => container.textContent ?? '',
    pictures: () => [...container.querySelectorAll('img')].map((img) => img.getAttribute('alt')),
    chosen: () =>
      [...container.querySelectorAll('li')]
        .filter((item) => item.querySelector('[aria-label="Selected"]'))
        .map((item) => item.textContent),
    open: async (index = 0) => {
      await act(() => (lines()[index] as unknown as HTMLButtonElement).click())
      await settle()
    },
    done: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('an answered line shows each option with its picture, and reads nothing while folded', async () => {
  const view = await mount(
    [{ question: 'Which cover?', answer: 'Green' }],
    [['Blue', 'Green', 'Neither']],
    one,
  )

  assert.equal(reads.length, 0)
  await view.open()
  assert.deepEqual(view.pictures(), ['Blue cover', 'Green cover'])
  assert.match(view.text(), /Blue leads here\./)
  assert.match(view.text(), /Neither/)
  assert.deepEqual(view.chosen(), ['GreenGreen leads here.'])
  assert.deepEqual([...new Set(reads.map((read) => read.sessionId))], ['asker'])
  assert.ok(view.container.querySelector('[aria-label="Enlarge image: Blue"]'))
  await view.done()
})

test('with several questions, each line shows the details of its own question', async () => {
  const view = await mount(
    [
      { question: 'Which cover?', answer: 'Blue' },
      { question: 'Which back?', answer: 'Plain' },
    ],
    [
      ['Blue', 'Green'],
      ['Stripes', 'Plain'],
    ],
    two,
  )

  await view.open(1)
  assert.deepEqual(view.pictures(), ['Stripes cover'])
  assert.deepEqual(view.chosen(), ['Plain'])
  assert.deepEqual(
    reads.map((read) => read.fileId),
    [id('3')],
  )
  await view.done()
})

test('an answer typed under Other marks no option and still shows the words', async () => {
  const view = await mount(
    [{ question: 'Which cover?', answer: 'Something warmer' }],
    [['Blue', 'Green']],
    one,
  )

  await view.open()
  assert.deepEqual(view.pictures(), ['Blue cover', 'Green cover'])
  assert.deepEqual(view.chosen(), [])
  assert.match(view.text(), /Something warmer/)
  await view.done()
})

test('without details or without the asking conversation, the options stay as words', async () => {
  for (const [recorded, conversation] of [
    [undefined, undefined],
    [one, null],
  ] as const) {
    const view = await mount(
      [{ question: 'Which cover?', answer: 'Green' }],
      [['Blue', 'Green']],
      recorded,
      conversation,
    )

    await view.open()
    assert.deepEqual(view.pictures(), [])
    assert.equal(view.container.querySelectorAll('li').length, 0)
    assert.doesNotMatch(view.text(), /leads here/)
    assert.equal(view.container.querySelectorAll('button').length, 1)
    assert.equal(reads.length, 0)
    await view.done()
  }
})
