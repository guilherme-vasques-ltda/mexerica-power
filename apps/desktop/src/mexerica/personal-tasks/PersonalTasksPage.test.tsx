import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { TaskScope } from './contract'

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

  const render = (next: TaskScope) =>
    act(() =>
      root.render(createElement(PersonalTasksPage, { scope: next, teamName: 'Sample team' })),
    )

  await render(scope)

  return {
    container,
    render,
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

const ready = { ok: true, value: { personalTasks: true, version: 1 } }
const empty = { ok: true, value: { lists: [], items: [], revision: 0 } }
const saved = {
  ok: true,
  value: {
    lists: [],
    items: [
      {
        id: 'synthetic-id',
        title: 'Saved private task',
        listId: 'inbox',
        priority: 'none',
        due: null,
      },
    ],
    revision: 1,
  },
}
const draft = 'Unsaved private title'
const button = (container: ReturnType<typeof dom.document.createElement>, label: string) => {
  const match = [...container.querySelectorAll('button')].find(
    (candidate) => candidate.textContent?.trim() === label,
  )

  assert.ok(match)

  return match
}
const focus = () => act(() => void dom.dispatchEvent(new dom.Event('focus')))

async function openEditor(container: ReturnType<typeof dom.document.createElement>) {
  await act(() => button(container, 'New task').click())
  const title = container.querySelector<HTMLInputElement>('dialog[open] input[name="title"]')

  assert.ok(title)

  return title
}

async function openDraft(container: ReturnType<typeof dom.document.createElement>) {
  const title = await openEditor(container)

  title.value = draft

  return title
}

test.each([
  ['capability', 503],
  ['snapshot', 408],
  ['snapshot', 429],
] as const)(
  'a transient focus refresh failure on %s (%i) retains the same draft but blocks writes until recovery',
  async (failure, status) => {
    let failed = false
    const calls: string[] = []
    const view = await mount(async (_, op) => {
      calls.push(op.kind)
      if (failed && op.kind === failure) return { ok: false, status }

      return op.kind === 'capability' ? ready : saved
    })

    try {
      await act(() => button(view.container, 'No date').click())
      const title = await openDraft(view.container)

      failed = true
      await focus()
      assert.match(view.container.textContent, /Saved private task/u)
      assert.match(view.container.textContent, /out of date/u)
      assert.equal(view.container.querySelector('dialog[open] input[name="title"]'), title)
      assert.equal(title.value, draft)
      assert.equal(button(view.container, 'Save').disabled, true)
      assert.ok(!calls.includes('apply'))

      failed = false
      await focus()
      assert.equal(title.value, draft)
      assert.equal(button(view.container, 'Save').disabled, false)
      assert.doesNotMatch(view.container.textContent, /out of date/u)
      assert.ok(!calls.includes('apply'))
    } finally {
      await view.close()
    }
  },
)

test.each([401, 403])('a known denial (%s) wipes the visible list and draft', async (status) => {
  let denied = false
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability') return ready

    return denied ? { ok: false, status } : saved
  })

  try {
    await act(() => button(view.container, 'No date').click())
    await openDraft(view.container)
    denied = true
    await focus()
    assert.match(view.container.textContent, /not available/u)
    assert.doesNotMatch(view.container.textContent, /Saved private task/u)
    assert.equal(view.container.querySelector('dialog'), null)
    denied = false
    await focus()
    assert.equal(view.container.querySelector('dialog'), null)
  } finally {
    await view.close()
  }
})

test.each(['server', 'userId', 'teamId'] as const)(
  'switching %s clears the view immediately and ignores the old scope response',
  async (change) => {
    const next = { ...scope, [change]: 'other-scope' }
    const past = Promise.withResolvers<unknown>()
    const incoming = Promise.withResolvers<unknown>()
    let delayed = false
    const view = await mount(async (owner, op) => {
      if (op.kind === 'capability') return ready
      if ((owner as TaskScope)[change] === next[change]) return incoming.promise

      return delayed ? past.promise : saved
    })

    try {
      await act(() => button(view.container, 'No date').click())
      await openDraft(view.container)
      delayed = true
      await focus()
      await view.render(next)
      assert.doesNotMatch(view.container.textContent, /Saved private task/u)
      assert.equal(view.container.querySelector('dialog'), null)
      await act(() => past.resolve(saved))
      assert.doesNotMatch(view.container.textContent, /Saved private task/u)
      await act(() => incoming.resolve(empty))
      const newTitle = await openEditor(view.container)

      assert.equal(newTitle.value, '')
    } finally {
      await view.close()
    }
  },
)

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
  const reconnect = Promise.withResolvers<typeof empty>()
  let offline = false
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability') return ready

    return offline ? reconnect.promise : empty
  })

  try {
    await openDraft(view.container)
    assert.ok(view.container.querySelector('dialog[open]'))
    offline = true
    Object.defineProperty(dom.navigator, 'onLine', { configurable: true, value: false })
    await act(() => {
      dom.dispatchEvent(new dom.Event('offline'))
    })
    const dialog = view.container.querySelector('dialog[open]')

    assert.match(dialog?.textContent ?? '', /Changes are not saved or queued/u)
    assert.equal(dialog?.querySelector('button[type="submit"]')?.getAttribute('disabled'), '')
    Reflect.deleteProperty(dom.navigator, 'onLine')
    await act(() => {
      dom.dispatchEvent(new dom.Event('online'))
    })
    assert.equal(button(view.container, 'Save').disabled, true)
    assert.equal(
      view.container.querySelector<HTMLInputElement>('dialog[open] input[name="title"]')?.value,
      draft,
    )
    await act(() => reconnect.resolve(empty))
    assert.equal(button(view.container, 'Save').disabled, false)
  } finally {
    Reflect.deleteProperty(dom.navigator, 'onLine')
    await view.close()
  }
})
