import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import type { AreaTask } from '../../projects-area/model'
import type { ServerProject } from '../contract'
import type { Section } from '../../../components/sidebar/types'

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

const opened: string[] = []
const selected: string[] = []
let areaEnabled = true
let hasBot = true
let retries = 0
let tasksByProject = new Map<string, AreaTask[]>()
let catalog = {
  projects: [] as ServerProject[],
  loading: false,
  failed: false,
  complete: true,
  retry: () => {
    retries++
  },
}

mock.module('../../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))
mock.module('../queries', () => ({
  useProjectsAreaEnabled: () => areaEnabled,
  useProjectBotEnabled: () => hasBot,
  useProjectCatalog: () => catalog,
}))
mock.module('../../projects-area/useAreaData', () => ({
  useNativeTasks: () => ({ byProject: tasksByProject, settled: true }),
}))

const { ProjectsSidebarSection } = await import('./ProjectsSidebarSection')
const { CurrentUserContext } = await import('../../../hooks/useCurrentUser')
const { createRoot } = await import('react-dom/client')

const project = (id: string, name: string, extra: Partial<ServerProject> = {}): ServerProject => ({
  id,
  name,
  folder: `Mexerica/${id}`,
  repos: [],
  instructions: '',
  visibility: 'team',
  memberIds: [],
  createdBy: 'me',
  canEdit: true,
  revision: 1,
  ...extra,
})

const task = (
  sessionId: string,
  state: AreaTask['state'],
  title = sessionId,
  extra: Partial<AreaTask> = {},
): AreaTask => ({
  ref: `task:${sessionId}`,
  title,
  state,
  who: 'Mexerica',
  lastActivityAt: '2026-12-31T12:00:00.000Z',
  source: 'native',
  sessionId,
  projectId: 'p1',
  ...extra,
})

function Harness({
  onSelect = (key: string) => selected.push(key),
  currentHref,
}: {
  onSelect?: (key: string) => void
  currentHref?: string
}) {
  const [folds, setFolds] = useState<Record<string, 'open' | 'closed'>>({})
  const isGroupCollapsed = (section: Pick<Section, 'title' | 'defaultCollapsed'>) => {
    const stored = section.title ? folds[section.title] : undefined

    return stored ? stored === 'closed' : section.defaultCollapsed === true
  }
  const toggleGroup = (section: Pick<Section, 'title' | 'defaultCollapsed'>) => {
    if (!section.title) return
    setFolds((prev) => ({
      ...prev,
      [section.title!]: isGroupCollapsed(section) ? 'open' : 'closed',
    }))
  }

  return createElement(
    CurrentUserContext.Provider,
    { value: { id: 'me', name: 'Me', username: 'me', email: 'me@example.invalid' } as never },
    createElement(ProjectsSidebarSection, {
      teamId: 'team',
      currentHref,
      onSelect,
      isGroupCollapsed,
      toggleGroup,
    }),
  )
}

async function render(currentHref?: string, onSelect?: (key: string) => void) {
  const container = dom.document.createElement('div')
  const root = createRoot(container as unknown as HTMLElement)

  dom.document.body.append(container)
  await act(() =>
    root.render(createElement(Harness, { ...(currentHref ? { currentHref } : {}), onSelect })),
  )

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

const buttons = (container: Element) => [...container.querySelectorAll('button')]
const buttonWith = (container: Element, text: string) =>
  buttons(container).find(
    (button) => button.getAttribute('aria-expanded') === null && button.textContent?.includes(text),
  )
const fold = (container: Element, name: string) =>
  buttons(container).find((button) => button.getAttribute('aria-label')?.includes(name))!
const click = async (element: Element | undefined) => {
  assert.ok(element, 'element must exist')
  await act(() => (element as unknown as HTMLElement).click())
}

function reset() {
  opened.length = 0
  selected.length = 0
  retries = 0
  areaEnabled = true
  hasBot = true
  tasksByProject = new Map()
  catalog = {
    projects: [],
    loading: false,
    failed: false,
    complete: true,
    retry: () => {
      retries++
    },
  }
}

test('the arrow starts closed and opens up to four live works, waiting then failed then running, newest first', async () => {
  reset()
  catalog = { ...catalog, projects: [project('p1', 'Loja Aurora', { visibility: 'private' })] }
  tasksByProject = new Map([
    [
      'p1',
      [
        task('wait-old', 'waiting', 'Wait old', { lastActivityAt: '2026-12-31T10:00:00.000Z' }),
        task('wait-new', 'waiting', 'Wait new', { lastActivityAt: '2026-12-31T12:00:00.000Z' }),
        task('failed', 'failed', 'Failed work', { lastActivityAt: '2026-12-31T11:00:00.000Z' }),
        task('run-old', 'working', 'Run old', { lastActivityAt: '2026-12-31T09:00:00.000Z' }),
        task('run-new', 'working', 'Run new', { lastActivityAt: '2026-12-31T13:00:00.000Z' }),
        task('run-mid', 'working', 'Run mid', { lastActivityAt: '2026-12-31T08:00:00.000Z' }),
        task('done', 'done', 'Done work'),
        task('stopped', 'stopped', 'Stopped work'),
      ],
    ],
  ])
  const view = await render()

  try {
    const arrow = fold(view.container, 'Loja Aurora')

    assert.equal(arrow.getAttribute('aria-expanded'), 'false')
    assert.equal(view.container.querySelector('[role="group"]'), null)
    await click(arrow)
    assert.equal(arrow.getAttribute('aria-expanded'), 'true')
    const group = view.container.querySelector('[role="group"]')!
    const text = group.textContent ?? ''

    assert.equal(group.querySelectorAll('button').length, 5)
    assert.ok(text.indexOf('Wait new') < text.indexOf('Wait old'))
    assert.ok(text.indexOf('Wait old') < text.indexOf('Failed work'))
    assert.ok(text.indexOf('Failed work') < text.indexOf('Run new'))
    assert.ok(!text.includes('Run mid'))
    assert.ok(!text.includes('Run old'))
    assert.ok(!text.includes('Done work'))
    assert.ok(!text.includes('Stopped work'))
    assert.match(text, /Waiting for you.*Waiting for you.*Failed.*Running/s)
    assert.match(text, /See all \(6\)/)
    await click(buttons(group).at(-1))
    assert.equal(opened.at(-1), '/teams/team/projects/p1/work')
  } finally {
    await view.close()
  }
})

test('settled or snoozed failures stay out of the list and its count, while open questions still show', async () => {
  reset()
  const lifecycle = (extra: Partial<NonNullable<AreaTask['lifecycle']>> = {}) => ({
    settledAt: null,
    snoozedUntil: null,
    wokeReason: null,
    ...extra,
  })

  catalog = {
    ...catalog,
    projects: [
      project('quiet', 'Quiet', { visibility: 'private' }),
      project('asking', 'Asking', { visibility: 'team' }),
    ],
  }
  tasksByProject = new Map([
    [
      'quiet',
      [
        task('settled-fail', 'failed', 'Settled failure', {
          projectId: 'quiet',
          lifecycle: lifecycle({ settledAt: '2026-12-31T12:00:00.000Z' }),
        }),
        task('snoozed-fail', 'failed', 'Snoozed failure', {
          projectId: 'quiet',
          lifecycle: lifecycle({ snoozedUntil: '2027-01-01T00:00:00.000Z' }),
        }),
      ],
    ],
    [
      'asking',
      [
        task('settled-ask', 'waiting', 'Settled question', {
          projectId: 'asking',
          lastActivityAt: '2026-12-31T12:00:00.000Z',
          lifecycle: lifecycle({ settledAt: '2026-12-31T12:00:00.000Z' }),
        }),
        task('snoozed-ask', 'waiting', 'Snoozed question', {
          projectId: 'asking',
          lastActivityAt: '2026-12-31T11:00:00.000Z',
          lifecycle: lifecycle({ snoozedUntil: '2027-01-01T00:00:00.000Z' }),
        }),
      ],
    ],
  ])
  const view = await render()

  try {
    assert.match(buttonWith(view.container, 'Quiet')?.textContent ?? '', /Only me/)
    assert.doesNotMatch(buttonWith(view.container, 'Quiet')?.textContent ?? '', /failed/)
    await click(fold(view.container, 'Quiet'))
    const quiet = view.container.querySelector('[role="group"]')!

    assert.equal(quiet.textContent?.includes('Settled failure'), false)
    assert.equal(quiet.textContent?.includes('Snoozed failure'), false)
    assert.match(quiet.textContent ?? '', /Nothing running now\./)
    assert.doesNotMatch(quiet.textContent ?? '', /See all/)

    assert.match(buttonWith(view.container, 'Asking')?.textContent ?? '', /2 waiting for you/)
    await click(fold(view.container, 'Asking'))
    const asking = view.container.querySelectorAll('[role="group"]')[1]!

    assert.match(asking.textContent ?? '', /Settled question/)
    assert.match(asking.textContent ?? '', /Snoozed question/)
    assert.match(asking.textContent ?? '', /See all \(2\)/)
  } finally {
    await view.close()
  }
})

test('the gomo color follows the project id, not its place in the list', async () => {
  reset()
  const projects = [
    project('p1', 'Loja Aurora'),
    project('p2', 'Feira do Bairro'),
    project('p3', 'Campanha de Verão'),
  ]
  const fills = (container: Element) =>
    Object.fromEntries(
      projects.map((item) => [
        item.name,
        buttonWith(container, item.name)?.querySelector('svg path')?.getAttribute('class'),
      ]),
    )

  catalog = { ...catalog, projects }
  const first = await render()
  let before: Record<string, string | null | undefined>

  try {
    before = fills(first.container)
    assert.ok(Object.values(before).every((name) => /^fill-/u.test(name ?? '')))
  } finally {
    await first.close()
  }
  catalog = { ...catalog, projects: [...projects].reverse() }
  const second = await render()

  try {
    assert.deepEqual(fills(second.container), before)
  } finally {
    await second.close()
  }
})

test('See all opens Trabalhos when the project opens on its chat, else the project', async () => {
  reset()
  catalog = {
    ...catalog,
    projects: [
      project('p1', 'Mine', { visibility: 'private', createdBy: 'me' }),
      project('p2', 'Team', { visibility: 'team' }),
    ],
  }
  tasksByProject = new Map([
    ['p1', [task('s1', 'working', 'Mine work', { projectId: 'p1' })]],
    ['p2', [task('s2', 'working', 'Team work', { projectId: 'p2' })]],
  ])
  const view = await render()

  try {
    await click(fold(view.container, 'Mine'))
    await click(buttonWith(view.container.querySelector('[role="group"]')!, 'See all (1)'))
    assert.equal(opened.at(-1), '/teams/team/projects/p1/work')
    await click(fold(view.container, 'Mine'))
    await click(fold(view.container, 'Team'))
    await click(buttonWith(view.container.querySelector('[role="group"]')!, 'See all (1)'))
    assert.equal(opened.at(-1), '/teams/team/projects/p2')
  } finally {
    await view.close()
  }
})

test('the signal is the most urgent: waiting, failure, running, then who sees the project', async () => {
  reset()
  catalog = {
    ...catalog,
    projects: [
      project('a', 'Waits', { visibility: 'private' }),
      project('b', 'Fails', { visibility: 'team' }),
      project('c', 'Runs', { visibility: 'members' }),
      project('d', 'One wait', { visibility: 'private' }),
      project('e', 'Only me', { visibility: 'private' }),
      project('f', 'Chosen', { visibility: 'members' }),
      project('g', 'Team', { visibility: 'team' }),
    ],
  }
  tasksByProject = new Map([
    [
      'a',
      [task('a1', 'waiting'), task('a2', 'waiting'), task('a3', 'failed'), task('a4', 'working')],
    ],
    ['b', [task('b1', 'failed'), task('b2', 'working'), task('b3', 'working')]],
    ['c', [task('c1', 'working'), task('c2', 'working')]],
    ['d', [task('d1', 'waiting'), task('d2', 'failed')]],
  ])
  const view = await render()

  try {
    assert.match(buttonWith(view.container, 'Waits')?.textContent ?? '', /2 waiting for you/)
    assert.match(buttonWith(view.container, 'Fails')?.textContent ?? '', /1 failed/)
    assert.match(buttonWith(view.container, 'Runs')?.textContent ?? '', /2 running/)
    assert.match(buttonWith(view.container, 'One wait')?.textContent ?? '', /1 waiting for you/)
    assert.match(buttonWith(view.container, 'Only me')?.textContent ?? '', /Only me/)
    assert.match(buttonWith(view.container, 'Chosen')?.textContent ?? '', /People chosen/)
    assert.match(buttonWith(view.container, 'Team')?.textContent ?? '', /Everyone in the team/)
  } finally {
    await view.close()
  }
})

test('a project with nothing live says so and offers no See all', async () => {
  reset()
  catalog = { ...catalog, projects: [project('p1', 'Quiet')] }
  tasksByProject = new Map([['p1', [task('d1', 'done'), task('s1', 'stopped')]]])
  const view = await render()

  try {
    await click(fold(view.container, 'Quiet'))
    const text = view.container.textContent ?? ''

    assert.match(text, /Nothing running now\./)
    assert.doesNotMatch(text, /See all/)
  } finally {
    await view.close()
  }
})

test('no projects still shows the section, its empty state and the new project button', async () => {
  reset()
  const view = await render()

  try {
    assert.match(view.container.textContent ?? '', /Projects/)
    assert.match(view.container.textContent ?? '', /No projects yet\./)
    const plus = buttons(view.container).find((b) => b.getAttribute('aria-label') === 'New project')

    assert.ok(plus)
    await click(plus)
    assert.deepEqual(opened, ['/teams/team/projects/settings/new'])
  } finally {
    await view.close()
  }
})

test('reading, failing with retry and empty are three different states', async () => {
  reset()
  catalog = { ...catalog, loading: true, failed: false }
  const loading = await render()

  try {
    assert.match(loading.container.textContent ?? '', /Loading…/)
    assert.doesNotMatch(loading.container.textContent ?? '', /No projects yet\./)
  } finally {
    await loading.close()
  }
  reset()
  catalog = { ...catalog, loading: false, failed: true }
  const failed = await render()

  try {
    assert.match(failed.container.textContent ?? '', /Could not load the projects\./)
    assert.doesNotMatch(failed.container.textContent ?? '', /No projects yet\./)
    await click(buttons(failed.container).find((button) => button.textContent?.includes('Retry')))
    assert.equal(retries, 1)
  } finally {
    await failed.close()
  }
})

test('a project click opens its conversation and marks it when it is already open', async () => {
  reset()
  catalog = {
    ...catalog,
    projects: [project('p1', 'Loja Aurora', { visibility: 'private' }), project('p2', 'Site')],
  }
  const view = await render('/teams/team/projects/p1/work/s1')

  try {
    const current = buttonWith(view.container, 'Loja Aurora')

    assert.equal(current?.getAttribute('aria-current'), 'page')
    assert.equal(buttonWith(view.container, 'Site')?.getAttribute('aria-current'), null)
    await click(current)
    assert.equal(opened.at(-1), '/teams/team/projects/p1')
  } finally {
    await view.close()
  }
})

test('a work opens inside the project when the project opens on its chat, else its own conversation', async () => {
  reset()
  catalog = {
    ...catalog,
    projects: [
      project('p1', 'Mine', { visibility: 'private', createdBy: 'me' }),
      project('p2', 'Team', { visibility: 'team' }),
      project('p3', 'Someone else', { visibility: 'private', createdBy: 'other' }),
    ],
  }
  tasksByProject = new Map([
    ['p1', [task('s1', 'working', 'Mine work', { projectId: 'p1' })]],
    ['p2', [task('s2', 'working', 'Team work', { projectId: 'p2' })]],
    ['p3', [task('s3', 'working', 'Their work', { projectId: 'p3' })]],
  ])
  const view = await render()

  try {
    await click(fold(view.container, 'Mine'))
    await click(buttonWith(view.container, 'Mine work'))
    assert.equal(opened.at(-1), '/teams/team/projects/p1/work/s1')
    await click(fold(view.container, 'Team'))
    await click(buttonWith(view.container, 'Team work'))
    await click(fold(view.container, 'Someone else'))
    await click(buttonWith(view.container, 'Their work'))
    assert.deepEqual(selected, ['agent-session:s2', 'agent-session:s3'])
  } finally {
    await view.close()
  }
})

test('the section and the project arrows store open and closed through the sidebar folds', async () => {
  reset()
  catalog = { ...catalog, projects: [project('p1', 'Loja Aurora')] }
  const view = await render()

  try {
    const heading = buttons(view.container).find((button) =>
      button.textContent?.includes('Projects'),
    )

    assert.ok(heading)
    assert.equal(heading.getAttribute('aria-expanded'), 'true')
    const open = () => view.container.querySelector('.t-collapse')?.getAttribute('data-open')

    await click(heading)
    assert.equal(heading.getAttribute('aria-expanded'), 'false')
    assert.equal(open(), 'false')
    await click(heading)
    assert.equal(heading.getAttribute('aria-expanded'), 'true')
    assert.equal(open(), 'true')
  } finally {
    await view.close()
  }
})

test('a server without the Projects area shows no section at all', async () => {
  reset()
  areaEnabled = false
  catalog = { ...catalog, projects: [project('p1', 'Loja Aurora')] }
  const view = await render()

  try {
    assert.equal(view.container.textContent?.trim(), '')
    assert.equal(view.container.querySelector('button'), null)
  } finally {
    await view.close()
  }
})
