import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const now = '2026-12-17T12:00:00Z'
const bot = (sessionId: string, title: string, extra: object = {}) => ({
  sessionId,
  title,
  avatar: '03',
  agentRuntime: 'claude-code',
  runtimeLabel: 'Test computer',
  isOwner: true,
  firstMessage: '',
  messageCount: 0,
  createdAt: now,
  lastActiveAt: now,
  ...extra,
})
const rows = [
  bot('bot-a', 'Example Bot A', { instructions: 'Prepare the weekly update.' }),
  bot('bot-b', 'Example Bot B', { runtimeLabel: undefined, agentRuntime: undefined }),
  bot('teammate', 'Teammate Bot', { isOwner: false }),
  bot('chat', 'A chat', { kind: 'channel' }),
]
const shown: string[] = []

Object.defineProperty(dom.HTMLElement.prototype, 'animate', { value: undefined })
Object.defineProperty(dom, 'api', {
  value: { agentListConversations: async () => ({ conversations: rows, nextCursor: null }) },
})
mock.module('posthog-js', () => ({ default: {} }))
mock.module('./BotSettingsDetail', () => ({
  BotSettingsDetail: ({ bot: id, onBack }: { bot: string; onBack: () => void }) => {
    shown.push(id)

    return (
      <div data-detail={id}>
        <button type="button" onClick={onBack}>
          back
        </button>
      </div>
    )
  },
}))

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  ResizeObserver: dom.ResizeObserver,
  MutationObserver: dom.MutationObserver,
  getComputedStyle: (element: Element) => dom.getComputedStyle(element as never),
  requestAnimationFrame: (callback: FrameRequestCallback) => dom.requestAnimationFrame(callback),
  cancelAnimationFrame: (id: number) => dom.cancelAnimationFrame(id),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
}

const { createRoot } = await import('react-dom/client')
const { CurrentUserContext } = await import('../../hooks/useCurrentUser')
const { BotsSettings } = await import('./BotsSettings')

const viewer = { id: 'viewer', name: 'Test', username: 'test', email: '' }
const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 50)))

test('a Bot opens its settings inside Settings, with its face, and comes back to the list', async () => {
  const container = dom.document.createElement('div')
  const opened: string[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      <CurrentUserContext value={viewer}>
        <BotsSettings teamId="team" onOpenConversation={(id) => opened.push(id)} />
      </CurrentUserContext>,
    ),
  )
  await settle()
  const rowsShown = () =>
    [...container.querySelectorAll('button[aria-label]')].map((b) => b.getAttribute('aria-label'))

  assert.deepEqual(rowsShown(), ['Settings of Example Bot A', 'Settings of Example Bot B'])
  assert.match(container.textContent ?? '', /Prepare the weekly update/)
  assert.match(container.textContent ?? '', /Test computer/)
  assert.match(container.textContent ?? '', /No computer chosen yet/)
  assert.equal(container.querySelectorAll('li img, li svg, li canvas').length >= 2, true)

  const row = container.querySelector(
    'button[aria-label="Settings of Example Bot A"]',
  ) as HTMLElement

  await act(async () => row.click())
  await settle()
  assert.deepEqual(shown.at(-1), 'bot-a')
  assert.ok(container.querySelector('[data-detail="bot-a"]'))
  // Opening a Bot's settings never leaves Settings for a conversation.
  assert.deepEqual(opened, [])

  const back = [...container.querySelectorAll('button')].find((b) => b.textContent === 'back')

  await act(async () => back?.click())
  await settle()
  assert.equal(container.querySelector('[data-detail]'), null)
  assert.deepEqual(rowsShown(), ['Settings of Example Bot A', 'Settings of Example Bot B'])
  await act(() => root.unmount())
})

test('opened on one Bot, it shows that Bot at once and Back leaves Settings, not to the list', async () => {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)
  let left = 0

  await act(async () =>
    root.render(
      <CurrentUserContext value={viewer}>
        <BotsSettings
          teamId="team"
          opened={{ bot: 'bot-b', tab: 'connections' }}
          onLeave={() => left++}
          onOpenConversation={undefined}
        />
      </CurrentUserContext>,
    ),
  )
  await settle()
  assert.ok(container.querySelector('[data-detail="bot-b"]'))
  const back = [...container.querySelectorAll('button')].find((b) => b.textContent === 'back')

  await act(async () => back?.click())
  assert.equal(left, 1)
  assert.ok(container.querySelector('[data-detail="bot-b"]'))
  await act(() => root.unmount())
})
