import assert from 'node:assert/strict'

import { QueryClientProvider } from '@tanstack/react-query'
import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, createRef, useEffect } from 'react'

import type { ReactNode } from 'react'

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

const silent = (name: string): unknown =>
  new Proxy(
    () =>
      name.startsWith('on') || name === 'subscribe'
        ? () => {}
        : Promise.resolve({ groups: [], conversations: [], resources: [], topics: [] }),
    { get: (_target, key: string) => (key === 'then' ? undefined : silent(key)) },
  )

Reflect.set(dom, 'api', silent('api'))

let privateRooms = true
let berga = true
let council: { enabled: boolean } | undefined = { enabled: true }

mock.module('../../private-room/use-private-room', () => ({
  usePrivateCapabilities: () => ({ privateRooms }),
}))
mock.module('../council/queries', () => ({
  useCouncilAvailable: () => council !== undefined,
  useCouncilSettings: () => ({ data: council, isError: false }),
  useCouncilRequests: () => ({ data: [], isPending: false, isError: false, dataUpdatedAt: 0 }),
  useCouncilWrite: () => ({ isPending: false, mutate: () => {} }),
  useCouncilRequest: () => ({}),
  useCouncilOffer: () => ({}),
}))
mock.module('../../../components/agent/AgentPanel', () => ({
  AgentPanel: ({ onTitleChange }: { onTitleChange: (...heading: unknown[]) => void }) => {
    useEffect(() => {
      onTitleChange('Berga', 'chat', undefined, true, undefined, true, true)
    }, [onTitleChange])

    return null
  },
}))
mock.module('../../../app/workspace/useConversationProject.tsx', () => ({
  useConversationProject: () => ({ berga, badge: null, menu: null, managed: false }),
}))
mock.module('../../../components/agent/summary/ChatSummaryPanel', () => ({
  ChatSummaryPanel: () => null,
}))
for (const [path, name] of [
  ['SessionParticipants', 'SessionParticipants'],
  ['SessionTitlebarResources', 'SessionTitlebarResources'],
  ['SessionHeaderMenu', 'SessionHeaderMenu'],
])
  mock.module(`../../../components/agent/${path}`, () => ({ [name]: () => null }))
mock.module('../TowerSide', () => ({ TowerSidePanel: () => null, TowerToggle: () => null }))

const { queryClient } = await import('../../../lib/query/client')
const { setBergaScreen } = await import('./preference')
const { BergaScreenContext } = await import('./context')
const { BergaHeaderMenu } = await import('./BergaHeaderMenu')
const { BoxMenuItems } = await import('./BoxMenuItems')
const { AiMenuRows } = await import('./AiMenuRows')
const { IncognitoToggle } = await import('../../private-room/Incognito')
const { CouncilConversation } = await import('../council/CouncilConversation')
const { ChatContextStatus } = await import('../../chat/ChatContextStatus')
const { TurnRail } = await import('../../../components/agent/panel/TurnRail')
const { Menu, MenuContent } = await import('../../../components/ui/menu')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { WorkspaceAgentPane } = await import('../../../app/workspace/WorkspaceAgentPane')
const { createRoot } = await import('react-dom/client')

let unmount = () => {}

beforeEach(async () => {
  await act(async () => unmount())
  privateRooms = true
  berga = true
  council = { enabled: true }
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
})

const settle = () => act(() => new Promise((resolve) => setTimeout(resolve, 30)))

async function render(node: ReactNode, screen = true) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  unmount = () => root.unmount()
  await act(() =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: 'me', name: 'Ana' } as never },
          createElement(BergaScreenContext.Provider, { value: screen }, node),
        ),
      ),
    ),
  )
  await settle()
}

const all = (selector: string) => [
  ...(dom.document.body.querySelectorAll(selector) as unknown as HTMLElement[]),
]
const rows = () => all('[role="menuitem"]')
const names = () => rows().map((row) => row.textContent)

async function press(element: HTMLElement, key = 'Enter') {
  await act(async () => {
    element.focus()
    element.dispatchEvent(
      new dom.KeyboardEvent('keydown', { key, bubbles: true }) as unknown as Event,
    )
    if (element.tagName === 'BUTTON' && key === 'Enter') element.click()
  })
  await settle()
}

const headerMenu = (extra: Record<string, unknown> = {}) =>
  createElement(BergaHeaderMenu, {
    anchor: createRef<HTMLButtonElement>(),
    sessionId: 'chat',
    pendingCount: 0,
    activity: true,
    dockOpen: false,
    dockInMenu: true,
    onToggleDock: () => {},
    ...extra,
  })
const openHeaderMenu = () => press(all('[data-berga-header-menu]')[0])

test('the header menu lists what left the header, in order, and runs it by keyboard', async () => {
  let docked = 0
  let closed = 0

  await render([
    createElement(IncognitoToggle, { key: 'incognito', bot: 'chat', inMenu: true }),
    createElement(
      'div',
      { key: 'menu' },
      headerMenu({
        onToggleDock: () => {
          docked += 1
        },
        onClosePane: () => {
          closed += 1
        },
      }),
    ),
  ])
  assert.equal(all('[data-incognito-toggle]').length, 0)
  await openHeaderMenu()
  assert.deepEqual(names(), [
    'Incognito',
    'Technical activity',
    'Berga detailsCtrl+I',
    'Files and terminalCtrl+J',
    'Close paneCtrl+W',
  ])
  await press(rows()[3])
  assert.equal(docked, 1)
  await openHeaderMenu()
  await press(rows()[4])
  assert.equal(closed, 1)
})

test('what the server does not offer has no row, and an open dock has its own button', async () => {
  privateRooms = false
  await render([
    createElement(IncognitoToggle, { key: 'incognito', bot: 'chat', inMenu: true }),
    createElement('div', { key: 'menu' }, headerMenu({ dockOpen: true, activity: false })),
  ])
  await openHeaderMenu()
  assert.deepEqual(names(), ['Berga detailsCtrl+I'])
})

const councilChat = () =>
  createElement(CouncilConversation, { teamId: 'team', userId: 'me', sessionId: 'chat' })
const plus = () =>
  createElement(
    Menu,
    { open: true },
    createElement(MenuContent, null, createElement(BoxMenuItems, { onPick: () => {} })),
  )

test('advice and council settings leave the transcript for the + menu', async () => {
  await render([
    createElement('div', { key: 'chat' }, councilChat()),
    createElement('div', { key: 'plus' }, plus()),
  ])
  assert.equal(all('section button').length, 0)
  assert.deepEqual(names(), ['Ask for advice', 'Council settings'])
})

test('a council that is off has no advice row and says so on its settings', async () => {
  council = { enabled: false }
  await render([
    createElement('div', { key: 'chat' }, councilChat()),
    createElement('div', { key: 'plus' }, plus()),
  ])
  assert.deepEqual(names(), ['Council settingsCouncil is off.'])
})

test('outside the new screen the transcript keeps its buttons and no menu gains a row', async () => {
  await render(
    [
      createElement('div', { key: 'chat' }, councilChat()),
      createElement('div', { key: 'plus' }, plus()),
    ],
    false,
  )
  assert.equal(all('section button').length, 2)
  assert.deepEqual(names(), [])
})

const usage = { usedTokens: 48_000, limitTokens: 200_000 }

test('conversation space is a row of the AI menu only with a number, and opens its detail', async () => {
  const anchor = createRef<HTMLElement>()

  await render([
    createElement(ChatContextStatus, { key: 'context', usage, menuAnchor: anchor }),
    createElement(AiMenuRows, { key: 'rows', popover: true, onPick: (run) => run?.() }),
  ])
  const [row] = all('[data-ai-menu-rows] button')

  assert.match(row.textContent ?? '', /24% of the conversation space used/)
  await press(row)
  assert.equal(all('[aria-label="Conversation usage"]').length, 1)
})

test('without a number the AI menu has no conversation space row', async () => {
  await render([
    createElement(ChatContextStatus, { key: 'context', menuAnchor: createRef<HTMLElement>() }),
    createElement(AiMenuRows, { key: 'rows', popover: true, onPick: () => {} }),
  ])
  assert.equal(all('[data-ai-menu-rows]').length, 0)
})

const messages = ['one', 'two', 'three', 'four'].map((id) => ({
  id,
  role: 'user',
  parts: [{ type: 'text', text: id }],
  metadata: { sender: { type: 'user', id: 'me' } },
}))
const rail = () =>
  createElement(TurnRail, {
    messages: messages as never,
    scrollRef: createRef<HTMLDivElement>(),
    onBeforeJump: () => {},
    userId: 'me',
  })

test('the ticks are not drawn and the list of my messages opens from the header menu', async () => {
  await render([
    createElement('div', { key: 'rail' }, rail()),
    createElement('div', { key: 'menu' }, headerMenu()),
  ])
  assert.equal(all('nav button').length, 0)
  await openHeaderMenu()
  assert.equal(names()[0], 'Go to a message')
  await press(rows()[0])
  assert.match(dom.document.body.textContent, /My requests/)
})

test('outside the new screen the rail keeps its button and ticks', async () => {
  await render(rail(), false)
  assert.equal(all('nav button').length, 4)
  assert.equal(all('[aria-label="My requests"]').length, 1)
})

const pane = () => {
  const noop = () => {}
  const ws = new Proxy(
    { selectedSessionId: 'chat', workspaceActions: {}, mainPageOpen: false },
    { get: (known, key) => (key in known ? known[key as keyof typeof known] : noop) },
  )

  return createElement(WorkspaceAgentPane, {
    ws: ws as never,
    teamId: 'team',
    user: { id: 'me', name: 'Ana' } as never,
  })
}
const header = () => ({
  menu: all('[data-berga-header-menu]').length,
  activity: all('[data-activity-detail-menu]').length,
  summary: all('[data-summary-toggle]').length,
})

test("only Berga's chat with the switch on has the single header menu", async () => {
  await render(pane())
  assert.deepEqual(header(), { menu: 0, activity: 1, summary: 1 })
  await act(async () => setBergaScreen('team', 'me', true))
  await settle()
  assert.deepEqual(header(), { menu: 1, activity: 0, summary: 0 })
})

test('another chat keeps its header with the switch on', async () => {
  berga = false
  setBergaScreen('team', 'me', true)
  await render(pane())
  assert.deepEqual(header(), { menu: 0, activity: 1, summary: 1 })
})

test('Ctrl+I still opens the details while their button is a menu row', async () => {
  setBergaScreen('team', 'me', true)
  await render(pane())
  const shortcut = new dom.KeyboardEvent('keydown', {
    key: 'i',
    code: 'KeyI',
    ctrlKey: true,
    metaKey: false,
    cancelable: true,
  })

  await act(async () => void dom.dispatchEvent(shortcut))
  assert.equal(shortcut.defaultPrevented, true)
})
