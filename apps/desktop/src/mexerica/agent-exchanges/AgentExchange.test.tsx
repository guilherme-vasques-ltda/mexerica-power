import { expect, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const opened: string[] = []
const reads: string[] = []
let available = true
const dom = new Window()
const entry = (messageId: string, from: string, state: string, text: string) => ({
  messageId,
  from,
  to: from === 'a' ? 'b' : 'a',
  sentAt: '2026-12-01T10:00:00.000Z',
  state,
  text,
  at: { sessionId: from, messageId, index: 4 },
})
const browser: Record<string, unknown> = {
  window: Object.assign(dom, {
    api: {
      apiUrlSync: () => 'https://exemplo.invalid',
      mexericaAgentExchangesAvailable: () =>
        available ? Promise.resolve(true) : Promise.reject(new Error('404')),
      mexericaAgentExchange: (team: string, one: string, other: string) => {
        reads.push(`${team}/${one}/${other}`)

        return Promise.resolve({
          conversations: [{ sessionId: 'b', title: 'Estoque' }],
          entries: [
            entry('m1', 'a', 'delivered', 'Quantas camisetas há?'),
            entry('m2', 'a', 'unconfirmed', 'Reserve duas.'),
            entry('m3', 'b', 'undelivered', ''),
          ],
        })
      },
    },
  }),
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] ??= (dom as unknown as Record<string, unknown>)[key]
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { AgentExchangeButton } = await import('./AgentExchangeButton')
const { CardConversationContext } = await import('../../components/agent/panel/connectCardContext')
const { queryClient } = await import('../../lib/query/client')
const { getPendingMessageReveal } = await import('../search/messageNavigation')

const settle = () => act(() => Bun.sleep(20))

function mount(teamId: string) {
  const container = document.createElement('div')

  document.body.append(container)
  const root = createRoot(container)

  act(() =>
    root.render(
      createElement(
        CardConversationContext.Provider,
        { value: { teamId, sessionId: 'a' } },
        createElement(AgentExchangeButton, {
          peerId: 'b',
          onOpenLink: (href: string) => {
            opened.push(href)

            return true
          },
        }),
      ),
    ),
  )

  return { container, root }
}

test('opens the two-way list with each state and goes to the message', async () => {
  const { root, container } = mount('loja')

  await settle()
  await act(async () => container.querySelector('button')?.click())
  await settle()
  const text = document.body.textContent

  for (const shown of [
    'Quantas camisetas há?',
    'Delivered',
    'Delivery unconfirmed',
    'Not delivered',
    'This message was removed.',
    'Estoque',
  ])
    expect(text).toContain(shown)
  expect(reads).toEqual(['loja/a/b'])
  await act(async () =>
    [...document.querySelectorAll('button')]
      .find((button) => button.textContent === 'Open in the conversation')
      ?.click(),
  )
  expect(opened).toHaveLength(1)
  expect(getPendingMessageReveal()).toMatchObject({ messageId: 'm1', messageIndex: 4 })
  expect(opened[0]).toEndWith('/teams/loja/agent/a')
  act(() => root.unmount())
  queryClient.clear()
})

test('on a server without the view there is nothing to see and no error', async () => {
  available = false
  const { root, container } = mount('agencia')

  await settle()
  expect(container.querySelector('button')).toBeNull()
  act(() => root.unmount())
  queryClient.clear()
})
