// Changing conversation inside the real session pane covers what was shown, even while both stay mounted.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { createElement } from 'react'

const dom = new Window()

dom.localStorage.setItem('mexerica.broadcast-mode.v1', '1')
Object.assign(dom, { api: new Proxy({}, { get: () => () => new Promise(() => {}) }) })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { PrivateMedia } = await import('./PrivateMedia')

// Both views draw the same file, as a picture quoted from one conversation into another.
const picture = () =>
  createElement(PrivateMedia, { itemKey: 'file', children: createElement('img') })

mock.module('../../components/channels/ChannelPane', () => ({ ChannelPane: picture }))
mock.module('../../app/workspace/WorkspaceAgentPane', () => ({ WorkspaceAgentPane: picture }))
mock.module('../../app/workspace/WorkspaceBotsStart', () => ({ WorkspaceBotsStart: () => null }))

const { QueryClientProvider } = await import('@tanstack/react-query')
const { queryClient } = await import('../../lib/query/client')
const { queryKeys } = await import('../../lib/query/keys')

// The real hooks read these: what is a chat and what is a task.
for (const team of ['team', 'other'])
  queryClient.setQueryData(
    queryKeys.agentSessions(team),
    ['chat-1', 'chat-2', 'task-1', 'task-2'].map((sessionId) => ({
      sessionId,
      ...(sessionId.startsWith('chat') ? { kind: 'channel' } : {}),
    })),
  )

const { WorkspaceSessionPane } = await import('../../app/workspace/WorkspaceSessionPane')
const { createRoot } = await import('react-dom/client')
const { flushSync } = await import('react-dom')
const { hideAllPrivateMedia } = await import('./privateMediaStore')

type Place = { user?: string; team?: string; session: string }

const pane = ({ user = 'me', team = 'team', session }: Place) =>
  createElement(WorkspaceSessionPane, {
    user: { id: user } as never,
    ws: { scope: { teamId: team }, selectedSessionId: session } as never,
  })

const CHANGES: [string, Place[]][] = [
  ['chat to chat', [{ session: 'chat-1' }, { session: 'chat-2' }]],
  ['task to task', [{ session: 'task-1' }, { session: 'task-2' }]],
  ['chat to task', [{ session: 'chat-1' }, { session: 'task-1' }]],
  ['task to chat', [{ session: 'task-1' }, { session: 'chat-1' }]],
  ['chat, task and back', [{ session: 'chat-1' }, { session: 'task-1' }, { session: 'chat-1' }]],
  ['task, chat and back', [{ session: 'task-1' }, { session: 'chat-1' }, { session: 'task-1' }]],
  ['another team', [{ session: 'chat-1' }, { team: 'other', session: 'chat-1' }]],
  ['another account', [{ session: 'chat-1' }, { user: 'other', session: 'chat-1' }]],
]

for (const [name, [first, ...next]] of CHANGES) {
  test(`${name}: covered in the first commit of the new conversation`, () => {
    const container = dom.document.createElement('div')

    dom.document.body.append(container)
    const root = createRoot(container as unknown as HTMLElement)
    const draw = (place: Place) =>
      flushSync(() =>
        root.render(createElement(QueryClientProvider, { client: queryClient }, pane(place))),
      )
    const revealed = () => container.querySelectorAll('[data-media-revealed]').length

    hideAllPrivateMedia()
    draw(first!)
    const show = () =>
      flushSync(() => {
        container.querySelector<HTMLButtonElement>('button[aria-label="Show image"]')!.click()
      })

    show()
    assert.ok(revealed() > 0)
    for (const place of next) {
      draw(place)
      assert.equal(revealed(), 0)
      assert.ok(container.querySelector('button[aria-label="Show image"]'))
    }
    flushSync(() => root.unmount())
    container.remove()
  })
}
