import assert from 'node:assert/strict'

import { beforeEach, mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AreaGroupView, AreaTask } from './model'
import type { ConversationLifecycle } from '../conversation-lifecycle/contract'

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

const P = '11111111-1111-1111-1111-111111111111'
const G = '22222222-2222-2222-2222-222222222222'
const EMPTY: ConversationLifecycle = { settledAt: null, snoozedUntil: null, wokeReason: null }
const calls: unknown[][] = []

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: {
    ariaLabel: string
    value: string
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map((o) => createElement('option', { key: o.value, value: o.value }, o.label)),
    ),
}))
mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))
mock.module('./deliverables/DeliverablesEntry', () => ({ DeliverablesEntry: () => null }))
mock.module('./deliverables/DeliverySummary', () => ({ TaskDeliverySummary: () => null }))
mock.module('./dialogs', () => ({
  Crumbs: () => null,
  DeleteGroupDialog: () => null,
  NameDialog: () => null,
}))
mock.module('./BergaSuggestion', () => ({ BergaSuggestion: () => null }))
mock.module('../berga/Welcome', () => ({ BergaFace: () => null }))
mock.module('../projects/client', () => ({
  renameGroup: async (...args: unknown[]) => calls.push(['renameGroup', ...args]),
  createGroup: async (...args: unknown[]) => calls.push(['createGroup', ...args]),
}))
mock.module('../projects/task-folder', () => ({
  projectFolderForTask: async () => '/home/me/Mexerica/mexerica',
}))
mock.module('../../lib/taskProjects', () => ({
  startNextTaskIn: (...args: unknown[]) => calls.push(['startNextTaskIn', ...args]),
}))
mock.module('../../api', () => ({
  api: {
    agentSetConversationLifecycle: async (
      sessionId: string,
      change: Record<string, unknown>,
      teamId?: string,
    ) => {
      calls.push(['lifecycle', sessionId, change, teamId])
      const lifecycle =
        change.state === 'settled'
          ? { ...EMPTY, settledAt: '2026-12-20T12:00:00.000Z' }
          : change.state === 'snoozed'
            ? { ...EMPTY, snoozedUntil: change.until }
            : EMPTY

      return { lifecycle }
    },
    agentGetConversationLifecycle: async () => ({
      lifecycle: EMPTY,
      activeAutomations: { loops: 0, triggers: 0 },
    }),
    agentSetConversationArchived: async (sessionId: string, archived: boolean, teamId?: string) => {
      calls.push(['archive', sessionId, archived, teamId])

      return { ok: true, archived }
    },
    agentListConversations: async () => ({ conversations: [], nextCursor: null, hasMore: false }),
  },
  parseAtlasError: (error: unknown) => ({ code: undefined, message: String(error) }),
  decideErrorToast: () => ({ action: 'hide' }),
}))

const { setConversationLifecycleEnabled } = await import('../conversation-lifecycle/preference')
const { queryClient } = await import('../../lib/query/client')
const { GroupView } = await import('./GroupView')
const { createRoot } = await import('react-dom/client')

const task = (ref: string, lifecycle?: ConversationLifecycle): AreaTask => ({
  ref,
  title: `Task ${ref}`,
  state: 'done',
  who: 'Codex',
  lastActivityAt: null,
  source: 'native',
  sessionId: ref,
  ...(lifecycle ? { lifecycle } : {}),
  canArchive: true,
})

const group: AreaGroupView = {
  id: G,
  name: 'Front end',
  tasks: [
    task('active', { ...EMPTY }),
    task('awake', { ...EMPTY, wokeReason: 'approval' }),
    task('snoozed', { ...EMPTY, snoozedUntil: new Date(Date.now() + 3_600_000).toISOString() }),
    task('settled', { ...EMPTY, settledAt: '2026-12-19T12:00:00.000Z' }),
  ],
}

async function render(tasks: AreaTask[] = group.tasks) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const current = { ...group, tasks }

  await act(() =>
    root.render(
      createElement(GroupView, {
        teamId: 'team',
        project: { id: P, name: 'Mexerica', folder: 'Mexerica/mexerica' } as never,
        group: current,
        views: [current],
        view: 'list',
        onView: () => {},
        now: Date.now(),
        onAct: () => {},
        onChanged: async () => {},
        onNavigate: () => {},
        onMove: () => {},
        onOpenAgentChat: () => {},
      }),
    ),
  )

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
      dom.document.body.innerHTML = ''
    },
  }
}

const button = (root: ParentNode, label: string) =>
  [...root.querySelectorAll('button')].find((item) => item.textContent?.trim() === label)

beforeEach(() => {
  calls.length = 0
  dom.localStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'en')
  queryClient.clear()
  setConversationLifecycleEnabled(true)
})

test('the group filters tasks by Active, Snoozed and Done, and marks a wake reason', async () => {
  const view = await render()

  try {
    const titles = () =>
      [...view.container.querySelectorAll('li .projects-task-title')].map(
        (node) => node.textContent,
      )

    assert.deepEqual(titles(), ['Task active', 'Task awake'])
    assert.equal(button(view.container, 'Active')?.getAttribute('aria-pressed'), 'true')
    assert.ok(view.container.querySelector('[aria-label="Needs approval"]'))
    await act(() => button(view.container, 'Snoozed')!.click())
    assert.deepEqual(titles(), ['Task snoozed'])
    await act(() => button(view.container, 'Done')!.click())
    assert.deepEqual(titles(), ['Task settled'])
    await act(() => button(view.container, 'Active')!.click())
    assert.deepEqual(titles(), ['Task active', 'Task awake'])
    const menus = view.container.querySelectorAll<HTMLButtonElement>(
      'button[aria-label="More actions"]',
    )

    assert.equal(menus.length, 2)
    await act(() => menus[0]!.click())
    await act(() => Promise.resolve())
    const doneForNow = [...dom.document.querySelectorAll('[role="menuitem"]')].find(
      (item) => item.textContent?.trim() === 'Done for now',
    ) as HTMLElement

    assert.ok(doneForNow)
    await act(() => doneForNow.click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), ['lifecycle', 'active', { state: 'settled' }, 'team'])
  } finally {
    await view.close()
  }
})

test('the local switch off hides the filters and actions, keeping every task', async () => {
  setConversationLifecycleEnabled(false)
  const view = await render()

  try {
    assert.equal(button(view.container, 'Snoozed'), undefined)
    assert.equal(button(view.container, 'Done'), undefined)
    assert.equal(view.container.querySelectorAll('button[aria-label="More actions"]').length, 0)
    assert.equal(view.container.querySelectorAll('li').length, 4)
  } finally {
    await view.close()
  }
})

test('an older server without lifecycle keeps the group as it was', async () => {
  const old = [task('one'), task('two')]
  const view = await render(old)

  try {
    assert.equal(button(view.container, 'Snoozed'), undefined)
    assert.equal(view.container.querySelectorAll('button[aria-label="More actions"]').length, 0)
    assert.equal(view.container.querySelectorAll('li').length, 2)
  } finally {
    await view.close()
  }
})
