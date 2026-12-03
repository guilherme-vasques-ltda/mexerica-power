// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { SidebarPage } from '../../components/sidebar/swipe-gesture'
import type { Item, Section } from '../../components/sidebar/types'
import type { WorkspaceTabState } from '../../app/workspaceTabState'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { archiveOpener, railTabPicker } = await import('./railActions')
const { useSidebarModeNavigation } =
  await import('../../components/sidebar/useSidebarModeNavigation')
const { sidebarKeyTabUpdate } = await import('../../app/workspace/sidebarKeyTabUpdate')
const { createRoot } = await import('react-dom/client')

const TEAM = 't1'
const noop = () => undefined
const maps = {
  grafanaInstancesByTeam: {},
  githubInstallationsByTeam: {},
  gitlabBindingsByTeam: {},
  gitlabNamespacesByTeam: {},
}
/** Two levels into a scope: an EKS cluster under an AWS account. Back alone climbs one. */
const clusterTab = {
  id: 'tab1',
  scope: {
    kind: 'cluster',
    teamId: TEAM,
    parentKind: 'aws-account',
    parentId: 'acct1',
    clusterName: 'prod',
    provider: 'aws',
  },
  active: 'k8s.pods',
  agentSessionId: null,
} as unknown as WorkspaceTabState

const bot = { key: 'agent-session:chat1', label: 'Bot', enabled: true, channel: true } as Item
const sections: Section[] = [{ title: 'Channels', items: [bot] }]

/** Presses a rail tab from the cluster, with the real page change, and follows the keys it selects. */
async function pressFromCluster(page: SidebarPage, teamSections: Section[]) {
  const selected: string[] = []
  const onSelect = (key: string) => selected.push(key)
  let press: ((next: SidebarPage) => void) | undefined

  function Harness() {
    const changePage = useSidebarModeNavigation(noop, teamSections, {
      scope: { kind: 'team', teamId: TEAM },
      active: clusterTab.active,
      onSelect,
    } as unknown as Parameters<typeof useSidebarModeNavigation>[2])

    press = railTabPicker({
      teamView: false,
      sections: teamSections,
      teamId: TEAM,
      onSelect,
      changePage,
    })

    return null
  }

  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(Harness)))
  press?.(page)
  await act(() => root.unmount())
  const tab = selected.reduce((current, key) => sidebarKeyTabUpdate(key, current, maps), clusterTab)

  return { selected, tab }
}

beforeEach(() => dom.localStorage.clear())

test('from two levels into a scope, the Bots tab reopens the remembered chat in the team', async () => {
  dom.localStorage.setItem(`nuphos.sidebar.selection.${TEAM}.1`, bot.key)
  const { selected, tab } = await pressFromCluster(0, sections)

  assert.deepEqual(selected, ['team.agent', bot.key])
  assert.deepEqual(tab.scope, { kind: 'team', teamId: TEAM })
  assert.equal(tab.active, 'team.agent')
  assert.equal(tab.agentSessionId, 'chat1')
})

test('from two levels into a scope, Inbox and an empty Tasks page land on the team', async () => {
  const inbox = await pressFromCluster(2, sections)

  assert.deepEqual(inbox.selected, ['team.inbox'])
  assert.deepEqual(inbox.tab.scope, { kind: 'team', teamId: TEAM })
  assert.equal(inbox.tab.active, 'team.inbox')

  const tasks = await pressFromCluster(1, sections)

  assert.deepEqual(tasks.selected, ['team.agent'])
  assert.deepEqual(tasks.tab.scope, { kind: 'team', teamId: TEAM })
})

test('Archive opens the list popover only while the list is on screen', () => {
  const calls: string[] = []
  const show = () => calls.push('popover')
  const onSelect = (key: string) => calls.push(key)

  archiveOpener({ teamView: true, listHidden: false, show, onSelect })()
  // Collapsed and not peeking: the popover would hang off an off-screen row.
  archiveOpener({ teamView: true, listHidden: true, show, onSelect })()
  // A scope in the list's place: the pages holding the popover are not there.
  archiveOpener({ teamView: false, listHidden: false, show, onSelect })()
  assert.deepEqual(calls, ['popover', 'team.archived-chats', 'team.archived-chats'])
})
