import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement, useState } from 'react'

import { PERSONAL_TASKS_PAGE } from '../personal-tasks/contract'
import { SHARED_TASKS_PAGE } from '../shared-tasks/contract'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  FormData: dom.FormData,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../shared-tasks/SharedTasksPage', () => ({
  SharedTasksPage: () => createElement('p', null, 'Shared page'),
}))
mock.module('../shared-tasks/useSharedTasks', () => ({
  useSharedTaskScope: () => ({}),
  useSharedTaskCapability: () => ({ data: { write: true } }),
}))

const { TasksHub } = await import('./TasksHub')
const { createRoot } = await import('react-dom/client')

async function mount() {
  const selected: string[] = []
  let writes = 0
  const item = {
    id: 'existing',
    title: 'Existing',
    rev: 1,
    listId: 'inbox',
    priority: 'none',
    due: null,
    completedAt: null,
  }

  Object.defineProperty(dom, 'api', {
    configurable: true,
    value: {
      apiUrlSync: () => 'test',
      mexericaPersonalTasks: async (_scope: unknown, { kind }: { kind: string }) => {
        if (kind === 'apply') {
          writes++

          return { ok: false, status: 400, code: 'invalid' }
        }

        return {
          ok: true,
          value:
            kind === 'capability'
              ? { personalTasks: true, version: 1 }
              : { lists: [], items: [item], revision: 1 },
        }
      },
    },
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  function Page({ teamId, userId }: { teamId: string; userId: string }) {
    const [active, setActive] = useState<string>(PERSONAL_TASKS_PAGE)

    return createElement(TasksHub, {
      teamId,
      userId,
      active,
      onSelect: (key: string) => {
        selected.push(key)
        setActive(key)
      },
    })
  }
  const render = (teamId = 'team', userId = 'user') =>
    act(() => root.render(createElement(Page, { teamId, userId })))

  await render()

  function button(label: string) {
    const found = [...container.querySelectorAll('button')].find(
      (el) =>
        el.getAttribute('aria-label') === label ||
        el.textContent?.trim() === label ||
        (el.closest('nav') && el.querySelector('span')?.textContent === label),
    )

    assert.ok(found, label)

    return found
  }
  const click = (label: string) =>
    act(() => {
      const el = button(label)

      el.focus()
      el.click()
    })
  const arrow = (key: string) =>
    act(() => {
      const mine = button('My tasks')

      mine.focus()
      mine.dispatchEvent(new dom.KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
    })
  const type = async (selector: string, text: string) => {
    const field = container.querySelector<HTMLInputElement | HTMLTextAreaElement>(selector)

    assert.ok(field)
    await act(() => {
      field.focus()
      const setter = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field), 'value')?.set

      setter?.call(field, text)
      field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
      field.setSelectionRange(1, 3)
    })

    return field
  }

  return {
    container,
    button,
    click,
    arrow,
    type,
    render,
    selected,
    writes: () => writes,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test.each(['click', 'ArrowRight', 'ArrowLeft'])(
  'protects a new task on %s and switches only once on discard',
  async (method) => {
    const page = await mount()

    try {
      await page.click('New task')
      const title = await page.type('input[name="title"]', 'Confirm delivery')
      const leave = () => (method === 'click' ? page.click('Shared tasks') : page.arrow(method))

      await leave()
      assert.deepEqual(page.selected, [])
      assert.ok(page.button('Keep editing').matches(':focus'))
      await page.click('Keep editing')
      assert.equal(title.value, 'Confirm delivery')
      assert.ok(title.matches(':focus'))
      assert.deepEqual([title.selectionStart, title.selectionEnd], [1, 3])
      await leave()
      await page.click('Discard changes')
      assert.ok(page.button('Shared tasks').matches(':focus'))
      assert.deepEqual(page.selected, [SHARED_TASKS_PAGE])
      assert.equal(page.container.querySelector('dialog'), null)
      await page.click('My tasks')
      await page.click('New task')
      assert.equal(page.container.querySelector<HTMLInputElement>('input[name="title"]')?.value, '')
      await page.click('Shared tasks')
      assert.deepEqual(page.selected, [SHARED_TASKS_PAGE, PERSONAL_TASKS_PAGE, SHARED_TASKS_PAGE])
      assert.equal(page.writes(), 0)
    } finally {
      await page.close()
    }
  },
)

test('a rejected edit keeps long notes and the typed date when switching tabs', async () => {
  const page = await mount()

  try {
    await page.click('No date')
    await page.click('Edit Existing')
    const date = await page.type('.personal-task-date input[type="text"]', '2028-03-14')
    const text = 'detail '.repeat(250)
    const notes = await page.type('textarea[name="notes"]', text)
    const before = date.value

    await act(() => {
      notes.form?.dispatchEvent(
        new dom.Event('submit', { bubbles: true, cancelable: true }) as never,
      )
    })
    assert.equal(page.writes(), 1)
    await page.arrow('ArrowRight')
    await page.click('Keep editing')
    assert.deepEqual(page.selected, [])
    assert.equal(notes.value, text)
    assert.equal(date.value, before)
    assert.ok(notes.matches(':focus'))
  } finally {
    await page.close()
  }
})

test.each(['team', 'user'])(
  'a pending switch never carries a draft into a different %s',
  async (change) => {
    const page = await mount()

    try {
      await page.click('New task')
      await page.type('input[name="title"]', 'Private')
      await page.click('Shared tasks')
      assert.ok(page.button('Keep editing'))
      await page.render(change === 'team' ? 'other' : 'team', change === 'user' ? 'other' : 'user')
      assert.equal(page.container.querySelector('dialog'), null)
      assert.deepEqual(page.selected, [])
      await page.click('New task')
      assert.equal(page.container.querySelector<HTMLInputElement>('input[name="title"]')?.value, '')
      await page.click('Shared tasks')
      assert.deepEqual(page.selected, [SHARED_TASKS_PAGE])
    } finally {
      await page.close()
    }
  },
)
