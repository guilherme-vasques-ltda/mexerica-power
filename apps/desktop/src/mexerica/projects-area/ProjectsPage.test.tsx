// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AreaTask } from './model'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

const P = '11111111-1111-1111-1111-111111111111'
const ISSUE = '44444444-4444-4444-8444-444444444444'
const G = '22222222-2222-2222-2222-222222222222'
const task = (ref: string, state: AreaTask['state'], extra: Partial<AreaTask> = {}): AreaTask => ({
  ref,
  title: `Task ${ref}`,
  state,
  who: 'Codex',
  lastActivityAt: null,
  source: 'native',
  sessionId: ref.slice(5),
  ...extra,
})
let enabled = true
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
let manageOn = false
let wikiFeatures: string[] = []

let listRead = true
let retries = 0
const projectQueries = { ...(await import('../projects/queries')) }

mock.module('../projects/queries', () => ({
  ...projectQueries,
  useCapability: (_team: string, key: string) => wikiFeatures.includes(key),
  useProjectsAreaEnabled: () => enabled,
  useProjectManagementEnabled: () => manageOn,
  useProjectBotEnabled: () => false,
  useProjectCatalog: () => ({
    projects: listRead ? [{ id: P, name: 'Mexerica', folder: 'Mexerica/mexerica' }] : [],
    complete: listRead,
    loading: false,
    failed: !listRead,
    retry: () => retries++,
  }),
  useServerProjects: () => [{ id: P, name: 'Mexerica', folder: 'Mexerica/mexerica' }],
}))
let chatOffered = true
let behindSince: string | null | undefined

mock.module('../plugins/queries', () => ({
  usePlugins: () => ({
    data: {
      destinations: [{ id: 'conn', target: { provider: 'capy' }, mexericaProjectId: P }],
      features: chatOffered ? ['overview', 'projectLink', 'captainChat'] : ['overview'],
    },
  }),
}))
mock.module('../projects/DecisionExplorer', () => ({
  DecisionExplorer: (props: { initialProject: string; initialDecision: string }) =>
    createElement('div', {
      'data-project': props.initialProject,
      'data-decision': props.initialDecision,
    }),
}))
mock.module('../projects/ProjectNotes', () => ({
  ProjectNotes: () => <div data-wiki-notes="" />,
}))
mock.module('./home/ProjectHome', () => ({ ProjectHome: () => null }))
mock.module('../project-issues/ProjectIssuesArea', () => ({
  ProjectIssuesArea: (props: {
    issueId: string | null
    onIssueChange: (id: string | null) => void
    onOpenTask: (sessionId: string) => void
  }) =>
    createElement(
      'div',
      { 'data-issues-of': props.issueId ?? 'list' },
      createElement('button', { onClick: () => props.onIssueChange(ISSUE) }, 'Open an issue'),
      createElement('button', { onClick: () => props.onOpenTask('started') }, 'Open its Task'),
    ),
}))
mock.module('./CaptainChat', () => ({
  CaptainChat: (props: { connectionId: string; draft: string }) =>
    createElement('aside', { 'data-chat': props.connectionId }, `chat:${props.draft}`),
}))
mock.module('./useAreaData', () => ({
  linkedConnections: (list: { mexericaProjectId?: string }[], id?: string) =>
    list.filter((d) => d.mexericaProjectId === id),
  areaKeys: { area: () => ['area'], external: () => ['external'] },
  useNativeTasks: () => ({
    byProject: new Map([
      [P, [task('task:a', 'done'), task('task:b', 'waiting'), task('task:c', 'working')]],
    ]),
    settled: true,
  }),
  useExternalTasks: () => ({
    settled: true,
    byProject: new Map([
      [
        P,
        [
          task('capy:33333333-3333-3333-3333-333333333333:thread_1', 'stopped', {
            source: 'capy',
            who: 'Capy',
            sessionId: undefined,
          }),
        ],
      ],
    ]),
    failed: false,
    behindSince,
  }),
  useProjectArea: () => ({
    area: {
      groups: [{ id: G, name: 'Front end', order: 1 }],
      placements: [
        { ref: 'task:a', groupId: G },
        { ref: 'task:b', groupId: G },
      ],
    },
    ready: true,
    error: false,
    refetch: () => Promise.resolve(),
  }),
}))
const projectClient = { ...(await import('../projects/client')) }

mock.module('../projects/client', () => ({
  ...projectClient,
  loadArea: async () => ({ groups: [{ id: G, name: 'Front end', order: 1 }], placements: [] }),
  createGroup: async (...args: unknown[]) => calls.push(['createGroup', ...args]),
  renameGroup: async (...args: unknown[]) => calls.push(['renameGroup', ...args]),
  deleteGroup: async (...args: unknown[]) => calls.push(['deleteGroup', ...args]),
  placeTask: async (...args: unknown[]) => calls.push(['placeTask', ...args]),
  localProjectFolder: async () => '/home/me/Mexerica/mexerica',
}))
mock.module('../../lib/taskProjects', () => ({
  startNextTaskIn: (...args: unknown[]) => calls.push(['startNextTaskIn', ...args]),
}))
mock.module('./wiki', () => ({
  ProjectWikiScreen: (props: {
    place: { view: string }
    project: { name: string }
    onAsk?: (prefix: string) => void
  }) =>
    createElement(
      'div',
      { 'data-wiki-book': props.place.view },
      props.project.name,
      createElement('button', { onClick: () => props.onAsk?.('About “Home”: ') }, 'Ask the Wiki'),
    ),
  useProjectWikiPagesEnabled: () => wikiFeatures.includes('projectWikiPages'),
  openProjectWiki: () => {},
  WikiSettings: () => null,
}))
mock.module('../project-talk/ProjectTalk', () => ({
  ProjectTalk: (props: { onTasks: () => void }) =>
    createElement('button', { 'data-talk': '', onClick: props.onTasks }, 'Tasks'),
}))
const { ProjectsPage } = await import('./ProjectsPage')

const { CurrentUserContext } = await import('../../hooks/useCurrentUser')

async function render(filter: string, userId?: string) {
  const container = dom.document.createElement('div')
  const opened: unknown[][] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        CurrentUserContext.Provider,
        { value: userId ? ({ id: userId } as never) : null },
        createElement(ProjectsPage, {
          teamId: 'team',
          filter,
          onFilterChange: (next: string) => opened.push(['filter', next]),
          onOpenConversation: (id: string) => opened.push(['open', id]),
          onOpenAgentChat: (prompt: string, options?: { send?: boolean }) =>
            opened.push(['ask', prompt, options]),
        }),
      ),
    ),
  )

  return {
    container,
    opened,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}
const button = (container: ReturnType<typeof dom.document.createElement>, label: string) =>
  [...container.querySelectorAll('button')].find((item) => item.textContent?.includes(label))!

test('an older server keeps the page closed', async () => {
  enabled = false
  const view = await render('')

  try {
    assert.match(view.container.textContent ?? '', /not available on this server/)
  } finally {
    await view.close()
    enabled = true
  }
})

test('shared projects offer a single Wiki entry for decisions and notes', async () => {
  wikiFeatures = ['decisions', 'projectWiki']
  const view = await render(P, 'ana')

  try {
    assert.equal(
      [...view.container.querySelectorAll('button')].filter((item) => item.textContent === 'Wiki')
        .length,
      1,
    )
    await act(() => button(view.container, 'Wiki').click())
    assert.deepEqual(view.opened, [['filter', `${P}/wiki`]])
    const wiki = await render(`${P}/wiki`, 'ana')

    try {
      assert.ok(wiki.container.querySelector('[data-wiki-notes]'))
      assert.ok(wiki.container.querySelector('[data-decision]'))
      await act(() => button(wiki.container, 'Mexerica').click())
      assert.deepEqual(wiki.opened, [['filter', P]])
    } finally {
      await wiki.close()
    }
  } finally {
    await view.close()
    wikiFeatures = []
  }
})

test('a team project has its Tasks and its issues as two tabs, each with an address', async () => {
  wikiFeatures = ['issues']
  const tab = (view: Awaited<ReturnType<typeof render>>, name: string) =>
    [...view.container.querySelectorAll('[role="tab"]')].find((each) => each.textContent === name)!
  const work = await render(P, 'ana')
  const issues = await render(`${P}/issues`, 'ana')
  const one = await render(`${P}/issues/${ISSUE}`, 'ana')

  try {
    assert.equal(tab(work, 'Jobs').getAttribute('aria-selected'), 'true')
    assert.ok(button(work.container, 'Cards'))
    assert.equal(work.container.querySelector('[data-issues-of]'), null)
    await act(() => (tab(work, 'Issues') as unknown as HTMLElement).click())
    assert.deepEqual(work.opened, [['filter', `${P}/issues`]])

    assert.ok(issues.container.querySelector('[data-issues-of="list"]'))
    assert.equal(button(issues.container, 'Cards'), undefined)
    assert.ok(button(issues.container, 'New group'))
    await act(() => button(issues.container, 'Open an issue').click())
    await act(() => button(issues.container, 'Open its Task').click())
    await act(() => (tab(issues, 'Jobs') as unknown as HTMLElement).click())
    assert.deepEqual(issues.opened, [
      ['filter', `${P}/issues/${ISSUE}`],
      ['open', 'started'],
      ['filter', P],
    ])
    assert.ok(one.container.querySelector(`[data-issues-of="${ISSUE}"]`))
  } finally {
    for (const view of [work, issues, one]) await view.close()
    wikiFeatures = []
  }
})

test('a server without the issues keeps the groups page as it was', async () => {
  const view = await render(`${P}/issues`, 'ana')

  try {
    assert.equal(view.container.querySelector('[role="tab"]'), null)
    assert.equal(view.container.querySelector('[data-issues-of]'), null)
    assert.ok(button(view.container, 'Cards'))
  } finally {
    await view.close()
  }
})

test('a book address opens the Wiki screen only where the server offers it', async () => {
  wikiFeatures = ['projectWikiPages']
  const book = await render(`${P}/book`, 'ana')

  try {
    assert.equal(
      book.container.querySelector('[data-wiki-book]')?.getAttribute('data-wiki-book'),
      'home',
    )
  } finally {
    await book.close()
    wikiFeatures = []
  }
  const old = await render(`${P}/book`, 'ana')

  try {
    assert.equal(old.container.querySelector('[data-wiki-book]'), null)
    assert.match(old.container.textContent ?? '', /Mexerica/)
  } finally {
    await old.close()
  }
})

test('a Wiki address opens its exact decision even without the Projects area', async () => {
  enabled = false
  const view = await render(`${P}/wiki/${G}`, 'ana')

  try {
    const decision = view.container.querySelector('[data-decision]')

    assert.equal(decision?.getAttribute('data-project'), P)
    assert.equal(decision?.getAttribute('data-decision'), G)
  } finally {
    await view.close()
    enabled = true
  }
})

test('projects show groups, work going on and what waits for the person', async () => {
  const view = await render('')

  try {
    const row = button(view.container, 'Mexerica')

    assert.match(row.textContent ?? '', /1 doing/)
    assert.match(row.textContent ?? '', /1 waiting for you/)
    await act(() => row.click())
    assert.deepEqual(view.opened, [['filter', P]])
  } finally {
    await view.close()
  }
})

test('a list that could not be read says so and tries again, never that there are no projects', async () => {
  listRead = false
  const view = await render('')

  try {
    assert.match(view.container.textContent ?? '', /Could not load the projects/)
    assert.doesNotMatch(view.container.textContent ?? '', /0 projects|No projects yet/)
    await act(() => button(view.container, 'Retry').click())
    assert.equal(retries, 1)
    enabled = false
    const offline = await render('')

    try {
      assert.match(offline.container.textContent ?? '', /Could not load the projects/)
      assert.doesNotMatch(offline.container.textContent ?? '', /not available on this server/)
    } finally {
      await offline.close()
    }
  } finally {
    await view.close()
    listRead = true
    enabled = true
  }
})

test('Manage shows on the list of projects only where the server has the management page', async () => {
  const before = await render('')

  try {
    assert.equal(button(before.container, 'Manage'), undefined)
  } finally {
    await before.close()
  }
  manageOn = true
  const view = await render('')

  try {
    assert.ok(button(view.container, 'Manage'))
  } finally {
    await view.close()
    manageOn = false
  }
})

test('a project lists its groups and Loose, each with counts', async () => {
  const view = await render(P)

  try {
    const text = view.container.textContent ?? ''

    assert.match(text, /Front end2 jobs/)
    assert.match(text, /Loose2 jobs/)
    assert.match(text, /1 done/)
    await act(() => button(view.container, 'Loose').click())
    assert.deepEqual(view.opened, [['filter', `${P}/loose`]])
  } finally {
    await view.close()
  }
})

test('a group: the question first with Reply, one action per task, move and ask', async () => {
  calls.length = 0
  const view = await render(`${P}/${G}`)

  try {
    const rows = [...view.container.querySelectorAll('li')]

    assert.deepEqual(
      rows.map((row) => row.getAttribute('data-state')),
      ['waiting', 'done'],
    )
    assert.match(rows[0]?.textContent ?? '', /Waiting for you.*Reply/)
    assert.match(rows[1]?.textContent ?? '', /View result/)
    // The first click only opens the task; its one action is there.
    await act(() => button(view.container, 'Reply').click())
    assert.deepEqual(view.opened, [])
    const dialog = dom.document.querySelector('[role="dialog"]')!

    assert.match(dialog.textContent ?? '', /Task task:b.*Waiting for you/)
    await act(() => button(dialog as never, 'Reply').click())
    assert.deepEqual(view.opened, [['open', 'b']])
    assert.equal(dom.document.querySelector('[role="dialog"]'), null)
    const move = rows[1]!.querySelector('select')!

    move.value = 'loose'
    await act(() => move.dispatchEvent(new dom.Event('change', { bubbles: true }) as never))
    assert.deepEqual(calls.at(-1), ['placeTask', 'team', P, 'task:a', null])
    const input = view.container.querySelector<HTMLInputElement>(
      'input[aria-label="What do you want to do?"]',
    )!

    await act(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

      setter.call(input, 'Fix the menu')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
    })
    await act(() => button(view.container, 'Ask').click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), [
      'startNextTaskIn',
      'team',
      '/home/me/Mexerica/mexerica',
      'Mexerica',
      P,
      G,
    ])
    assert.deepEqual(view.opened.at(-1), ['ask', 'Fix the menu', { send: true }])
  } finally {
    await view.close()
  }
})

test('a project without a conversation of its own asks about its Wiki in a new job there', async () => {
  calls.length = 0
  wikiFeatures = ['projectWikiPages']
  const view = await render(`${P}/book`, 'someone')

  try {
    await act(() => button(view.container, 'Ask the Wiki').click())
    await act(() => Promise.resolve())
    assert.deepEqual(calls.at(-1), [
      'startNextTaskIn',
      'team',
      '/home/me/Mexerica/mexerica',
      'Mexerica',
      P,
    ])
    assert.deepEqual(view.opened, [['ask', 'About “Home”: ', { send: false, replace: false }]])
  } finally {
    await view.close()
    wikiFeatures = []
  }
})

test('deleting a group says the tasks stay', async () => {
  calls.length = 0
  const view = await render(`${P}/${G}`)

  try {
    await act(() =>
      view.container.querySelector<HTMLButtonElement>('button[aria-label="Delete group"]')!.click(),
    )
    assert.match(dom.document.body.textContent ?? '', /The jobs stay; they go back to Loose/)
  } finally {
    await view.close()
  }
})

test('a project offers its captain’s side chat only when the server has it', async () => {
  const view = await render(P)

  try {
    await act(() => button(view.container, 'Talk to the captain').click())
    assert.equal(view.container.querySelector('[data-chat]')?.getAttribute('data-chat'), 'conn')
  } finally {
    await view.close()
  }
  chatOffered = false
  const older = await render(P)

  try {
    assert.doesNotMatch(older.container.textContent ?? '', /Talk to the captain/)
  } finally {
    chatOffered = true
    await older.close()
  }
})

test('work from Capy read a while ago stays, with a discreet note of when', async () => {
  behindSince = new Date(Date.now() - 3 * 60_000).toISOString()
  const view = await render(`${P}/loose`)

  try {
    assert.match(view.container.textContent ?? '', /Task capy:/)
    assert.match(
      view.container.textContent ?? '',
      /Capy: last read 3 min ago\. Trying again soon\./,
    )
  } finally {
    behindSince = undefined
    await view.close()
  }
})

test('a shared project opens on its conversation, with its groups one step further', async () => {
  wikiFeatures = ['talk']
  const talk = await render(P, 'ana')
  const groups = await render(`${P}/groups`, 'ana')

  try {
    assert.ok(talk.container.querySelector('[data-talk]'))
    await act(() => button(talk.container, 'Tasks').click())
    assert.deepEqual(talk.opened, [['filter', `${P}/groups`]])
    assert.equal(groups.container.querySelector('[data-talk]'), null)
    await act(() => button(groups.container, 'Back to the conversation').click())
    assert.deepEqual(groups.opened, [['filter', P]])
  } finally {
    await talk.close()
    await groups.close()
    wikiFeatures = []
  }
})
