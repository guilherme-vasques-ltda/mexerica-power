import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

let personal = false
let shared = false
const rendered: string[] = []

mock.module('../personal-tasks/client', () => ({
  taskScope: (teamId: string, userId: string) => ({ teamId, userId, server: 'test' }),
  usePersonalTasksEnabled: () => personal,
}))
mock.module('../personal-tasks/PersonalTasksPage', () => ({
  PersonalTasksPage: () => {
    rendered.push('personal')

    return createElement('p', null, 'personal page')
  },
}))
mock.module('../shared-tasks/SharedTasksPage', () => ({
  SharedTasksPage: () => {
    rendered.push('shared')

    return createElement('p', null, 'shared page')
  },
}))
mock.module('../shared-tasks/useSharedTasks', () => ({
  useSharedTaskScope: () => ({ teamId: 't', userId: 'u', epoch: 1 }),
  useSharedTaskCapability: () => ({ data: shared ? { write: true, teamName: 'T' } : null }),
}))

const { TasksHub } = await import('./TasksHub')
const { PERSONAL_TASKS_PAGE } = await import('../personal-tasks/contract')
const { SHARED_TASKS_PAGE } = await import('../shared-tasks/contract')
const { createRoot } = await import('react-dom/client')

async function render(active: string) {
  const container = dom.document.createElement('div')
  const selected: string[] = []

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  rendered.length = 0
  await act(() =>
    root.render(
      createElement(TasksHub, {
        teamId: 't',
        userId: 'u',
        active,
        onSelect: (key: string) => selected.push(key),
      }),
    ),
  )

  return {
    container,
    selected,
    tabs: () => [...container.querySelectorAll('[role="tab"]')],
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test.each([
  [false, false, PERSONAL_TASKS_PAGE, 0, 'personal'],
  [true, false, PERSONAL_TASKS_PAGE, 0, 'personal'],
  [false, true, SHARED_TASKS_PAGE, 0, 'shared'],
  [true, true, PERSONAL_TASKS_PAGE, 2, 'personal'],
  [true, true, SHARED_TASKS_PAGE, 2, 'shared'],
] as const)(
  'personal %p, shared %p on %s: %i tabs and only the open page renders',
  async (hasPersonal, hasShared, active, tabCount, page) => {
    personal = hasPersonal
    shared = hasShared
    const view = await render(active)

    try {
      assert.equal(view.tabs().length, tabCount)
      assert.deepEqual([...new Set(rendered)], [page])
    } finally {
      await view.close()
    }
  },
)

test('tabs switch by their own route keys, by click and arrow keys', async () => {
  personal = true
  shared = true
  const view = await render(PERSONAL_TASKS_PAGE)

  try {
    const [mine, team] = view.tabs()

    assert.equal(mine?.getAttribute('aria-selected'), 'true')
    assert.equal(team?.getAttribute('tabindex'), '-1')
    await act(() => (team as unknown as HTMLElement).click())
    await act(() => {
      mine?.dispatchEvent(new dom.KeyboardEvent('keydown', { key: 'ArrowRight', bubbles: true }))
    })
    assert.deepEqual(view.selected, [SHARED_TASKS_PAGE, SHARED_TASKS_PAGE])
  } finally {
    await view.close()
  }
})
