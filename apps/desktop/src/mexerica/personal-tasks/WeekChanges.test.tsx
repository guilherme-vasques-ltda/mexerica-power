// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { test } from 'bun:test'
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

const { PersonalTasksPage } = await import('./PersonalTasksPage')
const { createRoot } = await import('react-dom/client')

/** Each page its own person, so no test reads another one's cached week. */
let person = 0
const item = {
  id: 'kept',
  rev: 1,
  title: 'Synthetic kept task',
  listId: 'inbox',
  priority: 'none',
  due: null,
  completedAt: null,
}
const at = '2026-12-16T12:00:00.000Z'
const move = (taskId: string, cause: string) => ({ taskId, cause, at })
const week = {
  start: '2026-12-13',
  end: '2026-12-19',
  since: '2026-12-01T00:00:00.000Z',
  partial: false,
  opening: 8,
  current: 9,
  entries: [move('kept', 'create'), ...Array.from({ length: 7 }, () => move('gone', 'edit'))],
  exits: Array.from({ length: 7 }, () => move('gone', 'complete')),
}

async function mount(features: string[], value: unknown, status = 200) {
  const calls: string[] = []
  const state = { revision: 1 }
  const scope = { teamId: 'test-team', userId: `person-${String(++person)}`, server: 'test-server' }
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: {
      mexericaPersonalTasks: async (_: unknown, op: { kind: string }) => {
        calls.push(op.kind)
        if (op.kind === 'capability')
          return { ok: true, value: { personalTasks: true, version: 1, features } }
        if (op.kind === 'week') return status === 200 ? { ok: true, value } : { ok: false, status }

        return { ok: true, value: { lists: [], items: [item], revision: state.revision } }
      },
    },
  })
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(PersonalTasksPage, { scope })))
  await act(() => new Promise((resolve) => setTimeout(resolve, 20)))

  return {
    calls,
    state,
    container,
    summary: () => container.querySelector('.personal-task-week'),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('says the count in words and lists each movement, opening a task that exists', async () => {
  const view = await mount(['weekPlan'], week)

  try {
    assert.equal(
      view.container.querySelector('.personal-task-week summary span')?.textContent,
      'Started with 8, 8 came in, 7 completed, now 9',
    )
    assert.equal(view.container.querySelectorAll('.personal-task-week li').length, 15)
    assert.match(view.summary()?.textContent ?? '', /Removed task/u)
    const open = view.container.querySelector<HTMLButtonElement>('.personal-task-week li button')

    assert.ok(open)
    assert.equal(open.textContent, item.title)
    await act(() => open.click())
    assert.equal(
      view.container.querySelector<HTMLInputElement>('input[name="title"]')?.value,
      item.title,
    )
  } finally {
    await view.close()
  }
})

test('reads the week again when the list changes', async () => {
  const view = await mount(['weekPlan'], week)

  try {
    view.state.revision = 2
    await act(() => void dom.dispatchEvent(new dom.Event('focus')))
    await act(() => new Promise((resolve) => setTimeout(resolve, 20)))
    assert.equal(view.calls.filter((kind) => kind === 'week').length, 2)
    assert.ok(view.summary())
  } finally {
    await view.close()
  }
})

test('a partial history says since when and gives no opening', async () => {
  const { opening: _opening, ...rest } = week
  const view = await mount(['weekPlan'], { ...rest, partial: true, since: at, exits: [] })

  try {
    assert.match(
      view.summary()?.textContent ?? '',
      /Partial history since Dec 16, 2026: 8 came in, 0 completed/u,
    )
    assert.doesNotMatch(view.summary()?.textContent ?? '', /Started with|now/u)
  } finally {
    await view.close()
  }
})

test.each([
  ['a week without changes', ['weekPlan'], { ...week, entries: [], exits: [] }, 200, 1],
  ['a server that answers 404', ['weekPlan'], null, 404, 1],
  ['a server without the summary', [], week, 200, 0],
] as const)('%s takes no space', async (_, features, value, status, asked) => {
  const view = await mount([...features], value, status)

  try {
    assert.equal(view.summary(), null)
    assert.equal(view.container.querySelector('.personal-task-week-failed'), null)
    assert.equal(view.calls.filter((kind) => kind === 'week').length, asked)
  } finally {
    await view.close()
  }
})
