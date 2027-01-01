import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useEffect, useState } from 'react'

import type { AreaTask } from '../model'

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

const P = '11111111-1111-1111-1111-111111111111'
const Q = '33333333-3333-3333-3333-333333333333'
const RULE = '22222222-2222-2222-2222-222222222222'
const DRAFT = '44444444-4444-4444-4444-444444444444'

type Op = {
  kind: string
  projectId?: string
  id?: string
  project?: { name: string; instructions: string }
  rules?: unknown[]
  expectedRevision?: number
}

const ops: Op[] = []
let botAnswer: ((op: Op) => unknown) | undefined
let botOffered = true
const project = (id: string, over: object = {}) => ({
  id,
  name: id === P ? 'Aurora' : 'Bosque',
  folder: 'Mexerica/x',
  repos: [{ fullName: 'acme/site', branch: 'main' }],
  instructions: '',
  rules: [
    { id: RULE, text: 'Run the tests first.', active: true },
    { id: DRAFT, text: 'Maybe write docs.', active: false },
  ],
  visibility: 'private',
  memberIds: [],
  createdBy: 'ana',
  canEdit: true,
  revision: 4,
  ...over,
})
let projects = [project(P), project(Q, { repos: [] })]

Object.assign(dom, {
  api: {
    mexericaProjects: (_team: string, op: Op) => {
      ops.push(op)
      if (op.kind === 'update')
        projects = projects.map((item) =>
          item.id === op.id ? { ...item, ...op.project, revision: item.revision + 1 } : item,
        )
      const value = {
        capabilities: {
          projects: 1,
          projectsArea: 1,
          ...(botOffered ? { projectBot: 1, projectRules: 1 } : {}),
        },
        list: { projects },
        area: { groups: [], placements: [] },
        saveRules: project(P, { rules: op.rules, revision: 5 }),
        update: projects.find((item) => item.id === op.id),
      }[op.kind]

      if (op.kind === 'openBot')
        return Promise.resolve(
          botAnswer?.(op) ?? {
            ok: true,
            value: { sessionId: `bot-of-${op.projectId}`, name: 'Tina', avatar: '05-rembrandt' },
          },
        )

      return Promise.resolve({ ok: true, value: value ?? null })
    },
  },
})

let mounts = 0

mock.module('../../../components/agent/AgentPanel', () => ({
  AgentPanel: ({
    sessionId,
    focusComposerOnOpen = true,
  }: {
    sessionId: string
    focusComposerOnOpen?: boolean
  }) => {
    const [mounted] = useState(() => ++mounts)

    useEffect(() => undefined, [])

    return createElement(
      'div',
      { 'data-chat': sessionId, 'data-mount': mounted, 'data-focus': focusComposerOnOpen },
      'chat',
    )
  },
}))
mock.module('../../../components/ui/select', () => ({ AppSelect: () => null }))
mock.module('../../plugins/queries', () => ({ usePlugins: () => ({ data: undefined }) }))
const tasks: AreaTask[] = [
  {
    ref: 'task:w1',
    title: 'Fix the menu',
    state: 'waiting',
    waitingFor: 'question',
    who: 'Codex',
    lastActivityAt: null,
    source: 'native',
    sessionId: 'w1',
  },
]

let nativeTasks = new Map([[P, tasks]])

mock.module('../useAreaData', () => ({
  linkedConnections: () => [],
  areaKeys: { area: () => ['area'], external: () => ['external'] },
  useNativeTasks: () => ({ byProject: nativeTasks, settled: true }),
  useExternalTasks: () => ({
    settled: true,
    byProject: new Map(),
    failed: false,
    behindSince: undefined,
  }),
  useProjectArea: () => ({
    area: { groups: [], placements: [] },
    refetch: () => Promise.resolve(),
  }),
}))

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../../lib/query/client')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { ProjectsPage } = await import('../ProjectsPage')
const { claimUnsavedText, keepUnsavedText, readUnsavedText } =
  await import('../../unsaved-text/kept')
const { projectPanel } = await import('./panel-preference')
const { QueryClientProvider } = await import('@tanstack/react-query')

async function open(filter: string, userId = 'ana') {
  queryClient.clear()
  ops.length = 0
  const container = dom.document.createElement('div')
  const settings: string[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  let at = filter
  const render = () =>
    root.render(
      createElement(
        QueryClientProvider,
        { client: queryClient },
        createElement(
          CurrentUserContext.Provider,
          { value: { id: userId, name: 'Ana' } as never },
          createElement(ProjectsPage, {
            teamId: 'team',
            filter: at,
            onFilterChange: (next: string) => {
              at = next
            },
            onOpenConversation: () => undefined,
            onOpenAgentChat: () => undefined,
            chatHost: { onOpenSettingsSection: (section: string) => settings.push(section) },
          }),
        ),
      ),
    )
  const settle = async () => {
    for (let i = 0; i < 6; i++)
      await act(async () => {
        render()
        await new Promise((resolve) => setTimeout(resolve, 5))
      })
  }

  await settle()

  return {
    container,
    settings,
    at: () => at,
    text: () => container.textContent ?? '',
    chats: () =>
      [...container.querySelectorAll('[data-chat]')].map((item) => item.getAttribute('data-chat')),
    click: async (label: string, within = '') => {
      const target = [...container.querySelectorAll(`${within} button`)].find(
        (item) => item.getAttribute('aria-label') === label || item.textContent?.includes(label),
      )

      assert.ok(target, `no button ${label}`)
      await act(() => target.click())
      await settle()
    },
    focused: () => dom.document.activeElement?.getAttribute('aria-label'),
    go: async (next: string) => {
      at = next
      await settle()
    },
    write: async (field: string, text: string) => {
      const target = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(field)

      assert.ok(target, `no field ${field}`)
      await act(() => {
        Object.getOwnPropertyDescriptor(Object.getPrototypeOf(target), 'value')?.set?.call(
          target,
          text,
        )
        target.dispatchEvent(new window.Event('input', { bubbles: true }))
      })
      await settle()
    },
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('a project opens on its own Bot’s chat, named with its project', async () => {
  const view = await open('')

  try {
    await view.click('Aurora')
    assert.equal(view.at(), P)
    assert.deepEqual(view.chats(), [`bot-of-${P}`])
    assert.match(view.text(), /Aurora.*Agent of the project · Only me/)
    await view.go('')
    await view.click('Bosque')
    assert.deepEqual(view.chats(), [`bot-of-${Q}`])
    assert.match(view.text(), /Bosque.*Agent of the project/)
    assert.doesNotMatch(view.text(), /repository|no code/i)
    // Coming back asks for nothing new: the same Bot is there.
    await view.go(P)
    assert.deepEqual(view.chats(), [`bot-of-${P}`])
    assert.equal(ops.filter((op) => op.kind === 'openBot' && op.projectId === P).length, 1)
  } finally {
    await view.close()
  }
})

test('a Trabalho opens its own chat, and Back returns to the list and the Bot as they were', async () => {
  const view = await open(P)

  try {
    const bot = view.container.querySelector('[data-chat]')?.getAttribute('data-mount')

    await view.click('Fix the menu')
    assert.equal(view.at(), `${P}/work/w1`)
    assert.deepEqual(view.chats(), [`bot-of-${P}`, 'w1'])
    assert.match(view.text(), /Aurora.*Fix the menu.*Waiting for you/)
    assert.equal(view.container.querySelector('.project-home')?.getAttribute('data-front'), 'chat')
    await view.click('Back')
    assert.equal(view.at(), `${P}/work`)
    assert.equal(view.container.querySelector('.project-home')?.getAttribute('data-front'), 'side')
    assert.equal(
      view.container.querySelector('[data-chat]')?.getAttribute('data-mount'),
      bot,
      'the Agent’s chat was never closed',
    )
    // Beside the Bot's chat the list is only its panel: the chat's Back leaves the project.
    await view.click('Back')
    assert.equal(view.at(), '')
  } finally {
    await view.close()
  }
})

test('Back always changes something, wherever the person is', async () => {
  const view = await open(P)

  try {
    // From the settings it leads to the chat they were opened over, whatever page they show.
    for (const under of [P, `${P}/work/w1`])
      for (const page of ['settings', 'context', `context/rules/${DRAFT}`, 'library', 'members']) {
        await view.go(under)
        await view.click('Project settings')
        assert.equal(view.at(), `${P}/settings`)
        await view.go(`${P}/${page}`)
        await view.click('Back to the conversation')
        assert.equal(view.at(), under, page)
      }
    // An open rule leads back to the rules first.
    await view.go(`${P}/context/rules/${DRAFT}`)
    await view.click('Rules', '.project-settings-body')
    assert.equal(view.at(), `${P}/context/rules`)
    // In a narrow window the list is a screen, with a Back of its own.
    await view.go(`${P}/work`)
    await view.click('Back', '.project-home-side')
    assert.equal(view.at(), P)
    await view.click('Back', '.project-home-chat')
    assert.equal(view.at(), '')
  } finally {
    await view.close()
  }
})

test('a rule being written stays when the person looks at the tasks or another part', async () => {
  const view = await open(`${P}/context/rules/new`)
  const text = () =>
    view.container.querySelector<HTMLTextAreaElement>('.project-home-rules textarea')?.value

  try {
    await view.write('.project-home-rules textarea', 'Ask before deleting.')
    await view.click('Back to the conversation')
    assert.equal(view.at(), P)
    await view.click('Project settings')
    await view.click('Context', '.project-settings')
    assert.equal(view.at(), `${P}/context/rules/new`)
    assert.equal(text(), 'Ask before deleting.')
    await view.click('Wiki', '.project-settings')
    await view.click('Context', '.project-settings')
    assert.equal(view.at(), `${P}/context/rules/new`)
    assert.equal(text(), 'Ask before deleting.')
  } finally {
    await view.close()
  }
})

test('what was typed in a rule waits after leaving the project, until it is cancelled', async () => {
  const field = '.project-home-rules textarea'
  const address = `${P}/context/rules/${RULE}`
  const typed = (view: Awaited<ReturnType<typeof open>>) =>
    view.container.querySelector<HTMLTextAreaElement>(field)?.value
  const first = await open(address)

  try {
    await first.write(field, 'Run every test first.')
    for (const away of ['', Q, `${P}/context/rules`]) {
      await first.go(away)
      assert.equal(typed(first), undefined)
      await first.go(address)
      assert.equal(typed(first), 'Run every test first.')
    }
    assert.doesNotMatch(first.text(), /changed elsewhere/)
  } finally {
    await first.close()
  }
  const before = projects

  projects = [project(P, { createdBy: 'eva' })]
  const other = await open(address, 'eva')

  try {
    assert.equal(typed(other), 'Run the tests first.')
  } finally {
    await other.close()
  }
  projects = [
    project(P, { rules: [{ id: RULE, text: 'Run the lint first.', active: true }], revision: 6 }),
  ]
  const back = await open(address)

  try {
    assert.equal(typed(back), 'Run every test first.')
    assert.match(
      back.container.querySelector('.project-settings [role=status]')?.textContent ?? '',
      /This rule changed elsewhere.*Run the lint first\./,
    )
    await back.click('Cancel', '.project-settings')
    await back.go(address)
    assert.equal(typed(back), 'Run the lint first.')
  } finally {
    await back.close()
    projects = before
  }
})

test('what was typed in a rule is still there after the app closes, until it is cancelled', async () => {
  const field = '.project-home-rules textarea'
  const key = JSON.stringify(['rule', 'ana', 'team', P, RULE])
  const typed = (view: Awaited<ReturnType<typeof open>>) =>
    view.container.querySelector<HTMLTextAreaElement>(field)?.value

  claimUnsavedText('ana')
  keepUnsavedText(key, { text: 'Run every test first.', expiry: null })
  const view = await open(`${P}/context/rules/${RULE}`)

  try {
    assert.equal(typed(view), 'Run every test first.')
    await view.write(field, 'Run the tests twice.')
    assert.deepEqual((readUnsavedText(key) as { text: string }).text, 'Run the tests twice.')
    await view.click('Cancel', '.project-settings')
    assert.equal(readUnsavedText(key), undefined)
  } finally {
    await view.close()
  }
})

test('a saved rule leaves nothing typed behind', async () => {
  const view = await open(`${P}/context/rules/new`)

  try {
    await view.write('.project-home-rules textarea', 'Ask before publishing.')
    await view.click('Save draft', '.project-settings')
    assert.equal(view.at(), `${P}/context/rules`)
    await view.go(`${P}/context/rules/new`)
    assert.equal(
      view.container.querySelector<HTMLTextAreaElement>('.project-home-rules textarea')?.value,
      '',
    )
  } finally {
    await view.close()
  }
})

test('an open rule has a way back to the rules', async () => {
  const view = await open(`${P}/context/rules/${RULE}`)

  try {
    const crumbs = '.project-home-rules nav'

    assert.match(view.container.querySelector(crumbs)?.textContent ?? '', /Rules.*In force/)
    await view.click('Rules', crumbs)
    assert.equal(view.at(), `${P}/context/rules`)
    assert.match(view.text(), /Maybe write docs/)
    // So does the page's own name in the menu.
    await view.click('Maybe write docs.')
    await view.click('Context')
    assert.equal(view.at(), `${P}/context`)
  } finally {
    await view.close()
  }
})

test('a Trabalho of another project never opens here: the list of this one shows', async () => {
  const view = await open(`${Q}/work/w1`)
  const front = () => view.container.querySelector('.project-home')?.getAttribute('data-front')

  try {
    assert.deepEqual(view.chats(), [`bot-of-${Q}`])
    assert.doesNotMatch(view.text(), /Fix the menu/)
    assert.match(view.text(), /Bosque.*Agent of the project/)
    assert.equal(front(), 'side')
    // The same address under its own project still opens it.
    await view.go(`${P}/work/w1`)
    assert.deepEqual(view.chats(), [`bot-of-${P}`, 'w1'])
    // Moved to the other project while open: this one goes back to its list, and it opens there.
    nativeTasks = new Map([[Q, tasks]])
    await view.go(`${P}/work/w1`)
    assert.deepEqual(view.chats(), [`bot-of-${P}`])
    assert.equal(front(), 'side')
    await view.go(`${Q}/work/w1`)
    assert.deepEqual(view.chats(), [`bot-of-${Q}`, 'w1'])
    assert.match(view.text(), /Bosque.*Fix the menu/)
    // The Bot's own chat is not a Trabalho either, nor is anything before the list is read.
    await view.go(`${P}/work/bot-of-${Q}`)
    assert.deepEqual(view.chats(), [`bot-of-${P}`])
    nativeTasks = new Map()
    await view.go(`${Q}/work/w1`)
    assert.deepEqual(view.chats(), [`bot-of-${Q}`])
  } finally {
    nativeTasks = new Map([[P, tasks]])
    await view.close()
  }
})

test('a project others see keeps the groups page for who made it, and no Bot is asked for', async () => {
  for (const visibility of ['team', 'members']) {
    projects = [project(P, { visibility }), project(Q)]
    for (const address of [P, `${P}/work/w1`, `${P}/context/rules`]) {
      const view = await open(address)

      try {
        assert.match(view.text(), /New group/)
        assert.deepEqual(view.chats(), [])
        assert.equal(
          ops.some((op) => op.kind === 'openBot'),
          false,
        )
      } finally {
        await view.close()
      }
    }
  }
  projects = [project(P), project(Q, { repos: [] })]
})

test('rules in force and drafts are apart, and each opens on its own', async () => {
  const view = await open(`${P}/context/rules`)

  try {
    assert.match(
      view.text(),
      /In force.*Run the tests first\..*Drafts.*Not in force yet.*Maybe write docs\./,
    )
    await view.click('Maybe write docs.')
    assert.equal(view.at(), `${P}/context/rules/${DRAFT}`)
    assert.doesNotMatch(view.text(), /Run the tests first/)
    assert.match(view.text(), /Nothing: a draft does not reach the Agent/)
    await view.click('Put in force')
    const saved = ops.find((op) => op.kind === 'saveRules')

    assert.equal(saved?.expectedRevision, 4)
    assert.deepEqual(saved?.rules, [
      { id: RULE, text: 'Run the tests first.', active: true },
      { id: DRAFT, text: 'Maybe write docs.', active: true },
    ])
  } finally {
    await view.close()
  }
})

test('a rule in force is shown once, until what is written differs from what the Bot gets', async () => {
  const view = await open(`${P}/context/rules/${RULE}`)

  try {
    assert.doesNotMatch(view.text(), /What the Agent gets/)
    await view.write('textarea', 'Run every test.')
    assert.match(view.text(), /What the Agent gets.*Run the tests first\./)
  } finally {
    await view.close()
  }
})

test('a search that finds nothing offers to clear it, and the list comes back', async () => {
  const more = Array.from({ length: 10 }, (_, i) => ({
    ...tasks[0]!,
    ref: `task:m${String(i)}`,
    title: `Icon ${String(i)}`,
    sessionId: `m${String(i)}`,
  }))

  nativeTasks = new Map([[P, [...tasks, ...more]]])
  const view = await open(`${P}/work`)

  try {
    await view.write('input[type="search"]', 'nothing like this')
    assert.match(view.text(), /No results/)
    assert.doesNotMatch(view.text(), /Fix the menu/)
    await view.click('Clear filters')
    assert.match(view.text(), /Fix the menu/)
    assert.doesNotMatch(view.text(), /No results/)
    assert.equal(view.focused(), 'Search jobs', 'the keyboard is not left on a button that is gone')
    await view.write('input[type="search"]', 'nothing')
    await view.click('Clear search')
    assert.match(view.text(), /Fix the menu/)
    assert.equal(view.focused(), 'Search jobs')
  } finally {
    nativeTasks = new Map([[P, tasks]])
    await view.close()
  }
})

test('the open Trabalho shows in the list when it is done, until its group is folded over it', async () => {
  const done = {
    ...tasks[0]!,
    ref: 'task:w2',
    title: 'Old icons',
    state: 'done' as const,
    waitingFor: undefined,
    sessionId: 'w2',
    lifecycle: { settledAt: '2026-01-01T00:00:00.000Z' } as never,
  }

  nativeTasks = new Map([[P, [...tasks, done]]])
  const view = await open(P)
  const marked = () =>
    view.container.querySelector('[role="treeitem"][aria-selected="true"]')?.textContent ?? ''

  try {
    assert.doesNotMatch(view.text(), /Old icons/)
    await view.go(`${P}/work/w2`)
    assert.match(marked(), /Old icons/)
    await view.click('1 done', '[role="tree"]')
    assert.equal(marked(), '')
    await view.click('1 done', '[role="tree"]')
    assert.match(marked(), /Old icons/)
  } finally {
    nativeTasks = new Map([[P, tasks]])
    await view.close()
  }
})

test('with no AI in the team it says what is missing and where to fix it', async () => {
  botAnswer = () => ({
    ok: false,
    status: 409,
    message: 'x',
    code: 'project_bot_runtime_required',
  })
  const view = await open(P)

  try {
    assert.deepEqual(view.chats(), [])
    assert.match(view.text(), /needs an AI/)
    await view.click('Open settings')
    assert.deepEqual(view.settings, ['workspace.computers'])
    botAnswer = undefined
    await view.click('Try again')
    assert.deepEqual(view.chats(), [`bot-of-${P}`])
  } finally {
    botAnswer = undefined
    await view.close()
  }
})

test('a colleague and an older server keep the groups page, and no Bot is asked for', async () => {
  const colleague = await open(P, 'bia')

  try {
    assert.match(colleague.text(), /New group/)
    assert.equal(
      ops.some((op) => op.kind === 'openBot'),
      false,
    )
  } finally {
    await colleague.close()
  }
  botOffered = false
  const older = await open(P)

  try {
    assert.match(older.text(), /New group/)
    assert.equal(
      ops.some((op) => op.kind === 'openBot'),
      false,
    )
  } finally {
    botOffered = true
    await older.close()
  }
  const groups = await open(`${P}/groups`)

  try {
    assert.match(groups.text(), /New group/)
  } finally {
    await groups.close()
  }
  projects = [project(P), project(Q)]
})

test('a project with no repository says nothing about code, in its chat or its context', async () => {
  const kept = projects

  projects = [project(Q, { repos: [] })]
  const view = await open(Q)

  try {
    assert.equal(view.container.querySelector('[data-chat]')?.getAttribute('data-focus'), 'true')
    assert.doesNotMatch(view.text(), /repositor|no code/i)
    assert.equal(view.container.querySelector('.lucide-folder-git-2'), null)
    await view.click('Project settings')
    await view.click('Context')
    assert.doesNotMatch(view.text(), /repositor|no code/i)
  } finally {
    await view.close()
    projects = kept
  }
})

test('a project whose repositories are all turned off still says so', async () => {
  const kept = projects

  projects = [
    project(P, { repos: [{ fullName: 'acme/site', branch: 'main', useWithBots: false }] }),
  ]
  const view = await open(P)

  try {
    assert.match(view.text(), /Every linked repository is turned off for Agents/)
    assert.doesNotMatch(view.text(), /No repository linked/)
  } finally {
    await view.close()
    projects = kept
  }
})

test('the settings have a page for the library and one for the members, each with its address', async () => {
  const view = await open(P)

  try {
    const chat = view.container.querySelector('[data-chat]')?.getAttribute('data-mount')

    await view.click('Project settings')
    await view.click('Library')
    assert.equal(view.at(), `${P}/library`)
    assert.match(view.text(), /GitHub repositories.*acme\/site/)
    await view.click('Members')
    assert.equal(view.at(), `${P}/members`)
    assert.match(view.text(), /Tina.*Answers every message.*Ana.*Created the project/)
    assert.doesNotMatch(view.text(), /acme\/site/)
    await view.click('Back to the conversation')
    assert.equal(view.at(), P)
    assert.equal(
      view.container.querySelector('[data-chat]')?.getAttribute('data-mount'),
      chat,
      'the chat stayed under them',
    )
  } finally {
    await view.close()
  }
})

test('a rule being written stays when the person looks at the library', async () => {
  const view = await open(`${P}/context/rules/new`)

  try {
    await view.write('.project-home-rules textarea', 'Ask before deleting.')
    await view.click('Library')
    await view.click('Context')
    assert.equal(view.at(), `${P}/context/rules/new`)
    assert.equal(
      view.container.querySelector<HTMLTextAreaElement>('.project-home-rules textarea')?.value,
      'Ask before deleting.',
    )
  } finally {
    await view.close()
  }
})

test('what is changed on several pages of the settings is saved together, or dropped', async () => {
  const view = await open(`${P}/settings`)
  const name = () =>
    view.container.querySelector<HTMLInputElement>('.project-settings input')?.value
  const saves = () => ops.filter((op) => op.kind === 'update')

  try {
    assert.doesNotMatch(view.text(), /Unsaved changes/)
    await view.write('.project-settings input', 'Aurora shop')
    await view.click('Context')
    await view.write('.project-settings textarea', 'Sell plants.')
    await view.click('Back to the conversation')
    await view.click('Project settings')
    assert.equal(name(), 'Aurora shop')
    await view.click('Save')
    assert.equal(saves().length, 1)
    assert.equal(saves()[0]?.expectedRevision, 4)
    assert.deepEqual(
      [saves()[0]?.project?.name, saves()[0]?.project?.instructions],
      ['Aurora shop', 'Sell plants.'],
    )
    assert.doesNotMatch(view.text(), /Unsaved changes/)
    await view.write('.project-settings input', 'Another')
    await view.click('Discard changes')
    assert.equal(name(), 'Aurora shop')
    assert.equal(saves().length, 1)
  } finally {
    projects = [project(P), project(Q, { repos: [] })]
    await view.close()
  }
})

test('the panel closes, stays closed in every project and comes back beside the chat', async () => {
  const view = await open(P)
  const panel = () => view.container.querySelector('.project-home-side')

  // The window is wide: a narrow one shows the list as a screen instead.
  Object.defineProperty(view.container.querySelector('.project-home')!, 'clientWidth', {
    value: 1200,
  })
  try {
    assert.ok(panel())
    await view.click('Close panel')
    assert.equal(panel(), null)
    assert.match(dom.document.activeElement?.textContent ?? '', /^Jobs1/)
    await view.go(Q)
    assert.equal(panel(), null)
    // Its own address shows it, and it stays beside what is opened from it.
    await view.go(`${P}/work`)
    assert.ok(panel())
    await view.click('Fix the menu', '[role="tree"]')
    assert.equal(view.at(), `${P}/work/w1`)
    assert.ok(panel())
    await view.click('Close panel')
    assert.equal(view.at(), `${P}/work/w1`, 'the open job stays')
    assert.equal(panel(), null)
  } finally {
    await act(() => projectPanel.set(true))
    await view.close()
  }
})
