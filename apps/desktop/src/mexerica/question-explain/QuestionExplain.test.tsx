import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentConversation, AgentInputRequest } from '../../api/agent-types'
import type { ReactNode } from 'react'

mock.module('../../components/agent/MessageResponse', () => ({
  MessageResponse: ({ children }: { children: ReactNode }) => createElement('div', null, children),
}))

const { BotChatQuestion } = await import('../../components/channels/BotChatQuestions')
const { DecisionCard } = await import('../../views/inbox/DecisionCard')
const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')

const question = (explain?: AgentInputRequest['explain']): AgentInputRequest => ({
  id: 'q1',
  category: 'approval',
  question: 'Publish the new price table?',
  body: 'The new table replaces the current one.',
  options: ['Publish', 'Wait'],
  askedAt: '2026-12-22T09:00:00Z',
  status: 'open',
  ...(explain && { explain }),
})

const conversation = {
  sessionId: 'bot-1',
  title: 'Store Bot',
  canManage: true,
} as AgentConversation

/** The same question in the Bot's chat and in the Inbox, with every call that would decide it. */
const SURFACES = {
  chat: (inputRequest: AgentInputRequest, decided: unknown[]) =>
    createElement(BotChatQuestion, {
      request: { sessionId: 'bot-1', title: 'Store Bot', inputRequest },
      teamId: 'team',
      dismissible: true,
      onOpenSession: () => {},
      onAnswer: (...args: unknown[]) => void decided.push(args),
    }),
  inbox: (request: AgentInputRequest, decided: unknown[]) =>
    createElement(DecisionCard, {
      teamId: 'team',
      conversation,
      bot: undefined,
      request,
      keys: true,
      onAnswer: (...args: unknown[]) => void decided.push(args),
      onSnooze: () => void decided.push('snoozed'),
      onDismiss: () => void decided.push('dismissed'),
      onOpenSource: () => {},
    }),
}

async function open(surface: keyof typeof SURFACES, fails = false) {
  const dom = new Window()
  const values = {
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  const asked: unknown[][] = []
  const decided: unknown[] = []

  Object.assign(dom, {
    api: {
      agentExplainDecision: (...args: unknown[]) => {
        asked.push(args)

        return fails ? Promise.reject(new Error('offline')) : Promise.resolve({ ok: true })
      },
    },
  })
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  return {
    asked,
    decided,
    show: (explain?: AgentInputRequest['explain']) =>
      act(() =>
        root.render(
          createElement(
            QueryClientProvider,
            { client: queryClient },
            SURFACES[surface](question(explain), decided),
          ),
        ),
      ),
    text: () => container.textContent ?? '',
    button: () =>
      [...container.querySelectorAll('button')].find(
        (entry) => entry.textContent === "I don't understand",
      ),
    /** What stands under the text: the button, or the place it keeps, both as tall. */
    place: () => container.querySelector('[data-question-explain]')?.lastElementChild?.classList,
    close: () => act(() => root.unmount()),
  }
}

for (const surface of ['chat', 'inbox'] as const) {
  test(`${surface}: asking for other words asks once and decides nothing`, async () => {
    const card = await open(surface)

    await card.show({ status: 'available' })
    const button = card.button()

    assert.ok(button)
    assert.ok(card.place()?.contains('h-8'))
    await act(async () => {
      button.click()
      button.click()
    })
    assert.deepEqual(card.asked, [['bot-1', 'q1', 'team']])
    assert.deepEqual(card.decided, [])
    assert.equal(card.button(), undefined)
    assert.ok(card.place()?.contains('h-8'))
    assert.match(card.text(), /The question stays open/)
    assert.match(card.text(), /Publish.*Wait/)

    await card.show({ status: 'pending' })
    await card.show({ status: 'available', text: 'Like changing the price tags on a shelf.' })
    assert.match(card.text(), /In other words.*price tags/)
    assert.match(card.text(), /Publish.*Wait/)
    assert.ok(card.button())

    await card.show({ status: 'available' })
    assert.doesNotMatch(card.text(), /In other words|price tags/)
    assert.ok(card.button())

    await card.show({ status: 'used', text: 'Like changing the price tags on a shelf.' })
    assert.match(card.text(), /price tags/)
    assert.equal(card.button(), undefined)
    assert.ok(card.place()?.contains('h-8'))
    assert.deepEqual(card.decided, [])
    await card.close()
  })

  test(`${surface}: a server without it shows no button`, async () => {
    const card = await open(surface)

    await card.show()
    assert.match(card.text(), /Publish.*Wait/)
    assert.equal(card.button(), undefined)
    await card.close()
  })

  test(`${surface}: one that could not be asked brings the button back`, async () => {
    const card = await open(surface, true)

    await card.show({ status: 'available' })
    await act(async () => card.button()?.click())
    assert.ok(card.button())
    assert.deepEqual(card.decided, [])
    await card.close()
  })
}
