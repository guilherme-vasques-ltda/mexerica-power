import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { AgentConversation, ChannelFace } from '../../../api/agent-types'

const dom = new Window()
const values = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  localStorage: dom.localStorage,
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  MutationObserver: dom.MutationObserver,
  HTMLButtonElement: dom.HTMLButtonElement,
  SVGElement: dom.SVGElement,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const [key, value] of Object.entries(values))
  Object.defineProperty(globalThis, key, { configurable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

let unread = new Set<string>()
let drafts = new Set<string>()

const unreadSessions = await import('../../../lib/agentUnreadSessions')

mock.module('../../../lib/agentUnreadSessions', () => ({
  ...unreadSessions,
  useAgentUnreadSessions: () => unread,
}))
mock.module('../../../components/agent/panel/useComposerTextDraftKeys', () => ({
  useComposerTextDraftKeys: () => drafts,
}))
mock.module('../useOpenChannels', () => ({ useOpenChannels: () => ({ available: true }) }))

const { ChannelsSection } = await import('./ChannelsSection')
const { createRoot } = await import('react-dom/client')

const agent: ChannelFace = { id: 'nina', name: 'Nina', agent: true } as ChannelFace
const question = {
  id: 'q1',
  status: 'open',
  askedAt: '2026-12-31T10:00:00.000Z',
} as NonNullable<AgentConversation['inputRequests']>[number]

const chat = (sessionId: string, extra: Partial<AgentConversation> = {}): AgentConversation => ({
  sessionId,
  title: sessionId,
  firstMessage: '',
  messageCount: 1,
  createdAt: '2026-12-31T10:00:00.000Z',
  lastActiveAt: '2026-12-31T10:00:00.000Z',
  kind: 'channel',
  group: true,
  ...extra,
})

const opened: string[] = []
const menus: { id: string; x: number; y: number }[] = []

beforeEach(() => {
  unread = new Set()
  drafts = new Set()
  opened.length = 0
  menus.length = 0
})

async function show(conversations: AgentConversation[], openId?: string) {
  const host = document.createElement('div')

  document.body.replaceChildren(host)
  const root = createRoot(host)

  function Side() {
    const [collapsed, setCollapsed] = useState(false)

    return createElement(ChannelsSection, {
      teamId: 'team',
      conversations,
      openId,
      onOpen: (id: string) => opened.push(id),
      onMenu: (row: AgentConversation, at: { x: number; y: number }) =>
        menus.push({ id: row.sessionId, ...at }),
      collapsed,
      onToggle: () => setCollapsed((value) => !value),
    })
  }

  await act(async () => root.render(createElement(Side)))

  return {
    host,
    rows: () => [...host.querySelectorAll<HTMLButtonElement>('li button')],
    title: () => host.querySelector<HTMLButtonElement>('button[aria-expanded]')!,
    close: () => act(async () => root.unmount()),
  }
}

const dot = (row: Element) => row.querySelector('[role="img"]')?.getAttribute('aria-label')

test('lists the channels by name and leaves Agents and outside chats to their own section', async () => {
  const view = await show([
    chat('vendas'),
    chat('a chat', { kind: undefined, group: undefined }),
    chat('Nina', { group: undefined, faces: [agent] }),
    chat('from Slack', { external: 'slack' }),
    chat('outside Agent', { externalBotDirect: true }),
    chat('Compras', { faces: [agent] }),
    chat('andar 10'),
    chat('andar 2'),
  ])

  assert.deepEqual(
    view.rows().map((row) => row.textContent),
    ['andar 2', 'andar 10', 'Compras', 'vendas'],
  )
  await view.close()
})

test('a row says what waits on the viewer before what is new, and a draft beside what is new', async () => {
  unread = new Set(['a', 'b', 'c'])
  drafts = new Set(['team:a', 'team:b', 'team:d', 'team:e'])
  const view = await show(
    [chat('a', { inputRequests: [question] }), chat('b'), chat('c'), chat('d'), chat('e')],
    'e',
  )
  const rows = view.rows()

  assert.deepEqual(rows.map(dot), [
    'Needs your input',
    'Unread reply',
    'Unread reply',
    undefined,
    undefined,
  ])
  assert.deepEqual(
    rows.map((row) => row.textContent?.includes('Draft')),
    [false, true, false, true, false],
  )
  assert.deepEqual(
    rows.map((row) => row.getAttribute('aria-current')),
    [null, null, null, null, 'page'],
  )
  await view.close()
})

test('folded, the title keeps the news of the rows it hides', async () => {
  unread = new Set(['a'])
  const view = await show([chat('a'), chat('b', { inputRequests: [question] })])

  assert.equal(dot(view.title()), undefined)
  await act(async () => view.title().click())
  assert.equal(view.title().getAttribute('aria-expanded'), 'false')
  assert.equal(view.rows().length, 0)
  assert.equal(dot(view.title()), 'Needs your input')
  await view.close()
})

test('a row opens its channel, and asks for its menu where it was pressed', async () => {
  const view = await show([chat('geral')])
  const row = view.rows()[0]!
  const press = new dom.MouseEvent('contextmenu', {
    bubbles: true,
    cancelable: true,
    clientX: 33,
    clientY: 44,
  })

  await act(async () => row.click())
  assert.deepEqual(opened, ['geral'])
  await act(async () => row.dispatchEvent(press as unknown as Event))
  assert.deepEqual(menus, [{ id: 'geral', x: 33, y: 44 }])
  assert.equal(press.defaultPrevented, true)
  await view.close()
})

test('without a channel it says so and still offers a new one', async () => {
  const view = await show([])

  assert.match(view.host.textContent ?? '', /No channels yet\./)
  assert.ok(view.host.querySelector('button[title="New"]'))
  await view.close()
})
