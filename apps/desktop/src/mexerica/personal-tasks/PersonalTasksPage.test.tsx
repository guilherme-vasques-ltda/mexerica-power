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

const scope = { teamId: 'test-team', userId: 'test-user', server: 'test-server' }

async function mount(api: (scope: unknown, op: { kind: string }) => Promise<unknown>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  Object.defineProperty(dom, 'api', { configurable: true, value: { mexericaPersonalTasks: api } })
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(PersonalTasksPage, { scope, teamName: 'Sample team' })))

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('a direct page never requests or displays content when capability is denied', async () => {
  const calls: string[] = []
  const view = await mount(async (_, op) => {
    calls.push(op.kind)

    return { ok: false, status: 404 }
  })

  try {
    assert.deepEqual(calls, ['capability'])
    assert.match(view.container.textContent, /not available/u)
    assert.doesNotMatch(view.container.textContent, /New task/u)
  } finally {
    await view.close()
  }
})

test('after capability succeeds, the private page loads and presents its context', async () => {
  const calls: string[] = []
  const view = await mount(async (_, op) => {
    calls.push(op.kind)

    return op.kind === 'capability'
      ? { ok: true, value: { personalTasks: true, version: 1 } }
      : { ok: true, value: { lists: [], items: [], revision: 0 } }
  })

  try {
    assert.deepEqual(calls, ['capability', 'snapshot'])
    assert.match(view.container.textContent, /Sample team/u)
    assert.match(view.container.textContent, /New task/u)
    assert.match(view.container.textContent, /Inbox/u)
  } finally {
    await view.close()
  }
})

test('an editor already open when the connection drops explains why saving is disabled', async () => {
  const view = await mount(async (_, op) =>
    op.kind === 'capability'
      ? { ok: true, value: { personalTasks: true, version: 1 } }
      : { ok: true, value: { lists: [], items: [], revision: 0 } },
  )

  try {
    const newTask = [...view.container.querySelectorAll('button')].find(
      (button) => button.textContent === 'New task',
    )

    assert.ok(newTask)
    await act(() => newTask.click())
    assert.ok(view.container.querySelector('dialog[open]'))
    Object.defineProperty(dom.navigator, 'onLine', { configurable: true, value: false })
    await act(() => {
      dom.dispatchEvent(new dom.Event('offline'))
    })
    const dialog = view.container.querySelector('dialog[open]')

    assert.match(dialog?.textContent ?? '', /Changes are not saved or queued/u)
    assert.equal(dialog?.querySelector('button[type="submit"]')?.getAttribute('disabled'), '')
  } finally {
    Reflect.deleteProperty(dom.navigator, 'onLine')
    await view.close()
  }
})
