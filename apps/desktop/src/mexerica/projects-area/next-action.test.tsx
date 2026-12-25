// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { AreaGroupView, AreaTask } from './model'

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

mock.module('../../components/ui/select', () => ({
  AppSelect: (props: { ariaLabel: string }) =>
    createElement('select', { 'aria-label': props.ariaLabel }),
}))
mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))
mock.module('../berga/Welcome', () => ({ BergaFace: () => null }))
mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'me' }) }))
mock.module('../projects/queries', () => ({ useCapability: () => false }))
mock.module('../projects/client', () => ({
  loadArea: async () => ({ groups: [], placements: [] }),
  localProjectFolder: async () => '/home/me/projects/mexerica',
  renameGroup: async () => undefined,
  deleteGroup: async () => undefined,
}))
mock.module('../../lib/taskProjects', () => ({ startNextTaskIn: () => undefined }))
const opened: string[] = []

mock.module('../../app/workspace/openInApp', () => ({
  openInApp: (href: string) => opened.push(href),
}))

const { ProjectListView } = await import('./ProjectListView')
const { GroupView } = await import('./GroupView')
const { StateBoard } = await import('./views')

const P = '11111111-1111-1111-1111-111111111111'
const G = '22222222-2222-2222-2222-222222222222'
const task = (ref: string, state: AreaTask['state']): AreaTask => ({
  ref,
  title: ref,
  state,
  who: 'Codex',
  lastActivityAt: null,
  source: 'native',
})
const project = { id: P, name: 'Mexerica', folder: 'mexerica' } as never

async function mount(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))

  return {
    container,
    rerender: (next: ReturnType<typeof createElement>) => act(() => root.render(next)),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}
const buttons = (container: { querySelectorAll: (s: string) => ArrayLike<unknown> }) =>
  Array.from(container.querySelectorAll('button')) as HTMLButtonElement[]
const button = (
  container: { querySelectorAll: (s: string) => ArrayLike<unknown> },
  label: string,
) => buttons(container).find((item) => item.textContent?.includes(label))

test('the project list hides counts at zero and the crumb that repeats the title', async () => {
  const view = await mount(
    createElement(ProjectListView, {
      teamId: 'team',
      projects: [project],
      tasksOf: () => [task('task:a', 'working')],
      externalFailed: false,
      onNavigate: () => undefined,
    }),
  )

  try {
    const row = button(view.container, 'Mexerica')!

    assert.match(row.textContent ?? '', /1 doing/)
    assert.doesNotMatch(row.textContent ?? '', /\b0 /)
    assert.equal(view.container.querySelector('nav'), null)
    assert.equal(view.container.querySelector('h1')?.textContent, 'Projects')
  } finally {
    await view.close()
  }
})

function groupView(tasks: AreaTask[]) {
  const group: AreaGroupView = { id: G, name: 'Front end', tasks }

  return createElement(GroupView, {
    teamId: 'team',
    project,
    group,
    views: [group],
    view: 'list',
    onView: () => undefined,
    now: 0,
    onAct: () => undefined,
    onChanged: () => Promise.resolve(),
    onNavigate: () => undefined,
    onMove: () => undefined,
    onOpenAgentChat: () => undefined,
  })
}
const rowStates = (container: { querySelectorAll: (s: string) => ArrayLike<unknown> }) =>
  (Array.from(container.querySelectorAll('li')) as HTMLElement[]).map((li) =>
    li.getAttribute('data-state'),
  )

test('what waits for the person filters the group, and clearing brings it all back', async () => {
  const view = await mount(groupView([task('task:a', 'done'), task('task:b', 'waiting')]))

  try {
    const waiting = button(view.container, '1 waiting for you')!

    assert.equal(waiting.getAttribute('aria-pressed'), 'false')
    assert.deepEqual(rowStates(view.container), ['done', 'waiting'])
    await act(() => waiting.click())
    assert.equal(button(view.container, '1 waiting for you')?.getAttribute('aria-pressed'), 'true')
    assert.deepEqual(rowStates(view.container), ['waiting'])
    assert.match(view.container.textContent ?? '', /Showing only what waits for you/)
    await act(() => button(view.container, 'Clear filter')!.click())
    assert.deepEqual(rowStates(view.container), ['done', 'waiting'])
    assert.equal(button(view.container, 'Clear filter'), undefined)
    assert.equal(dom.document.activeElement, button(view.container, '1 waiting for you'))
  } finally {
    await view.close()
  }
})

test('the filter follows the counts and says so when nothing waits any more', async () => {
  const view = await mount(
    groupView([task('task:a', 'done'), task('task:b', 'waiting'), task('task:c', 'waiting')]),
  )

  try {
    await act(() => button(view.container, '2 waiting for you')!.click())
    assert.deepEqual(rowStates(view.container), ['waiting', 'waiting'])
    await view.rerender(groupView([task('task:a', 'done'), task('task:c', 'waiting')]))
    assert.deepEqual(rowStates(view.container), ['waiting'])
    await view.rerender(groupView([task('task:a', 'done')]))
    assert.deepEqual(rowStates(view.container), [])
    assert.match(view.container.textContent ?? '', /Nothing waits for you in this group/)
    assert.ok(button(view.container, 'Clear filter'))
    await act(() => button(view.container, 'Clear filter')!.click())
    assert.deepEqual(rowStates(view.container), ['done'])
  } finally {
    await view.close()
  }
})

test('a group with nothing waiting offers no filter', async () => {
  const view = await mount(groupView([task('task:a', 'done')]))

  try {
    assert.equal(
      buttons(view.container).some(
        (b) => b.hasAttribute('aria-pressed') && /waiting/.test(b.textContent ?? ''),
      ),
      false,
    )
  } finally {
    await view.close()
  }
})

test('by state, a card does not repeat its column but still says its state', async () => {
  const view = await mount(
    createElement(StateBoard, {
      tasks: [task('task:b', 'waiting')],
      now: 0,
      onAct: () => undefined,
    }),
  )

  try {
    const card = view.container.querySelector('article')!

    assert.equal(card.querySelector('.projects-state'), null)
    assert.match(card.getAttribute('aria-label') ?? '', /task:b.*Waiting for you/)
    assert.ok(view.container.querySelector('h3 .projects-state'))
  } finally {
    await view.close()
  }
})

test('an empty project list says so and offers New project', async () => {
  opened.length = 0
  const view = await mount(
    createElement(ProjectListView, {
      teamId: 'team',
      projects: [],
      tasksOf: () => [],
      externalFailed: false,
      onNavigate: () => undefined,
    }),
  )

  try {
    assert.match(view.container.textContent ?? '', /No projects yet\./)
    assert.doesNotMatch(view.container.textContent ?? '', /Create one in Tasks/)
    await act(() => button(view.container, 'New project')!.click())
    assert.deepEqual(opened, ['/teams/team/projects/settings/new'])
  } finally {
    await view.close()
  }
})
