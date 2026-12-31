import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type {
  TodoistAccount,
  TodoistLink,
  TodoistPreview,
  TodoistState,
} from '../../../shared/mexerica/todoist'

const calls: { name: string; args: unknown[] }[] = []

let latest: TodoistState | null = null
const conversation = (botId: string) => ({
  sessionId: 'private',
  teamId: 'team',
  kind: 'channel',
  faces: [{ id: botId, agent: true }],
  agentSessionIds: [botId],
  isOwner: true,
  owner: { id: 'me' },
  generalAccess: 'none',
  participantIds: ['me'],
  readOnly: false,
  archivedAt: null as string | null,
})
let destination = conversation('b1')
let opening: Promise<void> | undefined

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'error', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: (...args: unknown[]) => calls.push({ name: 'success', args }),
  },
}))
mock.module('../../components/ConfirmDialog', () => ({
  ConfirmDialog: (props: {
    open: boolean
    title: string
    description: string
    confirmLabel: string
    onConfirm: () => void
  }) =>
    props.open
      ? createElement(
          'div',
          { role: 'alertdialog' },
          props.title,
          props.description,
          createElement('button', { type: 'button', onClick: props.onConfirm }, props.confirmLabel),
        )
      : null,
}))
mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    disabled?: boolean
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'div',
      { role: 'group', 'aria-label': props.ariaLabel },
      props.options.map(({ value, label }) =>
        createElement(
          'button',
          {
            key: value,
            type: 'button',
            disabled: props.disabled,
            onClick: () => props.onValueChange(value),
          },
          label,
        ),
      ),
    ),
}))
mock.module('../composio/ConnectionLogo', () => ({ ConnectionLogo: () => null }))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: [
      { sessionId: 'b1', title: 'Agenda', isOwner: true, avatar: '05-rembrandt' },
      { sessionId: 'b2', title: 'Notes', isOwner: true, avatar: '05-rembrandt' },
      { sessionId: 'leader', title: 'Berga', isOwner: true, avatar: '05-rembrandt', berga: true },
      { sessionId: 'other', title: 'Other', isOwner: false, avatar: '05-rembrandt' },
    ],
  }),
}))

const account = (extra: Partial<TodoistAccount> = {}): TodoistAccount => ({
  email: 'ana@example.com',
  name: 'Ana Exemplo',
  status: 'active',
  readOnly: false,
  bots: [],
  allProjects: false,
  projectIds: [],
  ...extra,
})
const link = (extra: Partial<TodoistLink> = {}): TodoistLink => ({
  project: { id: 'p1', name: 'Casa' },
  listId: 'inbox',
  state: 'active',
  problem: null,
  running: false,
  linked: 2,
  held: [],
  ended: 0,
  conflicts: [],
  syncedAt: '2026-12-24T12:00:00.000Z',
  ...extra,
})
const state = (extra: Partial<TodoistState> = {}): TodoistState => ({
  available: true,
  bots: null,
  sync: { available: true, account: null, lists: [], link: null },
  ...extra,
})
const syncing = (extra: Partial<TodoistState['sync']>): TodoistState =>
  state({ sync: { available: true, account: account(), lists: [], link: null, ...extra } })

const preview: TodoistPreview = {
  project: { id: 'p1', name: 'Casa' },
  listId: 'inbox',
  toMexerica: { count: 2, titles: ['Regar plantas'] },
  toTodoist: { count: 1, titles: ['Pagar luz'] },
  joined: 1,
  differing: 1,
  held: [{ side: 'todoist', title: 'Treinar', reason: 'repeats' }],
  fits: true,
  token: 'seen',
}
const record =
  (name: string, reply?: unknown) =>
  async (...args: unknown[]) => {
    calls.push({ name, args })

    return reply
  }
const windowApi = {
  agentListConversations: async (teamId: string, options: { cursor?: string }) => {
    calls.push({ name: 'list', args: [teamId, options.cursor] })

    return options.cursor
      ? {
          conversations: [
            { ...conversation('other'), sessionId: 'unrelated' },
            conversation(destination.agentSessionIds[0]!),
          ],
          nextCursor: null,
        }
      : {
          conversations: [{ ...destination, sessionId: 'old', archivedAt: '2026-01-01' }],
          nextCursor: 'next',
        }
  },
  agentGetConversation: async (...args: unknown[]) => {
    calls.push({ name: 'chat', args })
    await opening

    return destination
  },
  agentSetConversationArchived: record('archive'),
  mexericaTodoistList: async () => latest,
  mexericaTodoistStart: record('start'),
  mexericaTodoistDisconnect: record('disconnect', { revoked: true }),
  mexericaTodoistProjects: async () => [
    { id: 'p0', name: 'Inbox', shared: false, inbox: true },
    { id: 'p1', name: 'Casa', shared: true, inbox: false },
  ],
  mexericaTodoistSetProjects: record('setProjects', account()),
  mexericaTodoistSetBot: record('setBot', account()),
  mexericaTodoistPreviewSync: record('preview', preview),
  mexericaTodoistStartSync: record('startSync', link()),
  mexericaTodoistPauseSync: record('pause', link()),
  mexericaTodoistSyncNow: record('syncNow', link()),
  mexericaTodoistResolve: record('resolve', link()),
  mexericaTodoistStopSync: record('stopSync'),
}
const wait = () => new Promise((resolve) => setTimeout(resolve, 20))

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    CustomEvent: dom.CustomEvent,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

async function render(shown: TodoistState) {
  const { TodoistPage } = await import('./TodoistPage')
  const dom = setUpDom()
  const { listenOpenInApp } = await import('../../app/workspace/openInApp')

  const stop = listenOpenInApp(
    new Map([['pane', (href: string) => calls.push({ name: 'navigate', args: [href] })]]),
    'pane',
  )
  const { queryClient } = await import('../../lib/query/client')

  latest = shown
  queryClient.clear()
  calls.length = 0
  destination = conversation('b1')
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(TodoistPage, { teamId: 'team', state: shown })))
  await act(wait)
  const button = (label: string) =>
    [...dom.document.querySelectorAll('button')]
      .filter((each) => each.textContent?.trim() === label)
      .at(-1)
  const click = async (target: unknown) => {
    const element = typeof target === 'string' ? button(target) : target

    assert.ok(element, String(target))
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }

  return {
    text: () => dom.document.body.textContent ?? '',
    find: (selector: string) => dom.document.querySelector(selector),
    button,
    choice: (label: string) =>
      [...dom.document.querySelectorAll('[role="radio"]')].find(
        (each) => each.textContent?.trim() === label,
      ),
    click,
    show: (next: TodoistState, teamId = 'team') =>
      act(() => root.render(createElement(TodoistPage, { teamId, state: next }))),
    focused: () => dom.document.activeElement,
    unmount: () =>
      act(() => {
        stop()
        root.unmount()
      }),
  }
}
const called = (name: string) => calls.filter((call) => call.name === name).map(({ args }) => args)

test('the Bots and the sync are two sign-ins, each started on its own', async () => {
  const view = await render(state())

  assert.ok(view.text().includes('It uses a separate sign-in and gives your Agents no access.'))
  await view.click('Connect for sync')
  assert.deepEqual(called('start'), [['team', 'sync']])
  await view.unmount()
})

test('a Bot account starts with no Bot and no project; each choice is saved alone', async () => {
  const view = await render(state({ bots: account() }))

  assert.ok(view.text().includes('Choose at least one project, or your Agents will see no tasks.'))
  const bot = view.find('[aria-label="Allow Agenda to use Todoist"]')

  assert.equal(bot?.getAttribute('aria-checked'), 'false')
  await view.click(bot)
  assert.deepEqual(called('setBot'), [['team', 'b1', ['read']]])
  assert.ok(view.text().includes('Todoist inbox'))
  await view.click(view.find('[role="checkbox"]'))
  assert.deepEqual(called('setProjects').at(-1), [
    'team',
    { allProjects: false, projectIds: ['p0'] },
  ])
  assert.equal(called('startSync').length, 0)
  await view.unmount()
})

test('every action asks first and says that deleting asks again in the conversation', async () => {
  const view = await render(
    state({ bots: account({ bots: [{ botId: 'b1', effects: ['read'] }] }) }),
  )

  await view.click(view.choice('Everything'))
  assert.equal(called('setBot').length, 0)
  assert.match(view.text(), /always asks you in the conversation first/iu)
  await view.click('Allow all actions')
  assert.deepEqual(called('setBot'), [['team', 'b1', ['read', 'create', 'edit', 'delete']]])
  await view.unmount()
})

test('read-only access chosen in Todoist is said, with the way to change it', async () => {
  const view = await render(state({ bots: account({ readOnly: true }) }))

  assert.ok(view.text().includes('You chose read-only access in Todoist'))
  await view.click('Sign in again')
  assert.deepEqual(called('start'), [['team', 'bots']])
  await view.unmount()
})

test('the sync turns on only after the person saw what would be copied', async () => {
  const view = await render(syncing({}))

  assert.equal(view.button('Turn on sync'), undefined)
  assert.ok(view.button('See what changes')?.hasAttribute('disabled'))
  await view.click('Casa')
  await view.click('See what changes')
  assert.deepEqual(called('preview'), [['team', { projectId: 'p1', listId: 'inbox' }]])
  assert.equal(called('startSync').length, 0)
  for (const shown of [
    'Copied to My tasks: 2',
    'Regar plantas',
    'and 1 more',
    'Copied to Todoist: 1',
    'Same title on both sides, kept as one: 1',
    'Treinar · Repeating task',
    'also completes its subtasks in Todoist',
  ])
    assert.ok(view.text().includes(shown), shown)
  await view.click('Turn on sync')
  assert.deepEqual(called('startSync'), [
    ['team', { projectId: 'p1', listId: 'inbox', token: 'seen' }],
  ])
  await view.unmount()
})

test('choosing another project after the preview asks to look again', async () => {
  const view = await render(syncing({}))

  await view.click('Casa')
  await view.click('See what changes')
  assert.ok(view.button('Turn on sync'))
  await view.click('Todoist inbox')
  assert.equal(view.button('Turn on sync'), undefined)
  await view.unmount()
})

test('a conflict shows both versions and keeps the one the person picks', async () => {
  const conflict = {
    pairId: 'pair',
    title: 'Pagar',
    field: 'priority' as const,
    mexerica: 'high',
    todoist: 'low',
    token: 'k',
  }
  const view = await render(syncing({ link: link({ conflicts: [conflict] }) }))

  assert.ok(view.text().includes('High'))
  assert.ok(view.text().includes('Low'))
  await view.click(view.find('[aria-label="Keep the version from Todoist"]'))
  assert.deepEqual(called('resolve'), [
    ['team', { pairId: 'pair', field: 'priority', token: 'k', keep: 'todoist' }],
  ])
  await view.unmount()
})

test('after an answer, the keyboard goes on to the conflicts that are left', async () => {
  const conflict = (pairId: string) => ({
    pairId,
    title: pairId,
    field: 'title' as const,
    mexerica: 'a',
    todoist: 'b',
    token: pairId,
  })
  const both = [conflict('um'), conflict('dois')]
  const view = await render(syncing({ link: link({ conflicts: both }) }))

  await view.click(view.find('[aria-label="Keep the version from Todoist"]'))
  await view.show(syncing({ link: link({ conflicts: both.slice(1) }) }))
  assert.match(view.focused()?.textContent ?? '', /both sides/iu)
  await view.unmount()
})

test('a project shared later stops the sync and says My tasks kept everything', async () => {
  const view = await render(syncing({ link: link({ state: 'paused', problem: 'project_shared' }) }))

  assert.ok(view.text().includes('is now shared with other people, so the sync stopped'))
  assert.ok(view.text().includes('You see what would be copied first.'))
  assert.equal(view.button('Resume'), undefined)
  assert.equal(view.button('Sync now'), undefined)
  assert.ok(view.button('Turn off sync'))
  await view.unmount()
})

test('pausing is one click; turning off asks first and promises no task is deleted', async () => {
  const view = await render(syncing({ link: link({ ended: 1 }) }))

  assert.ok(view.text().includes('Deleted or moved on one side: 1. The other side was kept.'))
  await view.click('Pause')
  assert.deepEqual(called('pause'), [['team', true]])
  await view.click('Turn off sync')
  assert.equal(called('stopSync').length, 0)
  assert.ok(view.text().includes('No task is deleted.'))
  await view.click('Turn off sync')
  assert.deepEqual(called('stopSync'), [['team']])
  await view.unmount()
})

test('a revoked sync says so and offers the sign-in without losing the sync', async () => {
  const view = await render(
    syncing({
      account: account({ status: 'reconnect' }),
      link: link({ problem: 'reconnect' }),
    }),
  )

  assert.ok(view.text().includes('Todoist ended the access. Sign in again to continue.'))
  await view.click('Sign in again')
  assert.deepEqual(called('start'), [['team', 'sync']])
  await view.unmount()
})

test('disconnecting the Bots asks first and leaves the sync alone', async () => {
  const view = await render(state({ bots: account() }))

  await view.click(view.find('[aria-label="Disconnect Todoist"]'))
  assert.ok(view.text().includes('the sync does not change'))
  assert.equal(called('disconnect').length, 0)
  await view.click('Disconnect')
  assert.deepEqual(called('disconnect'), [['team', 'bots']])
  await view.unmount()
})

test('a server with Todoist off says who turns it on', async () => {
  const view = await render(
    state({
      available: false,
      sync: { available: false, account: null, lists: [], link: null },
    }),
  )

  assert.ok(view.text().includes('An administrator needs to turn on Todoist on this server.'))
  assert.equal(view.button('Connect for sync'), undefined)
  await view.unmount()
})

const readAccount = account({
  readOnly: true,
  bots: [{ botId: 'b1', effects: ['read'] }],
  projectIds: ['p1'],
})
const action = 'View open tasks'

test('requires a capable server, an active account, my own non-leader Bot and project read access', async () => {
  const view = await render(state({ bots: readAccount }))

  assert.equal(view.button(action), undefined)
  for (const extra of [
    { status: 'reconnect' as const },
    { bots: [{ botId: 'b1', effects: ['edit' as const] }] },
    { bots: ['other', 'leader'].map((botId) => ({ botId, effects: ['read' as const] })) },
    { projectIds: [] },
    { projectIds: ['gone'] },
  ]) {
    await view.show(state({ openTasks: true, bots: { ...readAccount, ...extra } }))
    assert.equal(view.button(action), undefined)
  }
  assert.match(view.text(), /no longer available/)
  await view.unmount()
})

test('explicit Bot and homonymous subproject, appending without sending or syncing', async () => {
  const { channelSeed, consumeChannelSeed, seedChannelComposer } =
    await import('../../components/channels/channelSeed')
  const original = windowApi.mexericaTodoistProjects

  windowApi.mexericaTodoistProjects = async () => [
    { id: 'p1', name: 'Casa', shared: false, inbox: false },
    { id: 'p2', name: 'Casa', parentId: 'p1', shared: false, inbox: false },
  ]
  const view = await render(
    state({
      openTasks: true,
      bots: account({
        allProjects: true,
        bots: ['b1', 'b2'].map((botId) => ({ botId, effects: ['read'] })),
      }),
    }),
  )

  try {
    seedChannelComposer('private', 'Draft')
    assert.ok(view.button(action)?.disabled)
    await view.click('Notes')
    assert.ok(view.button(action)?.disabled)
    await view.click('Casa / Casa · p2')
    assert.match(view.text(), /quota/)
    destination = conversation('b2')
    await act(async () => {
      view.button(action)?.click()
      view.button(action)?.click()
      await wait()
    })
    assert.deepEqual(called('list'), [
      ['team', undefined],
      ['team', 'next'],
    ])
    assert.deepEqual(called('chat'), [
      ['private', 'team', { tail: 1, messages: 'omit', runtimeState: 'omit' }],
    ])
    assert.deepEqual(called('archive'), [])
    assert.equal(called('navigate').length, 1)
    assert.equal(channelSeed('private')?.text, 'Draft')
    consumeChannelSeed('private')
    const seed = channelSeed('private')

    assert.equal(seed?.replace, false)
    assert.equal(seed?.autoSend, undefined)
    assert.match(seed?.text ?? '', /Todoist project p2/)
    assert.deepEqual(called('startSync'), [])
    assert.deepEqual(called('setProjects'), [])
  } finally {
    consumeChannelSeed('private')
    windowApi.mexericaTodoistProjects = original
    await view.unmount()
  }
})

test('a revoked grant or changed private destination never receives a draft', async () => {
  const { channelSeed } = await import('../../components/channels/channelSeed')
  const view = await render(state({ openTasks: true, bots: readAccount }))

  destination.participantIds.push('other')
  await view.click(action)
  assert.equal(called('chat').length, 1)
  destination = conversation('b1')
  latest = state({ openTasks: true, bots: { ...readAccount, bots: [] } })
  await view.click(action)
  assert.equal(called('chat').length, 1)
  assert.equal(called('navigate').length, 0)
  assert.equal(channelSeed('private'), null)
  await view.unmount()
})

for (const change of ['team', 'archive', 'grant', 'project', 'bot']) {
  test(`a change of ${change} during opening cancels the draft`, async () => {
    const { channelSeed, consumeChannelSeed } =
      await import('../../components/channels/channelSeed')
    const shown = state({ openTasks: true, bots: readAccount })
    const view = await render(shown)
    const pending = Promise.withResolvers<void>()

    opening = pending.promise
    try {
      await view.click(action)
      assert.equal(called('chat').length, 1)
      if (change === 'team') await view.show(shown, 'another-team')
      if (change === 'archive') destination.archivedAt = '2026-01-01'
      if (change === 'bot') destination = conversation('b2')
      if (change === 'project')
        latest = state({ openTasks: true, bots: { ...readAccount, projectIds: [] } })
      if (change === 'grant')
        latest = state({ openTasks: true, bots: { ...readAccount, bots: [] } })
      await act(async () => {
        pending.resolve()
        await wait()
      })
      assert.equal(channelSeed('private'), null)
      assert.deepEqual(called('navigate'), [])
    } finally {
      pending.resolve()
      opening = undefined
      consumeChannelSeed('private')
      await view.unmount()
    }
  })
}

test('the draft offer separates connection, configuration, and already sufficient access', async () => {
  const { todoistDraftAction, canReadProject } = await import('./access')
  const capable = { openTasks: true, draftAccess: true } as const
  const linked = account({ accountKey: 'one', accessRevision: 'rev', projectIds: ['p1'] })
  const readable = account({ ...linked, bots: [{ botId: 'b1', effects: ['read'] }] })
  const active = state({ ...capable, bots: readable })

  assert.equal(todoistDraftAction(state(), 'b1'), null)
  assert.equal(todoistDraftAction(state(capable), 'b1'), 'connect')
  assert.equal(todoistDraftAction(state({ ...capable, bots: linked }), 'b1'), 'configure')
  assert.equal(todoistDraftAction(active, 'b1'), null)
  assert.equal(todoistDraftAction(active, 'b2'), 'configure')
  assert.equal(canReadProject(readable, 'b1', 'p1'), true)
  assert.equal(canReadProject(readable, 'b1', 'another-project-with-the-same-name'), false)
  assert.equal(canReadProject({ ...readable, bots: [] }, 'b1', 'p1'), false)
})

test('the draft panel hears refusals of its own account sign-in', async () => {
  const { useTodoistReturn } = await import('./use-todoist')
  const { createRoot } = await import('react-dom/client')
  const dom = setUpDom()
  const root = createRoot(dom.document.body as unknown as HTMLElement)
  const refused: unknown[] = []
  const { window } = globalThis

  type Return = import('../../../shared/mexerica/todoist').TodoistReturn
  let deliver: ((result: Return) => void) | undefined
  const api = Object.assign(window.api, {
    onTodoistDeepLink: (listen: typeof deliver) => {
      deliver = listen

      return () => {
        deliver = undefined
      }
    },
  })
  const Probe = () => {
    useTodoistReturn('team', false, (error) => refused.push(error))

    return null
  }

  try {
    await act(() => root.render(createElement(Probe)))
    assert.ok(deliver)
    deliver({ teamId: 'elsewhere', error: 'access_denied', sourcePurpose: 'bots' })
    deliver({ teamId: 'team', error: 'access_denied', sourcePurpose: 'sync' })
    assert.deepEqual(refused, [])
    deliver({ teamId: 'team', error: 'access_denied', sourcePurpose: 'bots' })
    assert.deepEqual(refused, ['canceled'])
  } finally {
    await act(() => root.unmount())
    Reflect.deleteProperty(api, 'onTodoistDeepLink')
  }
})
