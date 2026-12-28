// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'
import type { ReactElement, ReactNode } from 'react'

import type { AgentConversation } from '../../api'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

dom.localStorage.setItem('nuphos.locale', 'en')

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../agent/channelPeople', () => ({ leaveSession: async () => {} }))

const { snoozeTimes } = await import('../../views/inbox/snooze')
const { createRoot } = await import('react-dom/client')
const { chatSidebarItem } = await import('./chat-item')
const { SidebarItemContextMenu } = await import('./item-context-menu')

type Item = {
  key: string
  label: string
  submenu?: Item[]
  onSelect: () => void
}

const EMPTY = { settledAt: null, snoozedUntil: null, wokeReason: null }
const conversation: AgentConversation = {
  sessionId: 'chat-a',
  title: 'Launch',
  firstMessage: '',
  messageCount: 0,
  createdAt: '2026-11-16T00:00:00Z',
  lastActiveAt: '2026-11-16T00:00:00Z',
}
const ignore = () => {
  /* not under test */
}

function menuFor(
  row: Partial<AgentConversation>,
  options: {
    lifecycleEnabled?: boolean
    onLifecycleState?: (sessionId: string, change: unknown) => void
    onPickSnoozeTime?: (sessionId: string) => void
  } = {},
): Item[] {
  const item = chatSidebarItem({
    conversation: { ...conversation, ...row },
    teamId: 'team-a',
    active: false,
    runtimeState: undefined,
    unread: false,
  })
  const element = SidebarItemContextMenu({
    menu: { x: 0, y: 0, item },
    teamId: 'team-a',
    onClose: ignore,
    canFavorite: () => false,
    favoriteMatch: ignore,
    toggleFavorite: ignore,
    renameChat: ignore,
    archiveChat: async () => {},
    confirmArchiveBot: ignore,
    confirmLeaveTask: ignore,
    confirmLeaveChat: ignore,
    unlinkChat: () => Promise.resolve(),
    changeGroupPhoto: ignore,
    lifecycleEnabled: options.lifecycleEnabled ?? true,
    onLifecycleState: options.onLifecycleState,
    onPickSnoozeTime: options.onPickSnoozeTime,
  }) as ReactElement<{ items: Item[] }>

  return element.props.items
}

const labels = (items: Item[]) => items.map((item) => item.label)

test('the sidebar menu offers Done for now and the shared Snooze presets', () => {
  const changes: unknown[][] = []
  const picks: string[] = []
  const items = menuFor(
    { lifecycle: { ...EMPTY } },
    {
      onLifecycleState: (sessionId, change) => changes.push([sessionId, change]),
      onPickSnoozeTime: (sessionId) => picks.push(sessionId),
    },
  )

  assert.deepEqual(labels(items).slice(-3), ['Done for now', 'Snooze', 'Archive Job'])
  items.find((item) => item.key === 'done-for-now')!.onSelect()
  const snooze = items.find((item) => item.key === 'snooze')!

  assert.deepEqual(
    (snooze.submenu ?? []).filter((item) => item.label).map((item) => item.label),
    [...snoozeTimes(new Date()).map(({ label }) => label), 'Pick date and time…'],
  )
  snooze.submenu!.find((item) => item.label === '1 hour')!.onSelect()
  snooze.submenu!.find((item) => item.key === 'snooze-pick')!.onSelect()
  assert.deepEqual(changes[0], ['chat-a', { state: 'settled' }])
  assert.equal((changes[1]![1] as { state: string }).state, 'snoozed')
  assert.ok(Date.parse((changes[1]![1] as { until: string }).until) > Date.now())
  assert.deepEqual(picks, ['chat-a'])
})

test('settled offers Mark active and snoozed offers Cancel snooze', () => {
  const changes: unknown[][] = []
  const set = (sessionId: string, change: unknown) => changes.push([sessionId, change])
  const settled = menuFor(
    { lifecycle: { ...EMPTY, settledAt: '2026-12-20T12:00:00Z' } },
    { onLifecycleState: set },
  )
  const snoozed = menuFor(
    { lifecycle: { ...EMPTY, snoozedUntil: '2026-12-21T12:00:00Z' } },
    { onLifecycleState: set },
  )

  settled.find((item) => item.key === 'mark-active')!.onSelect()
  snoozed.find((item) => item.key === 'cancel-snooze')!.onSelect()
  assert.equal(
    settled.some((item) => item.key === 'done-for-now'),
    false,
  )
  assert.equal(
    snoozed.some((item) => item.key === 'done-for-now'),
    false,
  )
  assert.deepEqual(changes, [
    ['chat-a', { state: 'active' }],
    ['chat-a', { state: 'active' }],
  ])
})

test('an older server without lifecycle, or the local switch off, shows none of these actions', () => {
  const oldServer = labels(menuFor({}))
  const switchOff = labels(menuFor({ lifecycle: { ...EMPTY } }, { lifecycleEnabled: false }))

  for (const hidden of ['Done for now', 'Snooze', 'Mark active', 'Cancel snooze']) {
    assert.equal(oldServer.includes(hidden), false, `old server hides ${hidden}`)
    assert.equal(switchOff.includes(hidden), false, `switch off hides ${hidden}`)
  }
  assert.ok(oldServer.includes('Archive Job'))
})

test('the row carries the lifecycle and shows the wake reason only with the switch on', async () => {
  const awake = { ...conversation, lifecycle: { ...EMPTY, wokeReason: 'approval' as const } }
  const shown = chatSidebarItem({
    conversation: awake,
    teamId: 'team-a',
    active: false,
    runtimeState: undefined,
    unread: false,
    lifecycleEnabled: true,
  })
  const hidden = chatSidebarItem({
    conversation: awake,
    teamId: 'team-a',
    active: false,
    runtimeState: undefined,
    unread: false,
    lifecycleEnabled: false,
  })

  assert.deepEqual(shown.lifecycle, awake.lifecycle)
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement('div', null, shown.note as ReactNode)))
  assert.equal(
    container.querySelector('[data-woke-reason]')?.getAttribute('aria-label'),
    'Needs approval',
  )
  await act(() => root.render(createElement('div', null, hidden.note as ReactNode)))
  assert.equal(container.querySelector('[data-woke-reason]'), null)
  await act(() => root.unmount())
  container.remove()
})
