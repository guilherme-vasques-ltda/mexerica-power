import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AgentConversation } from '../../../../api'
import type {
  Item,
  ItemMenuRequest,
  Section,
  SidebarLifecycle,
} from '../../../../components/sidebar/types'

const dom = new Window({ url: 'http://localhost' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })
dom.localStorage.setItem('nuphos.locale', 'en')

const LIFECYCLE = { active: {}, snoozed: { snoozedUntil: '2999-01-01T00:00:00.000Z' } }
const chat = (sessionId: string, state: keyof typeof LIFECYCLE, extra: object = {}) =>
  ({
    sessionId,
    title: sessionId,
    lifecycle: LIFECYCLE[state],
    listedLifecycle: LIFECYCLE[state],
    lastActiveAt: '2026-12-31T10:00:00.000Z',
    ...extra,
  }) as unknown as AgentConversation
const channel = { kind: 'channel', group: true }
const mail = chat('Mail', 'active')
const general = chat('general', 'active', channel)
const launch = chat('launch', 'snoozed', channel)
const paused = chat('Paused', 'snoozed')

mock.module('../../../../api', () => ({ api: {} }))
mock.module('../../../../components/ui/toast', () => ({ toast: {} }))
mock.module('../../../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [mail, general, launch, paused] }),
}))
mock.module('../../../../components/sidebar/SidebarBotPins', () => ({
  SidebarBotPins: ({ children }: { children: React.ReactNode }) => children,
}))
mock.module('../../../../components/sidebar/sections-list', () => ({
  SidebarSectionList: ({ sections }: { sections: Section[] }) =>
    sections.flatMap((section) =>
      section.items.map((item) =>
        createElement('p', { key: item.key, 'data-agent-row': '' }, item.label),
      ),
    ),
}))
mock.module('../../../home/useBotSections', () => ({
  useBotSections: () => ({ ready: false, sections: [], edit: () => Promise.resolve() }),
}))
mock.module('../../../projects/sidebar-section/ProjectsSidebarSection', () => ({
  ProjectsSidebarSection: () => createElement('p', { 'data-projects': '' }, 'Projects'),
}))
mock.module('../../../channels/useOpenChannels', () => ({
  useOpenChannels: () => ({ available: true }),
}))

const { BergaList } = await import('./BergaList')
const { createRoot } = await import('react-dom/client')

const item = (row: AgentConversation, unread = false) =>
  ({
    key: `agent-session:${row.sessionId}`,
    label: row.title,
    enabled: true,
    unread,
    ...(row.kind === 'channel' ? { channel: true } : { bot: true }),
  }) as Item

async function render(
  sessions: AgentConversation[],
  filter: SidebarLifecycle['filter'],
  items = sessions.map((row) => item(row)),
  folded: string[] = [],
) {
  const container = dom.document.createElement('div')
  const menus: ItemMenuRequest[] = []
  const filters: string[] = []
  let archive = 0

  dom.document.body.replaceChildren(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () =>
    root.render(
      createElement(BergaList, {
        sessions,
        openId: null,
        sections: [{ title: 'Channels', items }],
        onScroll: () => {},
        lifecycle: { enabled: true, filter, setFilter: (next) => filters.push(next) },
        onOpenArchive: () => {
          archive += 1
        },
        listProps: {
          active: 'team.agent',
          scope: { kind: 'team', teamId: 'team' },
          teamView: true,
          newChatActive: false,
          archivingIds: new Set<string>(),
          isGroupCollapsed: ({ title }) => folded.includes(title ?? ''),
          toggleGroup: () => {},
          favoriteMatch: () => undefined,
          canFavorite: () => true,
          toggleFavorite: () => {},
          onItemMenu: (menu) => menus.push(menu),
          onSelect: () => {},
        },
      }),
    ),
  )
  const texts = (selector: string) =>
    [...container.querySelectorAll(selector)].map((node) => node.textContent)
  const pick = async (role: string, name: string) => {
    await act(async () =>
      (container.querySelector('button[aria-label^="Status"]') as unknown as HTMLElement).click(),
    )
    await act(async () =>
      (
        [...dom.document.querySelectorAll(`[role="${role}"]`)].find(
          (node) => node.textContent === name,
        ) as unknown as HTMLElement
      ).click(),
    )
  }

  return {
    container,
    menus,
    filters,
    archived: () => archive,
    agents: () => texts('[data-agent-row]'),
    channels: () => texts('[data-channels-section] li'),
    projects: () => texts('[data-projects]').length,
    pick,
    unmount: () => act(async () => root.unmount()),
  }
}

test('a channel shows once, under Channels, and its menu offers no folder', async () => {
  const view = await render([mail, general], 'active')

  try {
    assert.deepEqual(view.agents(), ['Mail'])
    assert.deepEqual(view.channels(), ['general'])
    const row = view.container.querySelector('[data-channels-section] li button')

    await act(async () => {
      row?.dispatchEvent(new dom.MouseEvent('contextmenu', { bubbles: true, clientX: 4 }))
    })
    assert.equal(view.menus[0]?.item.key, 'agent-session:general')
    assert.equal(view.menus[0]?.fixed, true)
  } finally {
    await view.unmount()
  }
})

test('the filter changes only the Agents, and a snoozed channel is found in it', async () => {
  const view = await render([launch, paused], 'snoozed')

  try {
    assert.deepEqual(view.agents(), ['launch', 'Paused'])
    assert.deepEqual(view.channels(), ['general'])
    assert.equal(view.projects(), 1)
  } finally {
    await view.unmount()
  }
})

test('one menu has the states, the unread and the archive', async () => {
  const read = chat('Read', 'active')
  const view = await render([mail, read, general], 'active', [
    item(mail, true),
    item(read),
    item(general, true),
  ])

  try {
    await view.pick('menuitemradio', 'Done')
    assert.deepEqual(view.filters, ['settled'])
    await view.pick('menuitemcheckbox', 'Unread only')
    assert.deepEqual(view.agents(), ['Mail'])
    assert.deepEqual(view.channels(), ['general'])
    assert.equal(view.projects(), 1)
  } finally {
    await view.unmount()
  }
  const again = await render([mail], 'active')

  try {
    await again.pick('menuitem', 'Archived')
    assert.equal(again.archived(), 1)
  } finally {
    await again.unmount()
  }
})

test('folded, the Agents leave the screen and the title says there is something to read', async () => {
  const view = await render([mail], 'active', [item(mail, true)], ['agents-sidebar'])

  try {
    assert.deepEqual(view.agents(), [])
    assert.ok(view.container.querySelector('[data-berga-agents] [aria-label="Unread reply"]'))
    assert.equal(view.projects(), 1)
  } finally {
    await view.unmount()
  }
})
