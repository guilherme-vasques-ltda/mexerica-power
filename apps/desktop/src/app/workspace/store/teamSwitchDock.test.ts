import assert from 'node:assert/strict'
import { test } from 'node:test'

import {
  collectExecScopes,
  collectLiveSshTabs,
  collectLocalTerminalTabIds,
  planExecTeardown,
  planSshTeardown,
} from '../../../lib/terminalTabTeardown.ts'
import { getBrowserAudio, toggleBrowserAudio } from '../../../mexerica/browser-audio/store.ts'
import { terminalLinkNavigation } from '../../../mexerica/terminal-links/terminalLinks.ts'
import { createWorkspaceTab } from '../../workspaceTabFactory.ts'
import {
  MAX_RESIDENT_SESSION_TAB_BUCKETS,
  NO_SESSION_TAB_BUCKET_KEY,
} from '../../workspaceTabState.ts'

import { canWaitForTeam, parkedDockKey } from './parkedDocks.ts'
import {
  createWorkspaceState,
  selectAllResidentTabs,
  selectCurrentBucket,
  selectScope,
} from './workspaceState.ts'
import { createWorkspaceStore } from './workspaceStore.ts'
import { hydrateWorkspaceState, serializeWorkspaceBuckets } from './workspaceStorePersistence.ts'

import type { WorkspaceTabState } from '../../workspaceTabState'

const TEAM_A = 'aaaaaaaaaaaaaaaaaaaaaaaa'
const TEAM_B = 'bbbbbbbbbbbbbbbbbbbbbbbb'

let seq = 0
const createTab = (teamId: string, active = 'team.new-tab') => ({
  ...createWorkspaceTab(teamId),
  id: `tab-${String(++seq)}`,
  active,
})

/** Home in team A with a terminal in front of a browser tab, after `open` brought its page up. */
function setup(open: (actions: ReturnType<typeof createWorkspaceStore>['actions']) => void) {
  const store = createWorkspaceStore(createWorkspaceState(), { createTab })
  const browser = createTab(TEAM_A, 'team.browser')
  const terminal = createTab(TEAM_A, 'team.terminal')

  store.actions.retainTeams([TEAM_A, TEAM_B], TEAM_A)
  open(store.actions)
  store.actions.openTab(browser, { openDock: true })
  store.actions.openTab(terminal, { openDock: true })
  const dock = () => selectCurrentBucket(store.getState())
  const pages = () => dock().tabs.map((tab) => [tab.scope.teamId, tab.active])
  const shells = () => [...collectLocalTerminalTabIds(selectAllResidentTabs(store.getState()))]

  return { ...store, browser, terminal, dock, pages, shells }
}

/** What useWorkspaceTabSync does on every published state: ends the sessions whose tab is gone. */
function observeTeardown(store: ReturnType<typeof createWorkspaceStore>) {
  const ended: string[] = []
  const read = () => {
    const tabs = selectAllResidentTabs(store.getState())

    return {
      ssh: collectLiveSshTabs(tabs),
      local: collectLocalTerminalTabIds(tabs),
      exec: collectExecScopes(tabs),
    }
  }
  let live = read()

  store.subscribe(() => {
    const next = read()

    ended.push(...planSshTeardown(live.ssh, next.ssh).closedTabIds)
    for (const id of live.local) if (!next.local.has(id)) ended.push(id)
    for (const { tabId, scope } of planExecTeardown(live.exec, next.exec))
      if (scope === null && live.exec.get(tabId)) ended.push(tabId)
    live = next
  })

  return ended
}

const CLUSTER = { kind: 'cluster', teamId: TEAM_A, namespace: 'default' } as const

/** Every kind of tab that holds a session on another machine. */
const remoteTabs = (): Record<string, WorkspaceTabState> => {
  const account = {
    ...createTab(TEAM_A, 'aws.ec2'),
    scope: { kind: 'aws-account', teamId: TEAM_A } as unknown as WorkspaceTabState['scope'],
  }
  const cluster = {
    ...createTab(TEAM_A, 'cluster.nodes'),
    scope: CLUSTER as unknown as WorkspaceTabState['scope'],
    kubeconfigContext: 'ctx',
  }
  const ssh = {
    instanceName: 'i',
    region: 'r',
    publicIp: null,
    username: null,
    sessionId: 'ssh-1',
    status: 'connected' as const,
    error: null,
  }

  return {
    ssh: { ...account, sshTerminal: ssh },
    'ssh connecting': {
      ...createTab(TEAM_A, 'team.files'),
      sshTerminal: { ...ssh, sessionId: null, status: 'connecting' },
    },
    'pod shell': {
      ...cluster,
      id: `tab-${String(++seq)}`,
      target: { kind: 'Pod', namespace: 'default', name: 'p' } as WorkspaceTabState['target'],
    },
    'node shell': {
      ...cluster,
      id: `tab-${String(++seq)}`,
      target: { kind: 'Node', namespace: null, name: 'n' } as WorkspaceTabState['target'],
    },
    'runtime terminal': { ...createTab(TEAM_A, 'team.terminal'), filter: 'runtime' },
    desktop: { ...createTab(TEAM_A, 'team.desktop'), filter: 'box' },
  }
}

const toHome = (actions: ReturnType<typeof createWorkspaceStore>['actions']) =>
  actions.selectSession(null)

const inbox = (actions: ReturnType<typeof createWorkspaceStore>['actions']) =>
  actions.openMainPage(TEAM_A, (tab) => ({ ...tab, active: 'team.inbox' }))

test('Home’s tabs and its running terminal wait for their team, and never show in another', () => {
  const { browser, terminal, dock, pages, ...store } = setup(toHome)
  const { actions, getState } = store
  const ended = observeTeardown(store)

  actions.switchTeam(TEAM_B)
  assert.deepEqual(pages(), [[TEAM_B, 'team.new-tab']])
  assert.equal(selectScope(getState())?.teamId, TEAM_B)
  actions.updateActiveTab((tab) => ({ ...tab, active: 'team.files' }))

  actions.switchTeam(TEAM_A)
  assert.deepEqual(
    dock().tabs.map((tab) => tab.id),
    [browser.id, terminal.id],
  )
  assert.equal(dock().activeTabId, terminal.id)
  assert.deepEqual(ended, [])

  actions.switchTeam(TEAM_B)
  assert.deepEqual(pages(), [[TEAM_B, 'team.files']])
})

test('sessions on other machines end at the switch, and the local terminal beside them does not', () => {
  for (const open of [toHome, inbox]) {
    const { browser, terminal, ...store } = setup(open)
    const remote = remoteTabs()

    for (const tab of Object.values(remote)) store.actions.openTab(tab)
    const ended = observeTeardown(store)

    store.actions.switchTeam(TEAM_B)
    const left = selectAllResidentTabs(store.getState()).filter(
      (tab) => tab.scope.teamId === TEAM_A && tab.active !== 'team.inbox',
    )

    assert.deepEqual(
      left.map((tab) => tab.id),
      [browser.id, terminal.id],
    )
    // A Desktop has no shell to end: its page goes with the tab.
    assert.deepEqual(
      ended.toSorted(),
      ['ssh', 'ssh connecting', 'pod shell', 'node shell', 'runtime terminal']
        .map((kind) => remote[kind].id)
        .toSorted(),
    )
  }
})

test('only listed pages wait, so a page added later ends by default', () => {
  for (const [kind, tab] of Object.entries(remoteTabs()))
    assert.equal(canWaitForTeam(tab), false, kind)
  for (const active of [
    'team.a-page-added-later',
    'team.project-commands',
    'team.mobile-simulator',
    'team.turn-changes',
  ])
    assert.equal(canWaitForTeam(createTab(TEAM_A, active)), false, active)
  assert.equal(canWaitForTeam({ ...createTab(TEAM_A, 'team.files'), switching: true }), false)
  for (const active of ['team.terminal', 'team.browser', 'team.files', 'team.architecture'])
    assert.equal(canWaitForTeam(createTab(TEAM_A, active)), true, active)
})

test('choosing the team already open keeps its tabs, but still ends its remote shells', () => {
  const { browser, terminal, dock, ...store } = setup(toHome)
  const { ssh } = remoteTabs()

  store.actions.openTab(ssh)
  const ended = observeTeardown(store)

  store.actions.switchTeam(TEAM_A)
  assert.deepEqual(
    dock().tabs.map((tab) => tab.id),
    [browser.id, terminal.id],
  )
  assert.deepEqual(ended, [ssh.id])
})

test('a waiting dock stays closed when its terminal opens a link, and ends with its team', () => {
  const { terminal, pages, ...store } = setup(toHome)
  const { actions, getState } = store

  actions.switchTeam(TEAM_B)
  const link = terminalLinkNavigation(getState(), { id: terminal.id, url: 'https://example.com/' })

  assert.ok(link)
  actions.openTabInSession(link.sessionId, link.tab, { openDock: true })
  assert.deepEqual(pages(), [[TEAM_B, 'team.new-tab']])
  assert.equal(getState().buckets[link.sessionId].dockOpen, false)
  assert.equal(getState().buckets[link.sessionId].tabs.length, 3)

  actions.removeTeam(TEAM_A)
  assert.deepEqual(Object.keys(getState().buckets), [NO_SESSION_TAB_BUCKET_KEY])
})

test('a tab that turns into a remote page while it waits ends', () => {
  const { browser, terminal, ...store } = setup(toHome)
  const pod = remoteTabs()['pod shell']

  store.actions.switchTeam(TEAM_B)
  store.actions.updateTab(browser.id, (tab) => ({ ...pod, id: tab.id }))
  assert.deepEqual(
    store
      .getState()
      .buckets[parkedDockKey(NO_SESSION_TAB_BUCKET_KEY, TEAM_A)].tabs.map((tab) => tab.id),
    [terminal.id],
  )
})

test('a dock whose front tab ended waits on a tab already opened, not on an unseen page', () => {
  const store = createWorkspaceStore(createWorkspaceState(), { createTab })
  const unseen = createTab(TEAM_A, 'team.browser')
  const terminal = createTab(TEAM_A, 'team.terminal')

  store.actions.retainTeams([TEAM_A, TEAM_B], TEAM_A)
  store.actions.openTab(terminal, { openDock: true })
  store.actions.openTab(unseen, { background: true })
  store.actions.reorderTab(unseen.id, terminal.id, 'before')
  store.actions.openTab(remoteTabs().ssh)
  store.actions.switchTeam(TEAM_B)
  const parked = store.getState().buckets[parkedDockKey(NO_SESSION_TAB_BUCKET_KEY, TEAM_A)]

  assert.equal(parked.activeTabId, terminal.id)
  assert.equal(parked.mountedTabIds.has(unseen.id), false)
})

test('an account that is no longer in the team loses the tabs that waited for it', () => {
  const { actions, getState, shells } = setup(toHome)

  actions.switchTeam(TEAM_B)
  actions.retainTeams([TEAM_B], TEAM_B)
  assert.deepEqual(shells(), [])
  assert.deepEqual(Object.keys(getState().buckets), [NO_SESSION_TAB_BUCKET_KEY])
})

test('a waiting dock counts among the resident docks: the least recently used one goes first', () => {
  const { actions, getState, shells, terminal } = setup(toHome)
  const openChat = (id: string) => {
    actions.selectSession(id, { teamId: TEAM_B })
    actions.openTab(createTab(TEAM_B, 'team.files'))
  }
  const full = MAX_RESIDENT_SESSION_TAB_BUCKETS

  openChat('older-chat')
  actions.selectSession(null)
  actions.switchTeam(TEAM_B)
  // Home's dock, the waiting one and this many chats fill the limit.
  for (let index = 0; index < full - 2; index += 1) openChat(`chat-${String(index)}`)
  assert.equal(Object.keys(getState().buckets).length, full)
  assert.equal('older-chat' in getState().buckets, false)
  assert.deepEqual(shells(), [terminal.id])

  openChat('one-more')
  openChat('and-another')
  assert.equal(Object.keys(getState().buckets).length, full)
  assert.deepEqual(shells(), [])
})

test('the dock beside the Inbox waits for its team too', () => {
  const { actions, terminal, dock, shells } = setup(inbox)

  actions.switchTeam(TEAM_B)
  assert.deepEqual(shells(), [terminal.id])
  actions.switchTeam(TEAM_A)
  inbox(actions)
  assert.equal(dock().activeTabId, terminal.id)
})

test('leaving the team ends the tabs that waited for it, and leaves nothing in their place', () => {
  const { actions, getState, shells } = setup(toHome)

  actions.switchTeam(TEAM_B)
  actions.removeTeam(TEAM_A)

  assert.deepEqual(shells(), [])
  assert.deepEqual(Object.keys(getState().buckets), [NO_SESSION_TAB_BUCKET_KEY])
})

test('a New Tab nobody used does not wait, and visits do not pile docks up', () => {
  const store = createWorkspaceStore(createWorkspaceState(), { createTab })

  store.actions.retainTeams([TEAM_A, TEAM_B], TEAM_A)
  store.actions.setDockOpen(true)
  for (const team of [TEAM_B, TEAM_A, TEAM_B, TEAM_A]) store.actions.switchTeam(team)

  assert.deepEqual(Object.keys(store.getState().buckets), [NO_SESSION_TAB_BUCKET_KEY])
  assert.equal(selectCurrentBucket(store.getState()).tabs.length, 1)
})

test('a waiting tab keeps the sound the person chose', () => {
  const { actions, browser } = setup(toHome)

  toggleBrowserAudio(browser.id)
  actions.switchTeam(TEAM_B)
  assert.equal(getBrowserAudio(browser.id).muted, true)
  actions.switchTeam(TEAM_A)
  assert.equal(getBrowserAudio(browser.id).muted, true)
})

test('waiting tabs are saved with their team and are back after a restart', () => {
  const { actions, getState } = setup(toHome)

  actions.switchTeam(TEAM_B)
  const saved = serializeWorkspaceBuckets(getState().buckets)

  assert.ok(`${NO_SESSION_TAB_BUCKET_KEY}:${TEAM_A}` in saved)
  const restarted = createWorkspaceStore(hydrateWorkspaceState(saved), { createTab })

  restarted.actions.retainTeams([TEAM_A, TEAM_B], TEAM_B)
  restarted.actions.switchTeam(TEAM_A)
  assert.equal(selectCurrentBucket(restarted.getState()).tabs.length, 2)
  // An older version reads the same file: it knows the waiting dock as one more dock it never shows.
  assert.deepEqual(
    Object.values(saved).map((dock) => Object.keys(dock).toSorted()),
    Object.values(saved).map(() => ['activeIndex', 'tabs']),
  )
})
