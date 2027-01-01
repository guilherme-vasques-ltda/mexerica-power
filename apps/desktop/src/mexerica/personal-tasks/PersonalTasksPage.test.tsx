import assert from 'node:assert/strict'

import { setSystemTime, test } from 'bun:test'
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
Object.defineProperty(globalThis, 'FormData', {
  configurable: true,
  writable: true,
  value: dom.FormData,
})

const { PersonalTasksPage } = await import('./PersonalTasksPage')
const { createRoot } = await import('react-dom/client')

const scope = { teamId: 'test-team', userId: 'test-user', server: 'test-server' }

async function mount(
  api: (scope: unknown, op: { kind: string }) => Promise<unknown>,
  taskId?: string,
) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  Object.defineProperty(dom, 'api', { configurable: true, value: { mexericaPersonalTasks: api } })
  const root = createRoot(container as unknown as HTMLElement)

  const render = (next: TaskScope) =>
    act(() =>
      root.render(
        createElement(PersonalTasksPage, { scope: next, teamName: 'Sample team', taskId }),
      ),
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
    (candidate) =>
      candidate.textContent?.trim() === label ||
      (candidate.closest('nav') && candidate.querySelector('span')?.textContent === label),
  )

  assert.ok(match)

  return match
}
const focus = () => act(() => void dom.dispatchEvent(new dom.Event('focus')))

test('opens the linked task by ID even after it is renamed and completed', async () => {
  const item = {
    ...saved.value.items[0],
    rev: 3,
    title: 'Renamed private task',
    completedAt: '2026-12-20T12:00:00.000Z',
  }
  const view = await mount(
    async (_, op) =>
      op.kind === 'capability' ? ready : { ...saved, value: { ...saved.value, items: [item] } },
    item.id,
  )

  try {
    assert.equal(
      view.container.querySelector<HTMLInputElement>('input[name="title"]')?.value,
      item.title,
    )
    assert.ok(button(view.container, 'Reopen'))
  } finally {
    await view.close()
  }
})

test('starts a private completion notice from the editor and can open or dismiss it', async () => {
  const id = 'synthetic-id'
  const item = { ...saved.value.items[0], rev: 1, completedAt: null as string | null }
  const requests: unknown[] = []
  let watched = false
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability')
      return { ...ready, value: { ...ready.value, features: ['completionNotices'] } }
    if (op.kind === 'apply') {
      const body = (op as { operation?: { enabled: boolean } }).operation

      assert.ok(body)
      requests.push(body)
      watched = body.enabled
    }

    return {
      ok: true,
      value: {
        ...saved.value,
        items: [{ ...item }],
        completionNotices: watched
          ? [{ taskId: id, ...(item.completedAt ? { completedAt: item.completedAt } : {}) }]
          : [],
      },
    }
  })

  try {
    await act(() => button(view.container, 'No date').click())
    const edit = view.container.querySelector<HTMLButtonElement>(
      '[aria-label="Edit Saved private task"]',
    )

    assert.ok(edit)
    await act(() => edit.click())
    const check = view.container.querySelector<HTMLButtonElement>(
      '[aria-label="Notify me when this task is done"]',
    )

    assert.ok(check)
    assert.equal(check.getAttribute('aria-checked'), 'false')
    await act(() => check.click())
    assert.equal(check.getAttribute('aria-checked'), 'true')
    assert.equal(requests.length, 1)
    assert.deepEqual(
      (({ opId: _opId, ...operation }) => operation)(requests[0] as { opId: string }),
      { id, baseRev: 1, kind: 'item.completion_notice', enabled: true },
    )
    const close = async () => {
      const control = view.container.querySelector<HTMLButtonElement>('button[aria-label="Close"]')

      assert.ok(control)
      await act(() => control.click())
    }

    await close()
    item.completedAt = '2026-12-29T12:00:00Z'
    item.rev = 3
    await focus()
    assert.match(view.container.textContent, /Task completed · Saved private task/u)
    await act(() => button(view.container, 'Open').click())
    assert.equal(
      view.container.querySelector<HTMLInputElement>('input[name="title"]')?.value,
      item.title,
    )
    await close()
    await act(() => button(view.container, 'Dismiss').click())
    assert.equal(requests.length, 2)
    assert.doesNotMatch(view.container.textContent, /Task completed · Saved private task/u)
  } finally {
    await view.close()
  }
})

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

type Applied = { kind: string; fields?: Record<string, unknown>; [key: string]: unknown }

async function mountWith(capability: object, items: object[] = [], lists: object[] = []) {
  const applied: Applied[] = []
  let revision = 0
  const state = { lists, items: [...items] }
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability') return { ok: true, value: capability }
    if (op.kind === 'apply') {
      const operation = (op as unknown as { operation: Applied }).operation

      applied.push(operation)
      revision += 1
      if (operation.kind === 'item.create')
        state.items.push({
          ...operation.fields,
          id: operation.id,
          rev: revision,
          completedAt: null,
        })

      return { ok: true, value: { revision } }
    }

    return { ok: true, value: { ...state, revision } }
  })

  return { view, applied }
}

const v2 = { personalTasks: true, version: 1, features: ['details', 'repeat', 'archive'] }
const today = () =>
  new Intl.DateTimeFormat('en-CA', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
  }).format(new Date())

async function typeInto(input: HTMLInputElement, value: string) {
  await act(() => {
    const setter = Object.getOwnPropertyDescriptor(
      Object.getPrototypeOf(input) as object,
      'value',
    )?.set

    setter?.call(input, value)
    input.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
  })
}

test('a quick task without a date in its text is only its title, saved in the Inbox with no date even from Today', async () => {
  const { view, applied } = await mountWith(v2)

  try {
    const input = view.container.querySelector<HTMLInputElement>('input[aria-label="Add a task"]')

    assert.ok(input)
    await typeInto(input, 'Comprar pão fictício')
    await act(async () => {
      input.form?.dispatchEvent(
        new dom.Event('submit', { bubbles: true, cancelable: true }) as never,
      )
    })
    assert.equal(applied.length, 1)
    assert.equal(applied[0]?.kind, 'item.create')
    assert.deepEqual(applied[0]?.fields, {
      title: 'Comprar pão fictício',
      listId: 'inbox',
      priority: 'none',
      due: null,
    })
    assert.match(view.container.textContent, /Saved in Inbox/u)
    assert.doesNotMatch(view.container.textContent, /Comprar pão fictício/u)
    await act(() => button(view.container, 'All').click())
    assert.match(view.container.textContent, /Comprar pão fictício/u)
  } finally {
    await view.close()
  }
})

const quickInput = (container: ReturnType<typeof dom.document.createElement>) => {
  const input = container.querySelector<HTMLInputElement>('input[aria-label="Add a task"]')

  assert.ok(input)

  return input
}
const pressEnter = (input: HTMLInputElement) =>
  act(async () => {
    input.form?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
  })
const tag = (container: ReturnType<typeof dom.document.createElement>) =>
  container.querySelector('.personal-task-quick-date [role="status"]')?.textContent ?? ''
const removeDate = (container: ReturnType<typeof dom.document.createElement>) =>
  container.querySelector<HTMLButtonElement>('button[aria-label="Remove date"]')
const dayAfter = (days: number) => {
  const date = new Date(`${today()}T00:00:00Z`)

  date.setUTCDate(date.getUTCDate() + days)

  return date.toISOString().slice(0, 10)
}

test('a quick task shows the date it read and saves the title, day and hour', async () => {
  const { view, applied } = await mountWith(v2)

  try {
    const input = quickInput(view.container)

    await typeInto(input, 'Call the sample office')
    assert.equal(tag(view.container), '')
    assert.equal(removeDate(view.container), null)
    await typeInto(input, 'Call the sample office tomorrow at 3pm')
    assert.match(tag(view.container), /^Date: .*(3:00|15:00)/u)
    await pressEnter(input)
    assert.deepEqual(applied[0]?.fields, {
      title: 'Call the sample office',
      listId: 'inbox',
      priority: 'none',
      due: {
        date: dayAfter(1),
        time: '15:00',
        zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
      },
    })
    assert.match(view.container.textContent, /Saved in Inbox/u)
    assert.equal(input.value, '')
    assert.equal(tag(view.container), '')
  } finally {
    await view.close()
  }
})

test('removing the date keeps the whole text, and another date brings the tag back', async () => {
  const { view, applied } = await mountWith(v2)

  try {
    const input = quickInput(view.container)

    await typeInto(input, 'Sample party tomorrow')
    await act(() => removeDate(view.container)?.click())
    assert.equal(tag(view.container), '')
    assert.equal(input.value, 'Sample party tomorrow')
    assert.equal(dom.document.activeElement, input as never)
    await typeInto(input, 'The sample party tomorrow')
    assert.equal(tag(view.container), '')
    await typeInto(input, 'The sample party today')
    assert.match(tag(view.container), /^Date: /u)
    await typeInto(input, 'The sample party tomorrow')
    assert.equal(tag(view.container), '')
    await pressEnter(input)
    assert.equal(applied[0]?.fields?.title, 'The sample party tomorrow')
    assert.equal(applied[0]?.fields?.due, null)
    await typeInto(input, 'Another one tomorrow')
    assert.match(tag(view.container), /^Date: /u)
  } finally {
    await view.close()
  }
})

test('a refused quick task keeps its text and date, and a second Enter while saving is ignored', async () => {
  const answer = Promise.withResolvers<unknown>()
  let writes = 0
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability') return ready
    if (op.kind === 'snapshot') return empty
    writes += 1

    return answer.promise
  })

  try {
    const input = quickInput(view.container)

    await typeInto(input, 'Sample call tomorrow 2:30 am')
    await pressEnter(input)
    await pressEnter(input)
    assert.equal(writes, 1)
    await act(() =>
      answer.resolve({
        ok: false,
        status: 400,
        code: 'personal_tasks_clock',
        offsets: ['-03:00', '-02:00'],
      }),
    )
    assert.match(view.container.querySelector('[role="alert"]')?.textContent ?? '', /twice/u)
    assert.equal(input.value, 'Sample call tomorrow 2:30 am')
    assert.match(tag(view.container), /2:30/u)
  } finally {
    await view.close()
  }
})

test('retrying an unconfirmed quick task clears the field, so it is not added again', async () => {
  let down = true
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability') return ready
    if (op.kind === 'snapshot') return empty

    return down ? { ok: false, status: 503 } : { ok: true, value: { revision: 1 } }
  })

  try {
    const input = quickInput(view.container)

    await typeInto(input, 'Sample call tomorrow')
    await pressEnter(input)
    assert.equal(input.value, 'Sample call tomorrow')
    down = false
    await focus()
    await act(() => button(view.container, 'Retry same change').click())
    assert.equal(input.value, '')
    assert.match(view.container.textContent, /Saved in Inbox/u)
  } finally {
    await view.close()
  }
})

async function tickable(answersList: boolean) {
  const calls: string[] = []
  const open: { completedAt: string | null } = { ...saved.value.items[0], completedAt: null }
  const list = { lists: [], items: [open], revision: 1 }
  let gate: Promise<unknown> = Promise.resolve()
  const view = await mount(async (_, op) => {
    calls.push(op.kind)
    if (op.kind === 'capability') return ready
    if (op.kind === 'apply') {
      await gate
      list.items = list.items.map((item) => ({ ...item, completedAt: '2026-12-16T16:00:00Z' }))
      list.revision += 1
      const { revision } = list

      return {
        ok: true,
        value: { revision, ...(answersList ? { snapshot: structuredClone(list) } : {}) },
      }
    }

    return { ok: true, value: structuredClone(list) }
  })
  const row = () =>
    view.container.querySelector<HTMLButtonElement>('[aria-label="Complete Saved private task"]')

  await act(() => button(view.container, 'No date').click())
  assert.ok(row())
  calls.length = 0

  return {
    view,
    calls,
    row,
    hold: () => {
      const held = Promise.withResolvers<unknown>()

      gate = held.promise

      return held
    },
    tick: () => act(() => row()?.click()),
  }
}

test.each([
  ['shows the list the write answered with, without reading it again', true, ['apply']],
  [
    'reads the list again from a server that answers only the revision',
    false,
    ['apply', 'snapshot'],
  ],
] as const)('ticking a task %s', async (_name, answersList, expected) => {
  const { view, calls, row, tick } = await tickable(answersList)

  try {
    await tick()
    assert.deepEqual(calls, expected)
    assert.equal(row(), null)
    assert.equal(button(view.container, 'New task').disabled, false)
  } finally {
    await view.close()
  }
})

test('a connection that drops and returns during a write still reads the list again', async () => {
  const { view, calls, row, hold, tick } = await tickable(true)
  const held = hold()

  try {
    await tick()
    Object.defineProperty(dom.navigator, 'onLine', { configurable: true, value: false })
    await act(() => void dom.dispatchEvent(new dom.Event('offline')))
    Reflect.deleteProperty(dom.navigator, 'onLine')
    await act(() => void dom.dispatchEvent(new dom.Event('online')))
    calls.length = 0
    await act(() => held.resolve(null))
    assert.deepEqual(calls, ['snapshot'])
    assert.equal(row(), null)
    assert.doesNotMatch(view.container.textContent, /out of date/u)
  } finally {
    Reflect.deleteProperty(dom.navigator, 'onLine')
    await view.close()
  }
})

/** Every task ticked by clicks at these moments (ms), at `y`, while the server answers at once. */
async function ticks(clicks: readonly { at: number; detail: number; y?: number }[]) {
  const done: string[] = []
  const list = {
    lists: [],
    items: ['a', 'b', 'c', 'd'].map((id) => ({
      ...saved.value.items[0],
      id,
      title: id,
      completedAt: null as string | null,
    })),
    revision: 1,
  }
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability') return ready
    if (op.kind === 'apply') {
      const { id } = (op as unknown as { operation: { id: string } }).operation

      done.push(id)
      list.items = list.items.map((item) =>
        item.id === id ? { ...item, completedAt: '2026-12-16T16:00:00Z' } : item,
      )
      list.revision += 1

      return { ok: true, value: { revision: list.revision, snapshot: structuredClone(list) } }
    }

    return { ok: true, value: structuredClone(list) }
  })

  try {
    await act(() => button(view.container, 'No date').click())
    for (const { at, detail, y = 100 } of clicks) {
      // The task under the pointer: rows are 50 px high, the first one around 100.
      const row = view.container.querySelectorAll('[aria-label^="Complete "]')[
        Math.round((y - 100) / 50)
      ]
      const click = new dom.MouseEvent('click', { bubbles: true, detail, clientY: y })

      Object.defineProperty(click, 'timeStamp', { value: 1000 + at })
      assert.ok(row)
      await act(() => void row.dispatchEvent(click))
    }

    return done.join('')
  } finally {
    await view.close()
  }
}

test('one double click ticks one task, never the one that takes its place', async () => {
  assert.equal(
    await ticks([
      { at: 0, detail: 1 },
      { at: 180, detail: 2, y: 103 },
    ]),
    'a',
  )
  assert.equal(
    await ticks([
      { at: 0, detail: 1 },
      { at: 150, detail: 2 },
      { at: 300, detail: 3 },
    ]),
    'a',
  )
  assert.equal(
    await ticks([
      { at: 0, detail: 1 },
      { at: 490, detail: 2 },
    ]),
    'a',
  )
})

test('ticking different tasks in a row is never held back', async () => {
  // In other places, by mouse or touch, as fast as the page takes them.
  assert.equal(
    await ticks([
      { at: 0, detail: 1 },
      { at: 90, detail: 1, y: 150 },
      { at: 180, detail: 1 },
    ]),
    'acb',
  )
  // In one place, one task after the other: detail keeps counting.
  assert.equal(
    await ticks([
      { at: 0, detail: 1 },
      { at: 500, detail: 2 },
      { at: 1000, detail: 3 },
    ]),
    'abc',
  )
  // By keyboard or an assistive tool.
  assert.equal(
    await ticks([
      { at: 0, detail: 0, y: 100 },
      { at: 90, detail: 0, y: 100 },
    ]),
    'ab',
  )
  // The first of two quick clicks met a page still saving, so the second is the one that counts.
  assert.equal(
    await ticks([
      { at: 0, detail: 1 },
      { at: 300, detail: 2, y: 150 },
    ]),
    'ac',
  )
})

test('the side detail sends type, area and repeat only to a server that offers them', async () => {
  for (const [capability, expectDetails] of [
    [v2, true],
    [ready.value, false],
  ] as const) {
    const { view, applied } = await mountWith(capability)

    try {
      const title = await openEditor(view.container)
      const detail = view.container.querySelector('dialog[open]')

      assert.ok(detail?.classList.contains('personal-task-detail'))
      assert.equal(Boolean(detail?.querySelector('input[name="type"]')), expectDetails)
      await typeInto(title, 'Consulta fictícia')
      if (expectDetails) {
        detail?.querySelector<HTMLInputElement>('input[name="type"][value="appointment"]')?.click()
        detail?.querySelector<HTMLInputElement>('input[name="area"][value="work"]')?.click()
      }
      await act(() => {
        detail
          ?.querySelector('form')
          ?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
      })
      const fields = applied[0]?.fields ?? {}

      assert.equal(fields.title, 'Consulta fictícia')
      assert.deepEqual(fields.due, { date: today() })
      if (expectDetails) {
        assert.equal(fields.type, 'appointment')
        assert.equal(fields.area, 'work')
        assert.equal(fields.repeat, null)
      } else {
        assert.ok(!('type' in fields) && !('area' in fields) && !('repeat' in fields))
      }
    } finally {
      await view.close()
    }
  }
})

test('closing an edited detail asks before discarding the draft', async () => {
  const { view, applied } = await mountWith(v2, [
    {
      id: 'task-1',
      rev: 1,
      title: 'Tarefa fictícia',
      listId: 'inbox',
      priority: 'high',
      due: null,
      completedAt: null,
    },
  ])

  try {
    await act(() => button(view.container, 'All').click())
    await act(() =>
      view.container
        .querySelector<HTMLButtonElement>('button[aria-label="Edit Tarefa fictícia"]')
        ?.click(),
    )
    const detail = view.container.querySelector('dialog[open]')

    assert.match(detail?.textContent ?? '', /Task details/u)
    const title = detail?.querySelector<HTMLInputElement>('input[name="title"]')

    assert.ok(title)
    await typeInto(title, 'Mudou')
    await act(() => detail?.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click())
    assert.match(view.container.textContent, /Discard the unsaved changes/u)
    assert.equal(title.value, 'Mudou')
    await act(() => button(view.container, 'Keep editing').click())
    assert.equal(
      view.container.querySelector<HTMLInputElement>('dialog[open] input[name="title"]')?.value,
      'Mudou',
    )
    await act(() => detail?.querySelector<HTMLButtonElement>('button[aria-label="Close"]')?.click())
    await act(() => button(view.container, 'Discard changes').click())
    assert.equal(view.container.querySelector('dialog[open]'), null)
    assert.equal(applied.length, 0)
  } finally {
    await view.close()
  }
})

test('complete and archive from the detail, then find the task under Archived', async () => {
  const { view, applied } = await mountWith(v2, [
    {
      id: 'task-2',
      rev: 1,
      title: 'Guardar recibo fictício',
      listId: 'inbox',
      priority: 'none',
      due: null,
      completedAt: null,
    },
  ])

  try {
    await act(() => button(view.container, 'All').click())
    await act(() =>
      view.container
        .querySelector<HTMLButtonElement>('button[aria-label="Edit Guardar recibo fictício"]')
        ?.click(),
    )
    await act(() => button(view.container, 'Archive').click())
    assert.deepEqual(
      applied.map(({ kind }) => kind),
      ['item.archive'],
    )
    assert.ok(button(view.container, 'Archived'))
  } finally {
    await view.close()
  }
})

test('editing other fields of a repeating task keeps its frequency and interval', async () => {
  const { view, applied } = await mountWith(v2, [
    {
      id: 'series-1',
      rev: 3,
      title: 'Pagar aluguel fictício',
      listId: 'inbox',
      priority: 'none',
      due: { date: '2027-02-28' },
      repeat: { every: 'month', interval: 2, day: 31 },
      completedAt: null,
    },
  ])

  try {
    await act(() => button(view.container, 'All').click())
    await act(() =>
      view.container
        .querySelector<HTMLButtonElement>('button[aria-label="Edit Pagar aluguel fictício"]')
        ?.click(),
    )
    const detail = view.container.querySelector('dialog[open]')
    const notes = detail?.querySelector<HTMLTextAreaElement>('textarea[name="notes"]')

    assert.ok(notes)
    notes.value = 'Só a nota'
    await act(() => {
      detail
        ?.querySelector('form')
        ?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
    })
    const fields = applied[0]?.fields ?? {}

    assert.equal(applied[0]?.kind, 'item.edit')
    assert.deepEqual(fields.due, { date: '2027-02-28' })
    assert.deepEqual(fields.repeat, { every: 'month', interval: 2 })
    assert.equal(fields.notes, 'Só a nota')
  } finally {
    await view.close()
  }
})

const submitDetail = (detail: Element | null) =>
  act(() => {
    detail
      ?.querySelector('form')
      ?.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
  })
const field = (detail: Element | null, label: string) => {
  const input = detail?.querySelector<HTMLInputElement>(`input[type="text"][aria-label="${label}"]`)

  assert.ok(input, label)

  return input
}
const blur = (input: HTMLInputElement) =>
  act(() => void input.dispatchEvent(new dom.Event('focusout', { bubbles: true }) as never))
const series = {
  id: 'series-2',
  rev: 2,
  title: 'Regar plantas fictícias',
  listId: 'inbox',
  priority: 'none',
  due: {
    date: '2027-03-10',
    time: '16:30',
    zone: 'America/Sao_Paulo',
    offset: '-03:00',
    instant: '2027-03-10T19:30:00Z',
  },
  repeat: { every: 'week', interval: 1, until: '2027-12-31' },
  completedAt: null,
}

async function openSaved(container: ReturnType<typeof dom.document.createElement>, title: string) {
  await act(() => button(container, 'All').click())
  await act(() =>
    container.querySelector<HTMLButtonElement>(`button[aria-label="Edit ${title}"]`)?.click(),
  )

  return container.querySelector('dialog[open]')
}

test('the deadline is typed and shown in the app language and saved as civil date and time', async () => {
  const { view, applied } = await mountWith(v2, [series])

  try {
    const detail = await openSaved(view.container, series.title)
    const date = field(detail, 'Date (optional)')
    const time = field(detail, 'Time (optional)')

    assert.equal(date.value, '03/10/2027')
    assert.equal(time.value, '16:30')
    assert.equal(field(detail, 'Ends on (optional)').value, '12/31/2027')
    assert.match(detail?.textContent ?? '', /Time zone: America\/Sao_Paulo/u)
    await typeInto(date, '3/12/27')
    await blur(date)
    assert.equal(date.value, '03/12/2027')
    await typeInto(time, '9h15')
    await blur(time)
    assert.equal(time.value, '09:15')
    await submitDetail(detail)
    assert.deepEqual(applied[0]?.fields?.due, {
      date: '2027-03-12',
      time: '09:15',
      zone: 'America/Sao_Paulo',
    })
    assert.deepEqual(applied[0]?.fields?.repeat, {
      every: 'week',
      interval: 1,
      until: '2027-12-31',
    })
  } finally {
    await view.close()
  }
})

test('an unreadable date is flagged, keeps the saved one and the typed text', async () => {
  const { view, applied } = await mountWith(v2, [series])

  try {
    const detail = await openSaved(view.container, series.title)
    const date = field(detail, 'Date (optional)')

    await typeInto(date, '02/31/2027')
    await blur(date)
    assert.equal(date.value, '02/31/2027')
    assert.equal(date.getAttribute('aria-invalid'), 'true')
    assert.equal(applied.length, 0)
    await typeInto(date, '02/28/2027')
    assert.equal(date.getAttribute('aria-invalid'), null)
    await submitDetail(detail)
    assert.equal((applied[0]?.fields?.due as { date: string }).date, '2027-02-28')
  } finally {
    await view.close()
  }
})

test('repeat appears only with a date, and removing the date clears time and repeat', async () => {
  const { view, applied } = await mountWith(v2, [series])

  try {
    const detail = await openSaved(view.container, series.title)
    const labels = () =>
      [...(detail?.querySelectorAll('.personal-task-property > span') ?? [])].map((label) =>
        label.textContent.trim(),
      )

    assert.ok(labels().includes('Repeat'))
    await act(() => button(view.container, 'Tomorrow').click())
    assert.notEqual(field(detail, 'Date (optional)').value, '03/10/2027')
    await act(() => button(view.container, 'Remove date').click())
    assert.equal(field(detail, 'Date (optional)').value, '')
    assert.equal(field(detail, 'Time (optional)').disabled, true)
    assert.ok(!labels().includes('Repeat'))
    await submitDetail(detail)
    assert.equal(applied[0]?.fields?.due, null)
    assert.equal(applied[0]?.fields?.repeat, null)
  } finally {
    await view.close()
  }
})

test('delete and archive stay apart from save and complete, and delete still asks first', async () => {
  const { view, applied } = await mountWith(v2, [series])

  try {
    const detail = await openSaved(view.container, series.title)
    const names = (selector: string) =>
      [...(detail?.querySelectorAll(`${selector} button`) ?? [])].map((entry) =>
        entry.textContent.trim(),
      )

    assert.deepEqual(names('footer'), ['Mark as done', 'Save'])
    assert.deepEqual(names('.personal-task-aside'), ['Archive', 'Delete task'])
    assert.match(detail?.textContent ?? '', /Created by you/u)
    await act(() => button(view.container, 'Delete task').click())
    assert.match(view.container.textContent, /This cannot be undone/u)
    assert.equal(applied.length, 0)
  } finally {
    await view.close()
  }
})

test('reserves time for a task without leaving the editor, and only where the server offers it', async () => {
  const sent: Record<string, unknown>[] = []
  const blocks: Record<string, unknown>[] = []
  let offered = true
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability')
      return {
        ok: true,
        value: { ...ready.value, features: offered ? ['details', 'blocks'] : ['details'] },
      }
    if (op.kind === 'snapshot') return { ok: true, value: { ...saved.value, blocks: [...blocks] } }
    const { operation } = op as unknown as { operation: Record<string, unknown> }

    sent.push(operation)
    if (operation.kind === 'block.create')
      blocks.push({
        ...(operation.start as object),
        id: operation.id,
        rev: 2,
        taskId: operation.taskId,
        instant: '2026-12-18T13:00:00.000Z',
        minutes: operation.minutes,
        status: 'open',
      })
    else blocks.length = 0

    return { ok: true, value: { revision: 2 } }
  })
  const edit = async () => {
    await act(() => button(view.container, 'No date').click())
    const row = view.container.querySelector<HTMLButtonElement>(
      '[aria-label="Edit Saved private task"]',
    )

    assert.ok(row)
    await act(() => row.click())
  }

  try {
    await edit()
    const title = view.container.querySelector<HTMLInputElement>('input[name="title"]')

    assert.ok(title)
    title.value = draft
    await act(() => button(view.container, 'Reserve time').click())
    await act(() => button(view.container, 'Reserve time').click())
    assert.equal(sent[0]?.kind, 'block.create')
    assert.equal(sent[0].taskId, 'synthetic-id')
    assert.equal(sent[0].minutes, 60)
    assert.equal(
      view.container.querySelector<HTMLInputElement>('input[name="title"]')?.value,
      draft,
    )

    const remove = view.container.querySelector<HTMLButtonElement>(
      '[aria-label="Remove reserved time"]',
    )

    assert.ok(remove)
    await act(() => remove.click())
    assert.deepEqual([sent[1]?.kind, sent[1]?.baseRev], ['block.delete', 2])
    assert.equal(view.container.querySelector('[aria-label="Remove reserved time"]'), null)

    offered = false
    await focus()
    assert.doesNotMatch(view.container.textContent, /Reserve time/u)
  } finally {
    await view.close()
  }
})

test('Today shows time reserved today with the deadline, and drops it with the last reservation', async () => {
  setSystemTime(new Date(2026, 11, 16, 9, 0))
  const zone = Intl.DateTimeFormat().resolvedOptions().timeZone
  const task = (id: string, date: string) => ({
    id,
    rev: 1,
    title: id,
    listId: 'inbox',
    priority: 'none',
    due: { date },
    completedAt: null,
  })
  const block = (id: string, taskId: string, hour: number) => ({
    id,
    rev: 2,
    taskId,
    zone,
    instant: new Date(2026, 11, 16, hour).toISOString(),
    minutes: 60,
    status: 'open',
  })
  let blocks: ReturnType<typeof block>[] | undefined = [
    block('b2', 'Friday task', 16),
    block('b1', 'Friday task', 14),
    block('b3', 'Due task', 11),
  ]
  const items = [task('Friday task', '2026-12-18'), task('Due task', '2026-12-16')]
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability')
      return { ok: true, value: { ...ready.value, features: ['blocks'] } }
    if (op.kind === 'snapshot')
      return {
        ok: true,
        value: {
          lists: [],
          revision: 1,
          items: structuredClone(items),
          ...(blocks && { blocks: [...blocks] }),
        },
      }
    const { operation } = op as unknown as { operation: { kind: string; id: string } }

    if (operation.kind === 'block.delete')
      blocks = blocks?.filter((entry) => entry.id !== operation.id)
    else
      items.find((entry) => entry.id === operation.id)!.completedAt =
        operation.kind === 'item.complete' ? new Date().toISOString() : null

    return { ok: true, value: { revision: 2 } }
  })
  const rows = () =>
    [...view.container.querySelectorAll('.personal-task-row')].map((row) => row.textContent)
  const count = () => button(view.container, 'Today').querySelector('small')?.textContent
  const times = (title: string) =>
    [
      ...view.container
        .querySelector(`[aria-label="Edit ${title}"]`)!
        .closest('li')!
        .querySelectorAll('.personal-task-row-reserved time'),
    ].map((time) => time.textContent)

  try {
    assert.equal(rows().length, 2)
    assert.equal(count(), '2')
    assert.match(view.container.textContent, /Reserved time 1/u)
    assert.deepEqual(times('Friday task'), ['14:00–15:00', '16:00–17:00'])
    assert.deepEqual(times('Due task'), ['11:00–12:00'])
    assert.match(rows().join(' '), /Dec 18/u)
    assert.match(view.container.textContent, /Due today: 0 of 1 done/u)
    assert.equal(
      view.container.querySelector('progress')?.getAttribute('aria-label'),
      'Progress of what is due today',
    )

    const press = (label: string) =>
      act(() => view.container.querySelector<HTMLButtonElement>(`[aria-label="${label}"]`)!.click())

    await press('Complete Friday task')
    assert.equal(count(), '1')
    assert.doesNotMatch(view.container.textContent, /Friday task/u)
    await act(() => button(view.container, 'Completed').click())
    await press('Reopen Friday task')
    await act(() => button(view.container, 'Today').click())
    assert.equal(count(), '2')

    const search = view.container.querySelector<HTMLInputElement>('input[type="search"]')!
    const type = (value: string) =>
      act(() => {
        Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!.call(
          search,
          value,
        )
        search.dispatchEvent(new dom.Event('input', { bubbles: true }) as unknown as Event)
      })

    await type('Due')
    assert.equal(rows().length, 1)
    assert.equal(count(), '2')
    await type('')

    await press('Edit Friday task')
    await press('Remove reserved time')
    await press('Remove reserved time')
    assert.equal(rows().length, 1)
    assert.equal(count(), '1')

    // A server that predates reserved time sends no blocks.
    blocks = undefined
    await focus()
    assert.equal(rows().length, 1)
    assert.equal(view.container.querySelector('.personal-task-row-reserved'), null)
  } finally {
    await view.close()
    setSystemTime()
  }
})

/** Tasks that count every read of what a row shows and of what sorts it into a group. */
function countedTasks(count: number) {
  const reads = { title: 0, due: 0 }
  const items = Array.from({ length: count }, (_, index) => ({
    id: `counted-${String(index)}`,
    rev: 1,
    listId: 'inbox',
    priority: 'none',
    completedAt: index % 4 ? null : new Date().toISOString(),
    get title() {
      reads.title += 1

      return `Sample task ${String(index)}`
    },
    get due() {
      reads.due += 1

      return { date: today() }
    },
  }))

  return { reads, items }
}

test('typing a quick task does not render, sort or count the tasks again', async () => {
  const { reads, items } = countedTasks(20)
  const { view } = await mountWith(v2, items)

  try {
    const input = quickInput(view.container)

    assert.equal(view.container.querySelectorAll('.personal-task-row').length, 20)
    assert.match(view.container.textContent, /Due today: 5 of 20 done/u)
    reads.title = 0
    reads.due = 0
    for (const text of ['C', 'Ca', 'Call tomorrow']) await typeInto(input, text)
    assert.match(tag(view.container), /^Date: /u)
    assert.deepEqual(reads, { title: 0, due: 0 })
  } finally {
    await view.close()
  }
})

test('a sync builds no more date formatters for many tasks than for one', async () => {
  const Real = Intl.DateTimeFormat
  const built = async (count: number) => {
    const items = Array.from({ length: count }, (_, index) => ({
      ...series,
      id: `timed-${String(index)}`,
      completedAt: index % 2 ? new Date().toISOString() : null,
    }))
    // A fresh copy on every read, as an answer from the server is.
    const view = await mount(async (_, op) =>
      op.kind === 'capability'
        ? ready
        : { ok: true, value: structuredClone({ lists: [], items, revision: 1 }) },
    )
    let formatters = 0

    try {
      await act(() => button(view.container, 'All').click())
      Object.defineProperty(Intl, 'DateTimeFormat', {
        configurable: true,
        writable: true,
        value: new Proxy(Real, {
          construct: (target, args) => {
            formatters += 1

            return Reflect.construct(target, args) as Intl.DateTimeFormat
          },
          apply: (target, self, args) => {
            formatters += 1

            return Reflect.apply(target, self, args) as Intl.DateTimeFormat
          },
        }),
      })
      await focus()

      return formatters
    } finally {
      Object.defineProperty(Intl, 'DateTimeFormat', {
        configurable: true,
        writable: true,
        value: Real,
      })
      await view.close()
    }
  }

  assert.equal(await built(40), await built(1))
})

const rowButton = (container: ReturnType<typeof dom.document.createElement>, label: string) => {
  const match = container.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)

  assert.ok(match, label)

  return match
}

test('a change from another device arrives while typing, and the rows act on it', async () => {
  const task = { ...saved.value.items[0], rev: 1, due: { date: today() }, completedAt: null }
  const applied: Applied[] = []
  let items: object[] = [task]
  let lists: object[] = []
  const view = await mount(async (_, op) => {
    if (op.kind === 'capability') return ready
    if (op.kind === 'snapshot') return { ok: true, value: { lists, items, revision: 1 } }
    applied.push((op as unknown as { operation: Applied }).operation)

    return { ok: true, value: { revision: 9 } }
  })

  try {
    const input = quickInput(view.container)

    await typeInto(input, 'Half a sen')
    items = [{ ...task, rev: 7, title: 'Renamed elsewhere', listId: 'list-1' }]
    lists = [{ id: 'list-1', rev: 1, name: 'Sample errands' }]
    await focus()
    assert.equal(quickInput(view.container), input)
    assert.equal(input.value, 'Half a sen')
    await typeInto(input, 'Half a sentence')
    assert.match(rowButton(view.container, 'Edit Renamed elsewhere').textContent, /Sample errands/u)
    await act(() => rowButton(view.container, 'Complete Renamed elsewhere').click())
    assert.deepEqual(
      [applied[0]?.kind, applied[0]?.id, applied[0]?.baseRev],
      ['item.complete', 'synthetic-id', 7],
    )
    assert.equal(input.value, 'Half a sentence')
    await act(() => rowButton(view.container, 'Edit Renamed elsewhere').click())
    assert.equal(
      view.container.querySelector<HTMLInputElement>('dialog[open] input[name="title"]')?.value,
      'Renamed elsewhere',
    )
  } finally {
    await view.close()
  }
})

test('the first key after midnight moves the tasks to their new day', async () => {
  setSystemTime(new Date(2027, 2, 9, 23, 59, 50))
  const { view } = await mountWith(v2, [
    { ...series, id: 'late', title: 'Due on the ninth', due: { date: '2027-03-09' } },
    { ...series, id: 'next', title: 'Due on the tenth', due: { date: '2027-03-10' } },
  ])
  const groups = () =>
    [...view.container.querySelectorAll('.personal-task-group')].map((group) => [
      group.querySelector('h2')?.textContent.trim(),
      ...[...group.querySelectorAll('.personal-task-row-title > span')].map(
        (title) => title.textContent,
      ),
    ])

  try {
    const input = quickInput(view.container)

    await typeInto(input, 'a')
    assert.deepEqual(groups(), [['When there is time 1', 'Due on the ninth']])
    setSystemTime(new Date(2027, 2, 10, 0, 0, 10))
    await typeInto(input, 'ab')
    assert.deepEqual(groups(), [
      ['Overdue 1', 'Due on the ninth'],
      ['When there is time 1', 'Due on the tenth'],
    ])
  } finally {
    setSystemTime()
    await view.close()
  }
})

/** A server that answers each write by hand: the writes it got, and what it holds. */
async function mountHeld(items: object[] = [], capability: object = ready.value) {
  const answers: ((reply: unknown) => void)[] = []
  const sent: { owner: TaskScope; operation: Applied }[] = []
  const reads: string[] = []
  const state = {
    denied: 0,
    down: 0,
    lost: false,
    lists: [] as object[],
    reading: Promise.resolve(),
  }
  const view = await mount(async (owner, op) => {
    if (op.kind === 'apply') {
      const { operation } = op as unknown as { operation: Applied }

      sent.push({ owner: owner as TaskScope, operation })

      return new Promise((resolve) => answers.push(resolve))
    }
    reads.push(op.kind)
    if (state.lost) return { ok: false, status: 0 }
    const status = state.denied || (op.kind === 'snapshot' && state.down)

    if (status) return { ok: false, status }
    if (op.kind === 'snapshot') await state.reading

    return op.kind === 'capability'
      ? { ok: true, value: capability }
      : { ok: true, value: { lists: state.lists, items: [...items], revision: 1 } }
  })
  const input = quickInput(view.container)

  return {
    view,
    input,
    sent,
    reads,
    state,
    titles: () => sent.map(({ operation }) => operation.fields?.title ?? operation.kind),
    enter: async (text: string) => {
      await typeInto(input, text)
      await pressEnter(input)
    },
    answer: (status = 200, code?: string) =>
      act(async () =>
        answers.shift()?.({ ok: status === 200, status, code, value: { revision: 2 } }),
      ),
  }
}

test('quick tasks typed in a row are saved one at a time, in order, with the field kept open', async () => {
  const page = await mountHeld()

  try {
    page.input.focus()
    for (const text of ['Buy milk', 'Call Ana', 'Pay rent']) {
      await page.enter(text)
      await pressEnter(page.input)
      assert.equal(page.input.value, '')
      assert.equal(page.input.disabled, false)
      assert.equal(dom.document.activeElement, page.input as never)
    }
    assert.deepEqual(page.titles(), ['Buy milk'])
    await page.answer()
    assert.deepEqual(page.titles(), ['Buy milk', 'Call Ana'])
    await typeInto(page.input, 'Half a')
    await page.answer()
    await page.answer()
    assert.deepEqual(page.titles(), ['Buy milk', 'Call Ana', 'Pay rent'])
    assert.equal(page.input.value, 'Half a')
    assert.match(page.view.container.textContent, /Saved in Inbox/u)
  } finally {
    await page.view.close()
  }
})

test('a failure gives every unsaved text back in order, one at a time, and its retry takes out only its own', async () => {
  const page = await mountHeld()

  try {
    for (const text of ['Buy milk', ' Call Ana', 'Pay rent']) await page.enter(text)
    await page.answer()
    await page.answer(503)
    assert.equal(page.input.value, ' Call Ana')
    assert.equal(page.input.disabled, true)
    await focus()
    const list = Promise.withResolvers<void>()

    page.state.reading = list.promise
    await act(() => button(page.view.container, 'Retry same change').click())
    await page.answer()
    // Saved, but the list is still being read: Enter now would add the same task again.
    assert.equal(page.input.disabled, true)
    await act(async () => list.resolve())
    assert.deepEqual(page.titles(), ['Buy milk', 'Call Ana', 'Call Ana'])
    assert.equal(page.sent[1]?.operation.opId, page.sent[2]?.operation.opId)
    assert.equal(page.input.value, 'Pay rent')
    assert.equal(page.input.disabled, false)
    await pressEnter(page.input)
    assert.equal(page.titles().at(-1), 'Pay rent')
    assert.equal(page.input.value, '')
  } finally {
    await page.view.close()
  }
})

test('long texts given back are saved one by one, none joined, cut or lost by another failure', async () => {
  const page = await mountHeld()
  const texts = ['a', 'b', 'c', 'd'].map((letter) => letter.repeat(100))

  try {
    for (const text of texts) await page.enter(text)
    await page.answer(503)
    await focus()
    await act(() => button(page.view.container, 'Stop retrying').click())
    assert.equal(page.input.value, texts[0])
    await pressEnter(page.input)
    // Fails again: the text now in the field stays, and the one that failed is the next.
    await page.answer(400)
    const order = [texts[1], texts[0], texts[2], texts[3]]

    for (const [index, text] of order.entries()) {
      assert.equal(page.input.value, text)
      await pressEnter(page.input)
      await page.answer()
      assert.equal(page.input.value, order[index + 1] ?? '')
    }
    assert.deepEqual(page.titles(), [texts[0], texts[0], ...order])
  } finally {
    await page.view.close()
  }
})

test('a failure while typing leaves that text in the field, and the others come after it', async () => {
  const page = await mountHeld()

  try {
    await page.enter('Call Ana')
    await page.enter('Pay rent')
    await typeInto(page.input, 'Buy br')
    await page.answer(400)
    assert.equal(page.input.value, 'Buy br')
    await typeInto(page.input, 'Buy bread')
    for (const next of ['Call Ana', 'Pay rent', '']) {
      await pressEnter(page.input)
      await page.answer()
      assert.equal(page.input.value, next)
    }
    assert.deepEqual(page.titles(), ['Call Ana', 'Buy bread', 'Call Ana', 'Pay rent'])
  } finally {
    await page.view.close()
  }
})

test('a retry of a text that waits takes it out and leaves what is being typed', async () => {
  const page = await mountHeld()

  try {
    await page.enter('Call Ana')
    await page.enter('Pay rent')
    await typeInto(page.input, 'Buy bread')
    await page.answer(503)
    assert.equal(page.input.value, 'Buy bread')
    await focus()
    await act(() => button(page.view.container, 'Retry same change').click())
    await page.answer()
    assert.equal(page.input.value, 'Buy bread')
    await pressEnter(page.input)
    assert.equal(page.input.value, 'Pay rent')
    await page.answer()
    await pressEnter(page.input)
    assert.equal(page.input.value, '')
    assert.deepEqual(page.titles(), ['Call Ana', 'Call Ana', 'Buy bread', 'Pay rent'])
  } finally {
    await page.view.close()
  }
})

test('erasing a text given back leaves room for another; the next comes on Enter or on leaving', async () => {
  const page = await mountHeld()

  try {
    page.input.focus()
    for (const text of ['Call Ana', 'Pay rent', 'Buy milk']) await page.enter(text)
    await page.answer(400)
    assert.equal(page.input.value, 'Call Ana')
    await typeInto(page.input, '')
    assert.equal(page.input.value, '')
    await typeInto(page.input, 'Call Bob')
    await pressEnter(page.input)
    assert.equal(page.titles().at(-1), 'Call Bob')
    assert.equal(page.input.value, 'Pay rent')
    await typeInto(page.input, '')
    await pressEnter(page.input)
    assert.equal(page.input.value, 'Buy milk')
    await page.answer(400)
    assert.equal(page.input.value, 'Buy milk')
    await typeInto(page.input, '')
    await act(() => page.input.blur())
    assert.equal(page.input.value, 'Call Bob')
  } finally {
    await page.view.close()
  }
})

test('each text given back keeps its own choice about the date', async () => {
  const page = await mountHeld()

  try {
    await typeInto(page.input, 'Sample party tomorrow')
    await act(() => removeDate(page.view.container)?.click())
    await pressEnter(page.input)
    await page.enter('Sample call tomorrow')
    await page.answer(400)
    assert.equal(page.input.value, 'Sample party tomorrow')
    assert.equal(tag(page.view.container), '')
    await pressEnter(page.input)
    assert.equal(page.input.value, 'Sample call tomorrow')
    assert.match(tag(page.view.container), /^Date: /u)
  } finally {
    await page.view.close()
  }
})

const existing = { ...saved.value.items[0], rev: 1, due: { date: today() }, completedAt: null }

test('a quick task waits for another change, and nothing else is let in between its saves', async () => {
  const page = await mountHeld([existing])
  const tick = () => rowButton(page.view.container, 'Complete Saved private task')

  try {
    await act(() => tick().click())
    await page.enter('Buy milk')
    await page.enter('Call Ana')
    assert.equal(page.input.value, '')
    assert.deepEqual(page.titles(), ['item.complete'])
    const opened: boolean[] = []
    const observer = new dom.MutationObserver(() => opened.push(!tick().disabled))

    observer.observe(tick() as never, { attributes: true })
    for (let saves = 0; saves < 3; saves += 1) {
      assert.equal(tick().disabled, true)
      await act(() => tick().click())
      await page.answer()
    }
    observer.disconnect()
    assert.deepEqual(page.titles(), ['item.complete', 'Buy milk', 'Call Ana'])
    assert.deepEqual(opened, [true])
    assert.equal(tick().disabled, false)
  } finally {
    await page.view.close()
  }
})

test.each([
  [503, /Retry same change/u],
  [400, /./u],
] as const)(
  'when the change ahead fails (%i), its notice stays and the waiting text comes back',
  async (status, notice) => {
    const page = await mountHeld([existing])

    try {
      await act(() => rowButton(page.view.container, 'Complete Saved private task').click())
      await page.enter('Buy milk')
      await page.answer(status)
      assert.deepEqual(page.titles(), ['item.complete'])
      assert.equal(page.input.value, 'Buy milk')
      const shown = page.view.container.querySelector('.personal-task-notice')?.textContent

      assert.match(shown ?? '', notice)
      if (status === 400) return
      await focus()
      await act(() => button(page.view.container, 'Retry same change').click())
      await page.answer()
      assert.equal(page.input.value, 'Buy milk')
      assert.equal(page.sent[0]?.operation.opId, page.sent[1]?.operation.opId)
    } finally {
      await page.view.close()
    }
  },
)

test('a list that can no longer be read after a save holds the next quick task', async () => {
  const page = await mountHeld()

  try {
    await page.enter('Buy milk')
    await page.enter('Call Ana')
    page.state.down = 503
    await page.answer()
    assert.deepEqual(page.titles(), ['Buy milk'])
    assert.match(page.view.container.textContent, /out of date/u)
    assert.equal(page.input.value, 'Call Ana')
  } finally {
    await page.view.close()
  }
})

test.each(['the save', 'the list read after it'])(
  'a denial on %s drops the waiting quick tasks and never shows them again',
  async (where) => {
    const page = await mountHeld()

    try {
      await page.enter('Buy milk')
      await page.enter('Call Ana')
      await typeInto(page.input, 'Half a')
      page.state.denied = 403
      await page.answer(where === 'the save' ? 403 : 200)
      assert.match(page.view.container.textContent, /not available/u)
      page.state.denied = 0
      await focus()
      assert.equal(quickInput(page.view.container).value, '')
      assert.deepEqual(page.titles(), ['Buy milk'])
    } finally {
      await page.view.close()
    }
  },
)

test('after another account signs in, waiting quick tasks keep their own and stop when refused', async () => {
  const page = await mountHeld()
  const next = { ...scope, userId: 'other-user' }

  try {
    for (const text of ['Buy milk', 'Call Ana', 'Pay rent']) await page.enter(text)
    await page.view.render(next)
    assert.equal(quickInput(page.view.container).value, '')
    await page.answer()
    // The main process refuses a request whose account is not the one signed in.
    await page.answer(404)
    assert.deepEqual(page.titles(), ['Buy milk', 'Call Ana'])
    assert.ok(page.sent.every(({ owner }) => owner.userId === scope.userId))
    assert.equal(quickInput(page.view.container).value, '')
    assert.equal(quickInput(page.view.container).disabled, false)
    assert.doesNotMatch(page.view.container.textContent, /Call Ana|Pay rent|Saved in/u)
  } finally {
    await page.view.close()
  }
})

test('leaving the page still saves the quick tasks already entered', async () => {
  const page = await mountHeld()

  for (const text of ['Buy milk', 'Call Ana', 'Pay rent']) await page.enter(text)
  await page.view.close()
  for (let saves = 0; saves < 3; saves += 1) await page.answer()
  assert.deepEqual(page.titles(), ['Buy milk', 'Call Ana', 'Pay rent'])
})

test('a refused quick task keeps the date taken off its text', async () => {
  const page = await mountHeld()

  try {
    await page.enter('Buy milk')
    await typeInto(page.input, 'Sample party tomorrow')
    await act(() => removeDate(page.view.container)?.click())
    await pressEnter(page.input)
    await page.answer()
    await page.answer(400)
    assert.equal(page.input.value, 'Sample party tomorrow')
    assert.equal(page.input.disabled, false)
    assert.equal(tag(page.view.container), '')
  } finally {
    await page.view.close()
  }
})

/** Task one open, beside task two, on a server that answers each write by hand. */
async function twoTasks(first?: object, capability?: object) {
  const items = ['one', 'two'].map((id) => ({ ...existing, id, title: `Task ${id}`, notes: '' }))

  Object.assign(items[0] ?? {}, first)
  const page = await mountHeld(items, capability)
  const { container } = page.view
  const find = (label: string) => {
    const inPanel = container.querySelectorAll('dialog[open] button')
    const match = [...inPanel, ...container.querySelectorAll('button')].find(
      (each) =>
        each.getAttribute('aria-label') === label ||
        each.textContent?.trim() === label ||
        (each.closest('nav') && each.querySelector('span')?.textContent === label),
    )

    assert.ok(match, label)

    return match
  }
  const go = (label: string) =>
    act(() => {
      find(label).focus()
      find(label).click()
    })
  const notes = () =>
    container.querySelector<HTMLInputElement>('dialog[open] textarea[name="notes"]')
  const type = async (value: string) => {
    const area = notes()

    assert.ok(area)
    area.focus()
    await typeInto(area, value)
  }

  if (first) await go('All')
  await go('Edit Task one')

  return {
    ...page,
    items,
    find,
    go,
    notes,
    type,
    asks: () => container.textContent.includes('Discard the unsaved changes'),
    sent: () => page.sent.map(({ operation }) => `${operation.kind} ${String(operation.id)}`),
    revisions: () => page.sent.map(({ operation }) => operation.baseRev),
    save: () => submitDetail(container.querySelector('dialog[open]') as never),
    date: () => field(container.querySelector('dialog[open]') as never, 'Date (optional)'),
    /** Another device or a sync changes task one, and the list shows it. */
    changed: async (change: object) => {
      const [task] = items

      assert.ok(task)
      items.splice(0, 1, { ...task, ...change, rev: task.rev + 1 })
      await focus()
    },
    fields: () => page.sent.at(-1)?.operation.fields,
  }
}

test.each(['Close', 'Edit Task two', 'New task', 'New list', 'Delete task', 'Complete Task one'])(
  'changes not saved wait for the answer: %s',
  async (label) => {
    const page = await twoTasks()

    try {
      await page.type('Long notes')
      await page.go('Edit Task one')
      assert.equal(page.asks(), false)
      await page.go(label)
      assert.equal(page.asks(), true)
      assert.ok(page.find('Keep editing').matches(':focus'))
      await page.go('Keep editing')
      assert.equal(page.asks(), false)
      assert.equal(page.notes()?.value, 'Long notes')
      assert.ok(page.notes()?.matches(':focus'))
      assert.deepEqual(page.sent(), [])
      await page.go(label)
      await page.go('Discard changes')
      assert.equal(page.asks(), false)
      if (label === 'Complete Task one') {
        assert.deepEqual(page.sent(), ['item.complete one'])
        await page.answer()
      } else assert.deepEqual(page.sent(), [])
      assert.notEqual(page.notes()?.value, 'Long notes')
    } finally {
      await page.view.close()
    }
  },
)

test('nothing is asked when nothing changed, or when a change was put back', async () => {
  const page = await twoTasks()
  const { container } = page.view
  const date = () => field(container.querySelector('dialog[open]') as never, 'Date (optional)')
  const full = date().value
  const markAsDone = () => page.find('Mark as done').disabled

  try {
    await page.type('Long notes')
    assert.equal(markAsDone(), true)
    await page.type('')
    await page.go('Remove date')
    assert.equal(markAsDone(), true)
    await page.go('Today')
    assert.equal(markAsDone(), false)
    // The same day without its year is read, and written in full, on leaving the field.
    await typeInto(date(), full.replace(/\/\d{4}$/u, ''))
    assert.equal(markAsDone(), true)
    await blur(date())
    assert.equal(date().value, full)
    assert.equal(markAsDone(), false)
    await page.go('Edit Task two')
    page.items.splice(1, 1, { ...page.items[1], notes: 'From the phone', rev: 2 })
    await focus()
    await page.go('Edit Task two')
    assert.equal(page.notes()?.value, 'From the phone')
    await page.go('New task')
    assert.equal(container.querySelector('dialog h2')?.textContent, 'New task')
    await page.go('Complete Task two')
    await page.answer()
    assert.equal(page.notes(), null)
    assert.equal(page.asks(), false)
  } finally {
    await page.view.close()
  }
})

test('another task ticked, even by a retry, leaves what is being typed', async () => {
  const page = await twoTasks()

  try {
    await page.type('Long notes')
    await page.go('Complete Task two')
    await page.answer()
    assert.equal(page.notes()?.value, 'Long notes')
    await page.go('Complete Task two')
    await page.answer(503)
    await focus()
    await page.go('Retry same change')
    await page.answer()
    assert.equal(page.notes()?.value, 'Long notes')
    assert.equal(page.asks(), false)
  } finally {
    await page.view.close()
  }
})

test('a new task being written survives the retry of a quick task, and closes after its own', async () => {
  const page = await twoTasks()
  const retry = async () => {
    await page.answer(503)
    await focus()
    await page.go('Retry same change')
    await page.answer()
  }

  try {
    await page.go('New task')
    await typeInto(
      page.view.container.querySelector<HTMLInputElement>('dialog input[name="title"]') as never,
      'Trip',
    )
    await page.type('Long notes')
    await page.enter('Buy milk')
    await retry()
    assert.equal(page.input.value, '')
    assert.equal(page.notes()?.value, 'Long notes')
    await page.save()
    await retry()
    assert.equal(page.notes(), null)
    assert.deepEqual(page.titles(), ['Buy milk', 'Buy milk', 'Trip', 'Trip'])
  } finally {
    await page.view.close()
  }
})

test('a refused save still asks, and the newest version of the task can take it', async () => {
  const page = await twoTasks()

  try {
    await page.type('Long notes')
    await page.save()
    await page.answer(400)
    await page.go('Edit Task two')
    assert.equal(page.asks(), true)
    page.items.splice(0, 2, { ...page.items[0], rev: 5 }, page.items[1])
    await focus()
    await page.go('Edit Task one')
    assert.equal(page.asks(), false)
    await page.save()
    assert.deepEqual(page.revisions(), [1, 5])
    await page.answer(400)
    await page.go('Edit Task two')
    page.items.splice(1, 1, { ...page.items[1], title: 'Task two, renamed' })
    await focus()
    await page.go('Discard changes')
    const title = page.view.container.querySelector<HTMLInputElement>('dialog input[name="title"]')

    assert.equal(title?.value, 'Task two, renamed')
  } finally {
    await page.view.close()
  }
})

test('a denial drops the text and the question about it', async () => {
  const page = await twoTasks()

  try {
    await page.type('Long notes')
    await page.go('Edit Task two')
    page.state.denied = 403
    await focus()
    assert.doesNotMatch(page.view.container.textContent, /Task one|Discard/u)
    page.state.denied = 0
    await focus()
    assert.equal(page.notes(), null)
    assert.equal(page.asks(), false)
  } finally {
    await page.view.close()
  }
})

const taskGone = /The task changed or is no longer available/u
const listGone = /This project or list is no longer there/u
const noAccess = /not available for this account/u

test('saving a task deleted on another computer reads the list once and keeps the text', async () => {
  const page = await twoTasks()
  const { container } = page.view

  try {
    await page.type('Long notes')
    page.items.shift()
    const before = page.reads.length

    await page.save()
    const list = Promise.withResolvers<void>()

    page.state.reading = list.promise
    await page.answer(404, 'not_found')
    // Still being read: nothing else can be sent.
    assert.equal(page.notes()?.value, 'Long notes')
    assert.equal(page.find('Save').disabled, true)
    await act(async () => list.resolve())
    assert.deepEqual(page.reads.slice(before), ['capability', 'snapshot'])
    assert.deepEqual(page.sent(), ['item.edit one'])
    assert.equal(page.notes()?.value, 'Long notes')
    assert.match(container.textContent, taskGone)
    assert.doesNotMatch(container.textContent, noAccess)
    assert.equal(page.find('Save').disabled, false)
    await page.go('Edit Task two')
    assert.equal(page.asks(), true)
    await page.go('Discard changes')
    assert.equal(page.notes()?.value, '')
    assert.doesNotMatch(container.textContent, taskGone)
  } finally {
    await page.view.close()
  }
})

test('a write refused because access ended clears everything as soon as the list is read', async () => {
  const page = await twoTasks()

  try {
    await page.type('Long notes')
    await page.save()
    page.state.denied = 404
    const before = page.reads.length

    await page.answer(404, 'not_found')
    assert.deepEqual(page.reads.slice(before), ['capability'])
    assert.match(page.view.container.textContent, noAccess)
    assert.doesNotMatch(page.view.container.textContent, /Task (one|two)/u)
    assert.equal(page.notes(), null)
    page.state.denied = 0
    await focus()
    assert.equal(page.notes(), null)
    assert.doesNotMatch(page.view.container.textContent, taskGone)
  } finally {
    await page.view.close()
  }
})

test.each([401, 403])(
  'a write refused with %i clears at once, without another read',
  async (status) => {
    const page = await twoTasks()

    try {
      await page.type('Long notes')
      await page.save()
      const before = page.reads.length

      await page.answer(status)
      assert.equal(page.reads.length, before)
      assert.match(page.view.container.textContent, noAccess)
      assert.equal(page.notes(), null)
    } finally {
      await page.view.close()
    }
  },
)

test.each([
  ['no connection', 'access ended'],
  ['no connection', 'access is fine'],
  ['a server error', 'access ended'],
  ['a server error', 'access is fine'],
])(
  'when the read after a refused write meets %s, nothing is sent until the next one, and %s decides',
  async (failure, outcome) => {
    const ended = outcome === 'access ended'
    const page = await twoTasks()
    const { container } = page.view

    try {
      await page.type('Long notes')
      await page.save()
      if (failure === 'no connection') page.state.lost = true
      else page.state.denied = 503
      await page.answer(404, 'not_found')
      assert.match(container.textContent, /out of date/u)
      assert.equal(page.notes()?.value, 'Long notes')
      assert.equal(page.find('Save').disabled, true)
      assert.equal(page.input.disabled, true)
      await page.save()
      assert.deepEqual(page.sent(), ['item.edit one'])
      page.state.lost = false
      page.state.denied = ended ? 404 : 0
      await focus()
      assert.equal(noAccess.test(container.textContent), ended)
      assert.equal(page.notes()?.value, ended ? undefined : 'Long notes')
      if (!ended) assert.equal(page.find('Save').disabled, false)
    } finally {
      await page.view.close()
    }
  },
)

const titled = (title: string) => ({
  ok: true,
  value: { lists: [], items: [{ ...existing, title }], revision: 1 },
})

test.each(['server', 'userId', 'teamId'] as const)(
  'switching %s while the list is read after a refused write shows only the new one',
  async (change) => {
    const next = { ...scope, [change]: 'other-scope' }
    const old = Promise.withResolvers<unknown>()
    let refused = false
    const view = await mount(async (owner, op) => {
      if (op.kind === 'capability') return ready
      if (op.kind === 'apply') {
        refused = true

        return { ok: false, status: 404, code: 'not_found' }
      }
      if ((owner as TaskScope)[change] === 'other-scope') return titled('Theirs')

      return refused ? old.promise : titled('Mine')
    })

    try {
      await act(() => rowButton(view.container, 'Complete Mine').click())
      await view.render(next)
      assert.match(view.container.textContent, /Theirs/u)
      assert.doesNotMatch(view.container.textContent, /Mine/u)
      await act(async () => old.resolve(titled('Mine, read late')))
      assert.match(view.container.textContent, /Theirs/u)
      assert.doesNotMatch(view.container.textContent, /Mine|no longer available/u)
    } finally {
      await view.close()
    }
  },
)

/** The page on a list of its own, which another computer then deletes. */
async function lostList() {
  const page = await mountHeld()
  const { container } = page.view
  const press = (label: string) =>
    act(() => {
      const match = [...container.querySelectorAll('button')].find((each) =>
        each.textContent?.trim().startsWith(label),
      )

      assert.ok(match, label)
      match.click()
    })

  page.state.lists = [{ id: 'list-1', rev: 1, name: 'Sample errands' }]
  await focus()
  await press('Sample errands')

  return {
    ...page,
    typed: () => container.querySelector<HTMLInputElement>('dialog[open] input')?.value,
    submit: async (label: string, text?: string) => {
      await press(label)
      const input = container.querySelector<HTMLInputElement>('dialog[open] input')

      if (text) await typeInto(input as never, text)
      page.state.lists = []
      await submitDetail(container.querySelector('dialog[open]') as never)
      await page.answer(404, 'not_found')
    },
  }
}

test.each([
  ['Rename list', 'Weekend errands'],
  ['Delete list', undefined],
  ['New task', 'Buy a gift'],
])(
  '%s on a list deleted on another computer says so and keeps what was typed',
  async (label, text) => {
    const page = await lostList()
    const { container } = page.view

    try {
      await page.submit(label, text)
      assert.equal(page.sent.length, 1)
      assert.match(container.textContent, listGone)
      assert.doesNotMatch(container.textContent, noAccess)
      assert.equal(page.typed(), text)
      assert.equal(
        container.querySelector<HTMLButtonElement>('dialog [type="submit"]')?.disabled,
        false,
      )
    } finally {
      await page.view.close()
    }
  },
)

test.each(['access ended', 'the task was deleted'])(
  'quick tasks waiting behind a refused change: %s',
  async (reason) => {
    const page = await mountHeld([existing])
    const { container } = page.view

    try {
      await act(() => rowButton(container, 'Complete Saved private task').click())
      await page.enter('Buy milk')
      await page.enter('Call Ana')
      if (reason === 'access ended') page.state.denied = 404
      await page.answer(404, 'not_found')
      assert.deepEqual(page.titles(), ['item.complete'])
      if (reason === 'access ended') {
        assert.match(container.textContent, noAccess)
        page.state.denied = 0
        await focus()
        assert.equal(quickInput(container).value, '')
      } else {
        assert.match(container.textContent, taskGone)
        // Given back one at a time: the second comes when the first one is sent.
        assert.equal(page.input.value, 'Buy milk')
        await pressEnter(page.input)
        assert.equal(page.titles().at(-1), 'Buy milk')
        assert.equal(page.input.value, 'Call Ana')
      }
    } finally {
      await page.view.close()
    }
  },
)

test.each(['Edit Task two', 'Delete task', 'Complete Task one'])(
  'when another device deletes the tasks before the answer, it only closes: %s',
  async (label) => {
    const page = await twoTasks()

    try {
      await page.type('Long notes')
      await page.go(label)
      page.items.length = 0
      await focus()
      assert.equal(page.asks(), true)
      assert.equal(page.notes()?.value, 'Long notes')
      await page.go('Discard changes')
      assert.equal(page.view.container.querySelector('dialog'), null)
      assert.deepEqual(page.sent(), [])
    } finally {
      await page.view.close()
    }
  },
)

/** Due on another day, so it is only in All. */
const weekly = {
  title: 'Task one',
  notes: 'From Todoist',
  priority: 'low',
  type: 'task',
  area: null,
  due: { date: '2030-05-06', time: '10:00', zone: 'America/Sao_Paulo', offset: '-03:00' },
  repeat: { every: 'week', interval: 1 },
}
const moved = {
  title: 'Task one',
  notes: 'From the phone',
  priority: 'high',
  type: 'appointment',
  area: 'work',
  due: { date: '2030-05-13', time: '11:00', zone: 'Europe/Lisbon', offset: '+01:00' },
  repeat: { every: 'week', interval: 2, until: '2030-12-31' },
}

test('an open task changed elsewhere shows its newest version when opened again', async () => {
  const page = await twoTasks(weekly, v2)

  try {
    await page.changed(moved)
    assert.match(page.date().value, /6\/2030$/u)
    await page.go('Edit Task one')
    assert.match(page.date().value, /13\/2030$/u)
    assert.equal(page.notes()?.value, 'From the phone')
    assert.equal(page.find('Mark as done').disabled, false)
    await page.save()
    assert.deepEqual(page.fields(), { ...moved, listId: 'inbox' })
  } finally {
    await page.view.close()
  }
})

test('after a refused save, what was typed stays and the rest follows the newest version', async () => {
  const page = await twoTasks(weekly, v2)

  try {
    await page.type('Typed here')
    await page.save()
    await page.answer(409, 'personal_tasks_conflict')
    await page.changed(moved)
    await page.go('Edit Task one')
    assert.equal(page.asks(), false)
    await page.save()
    assert.deepEqual(page.fields(), { ...moved, notes: 'Typed here', listId: 'inbox' })
    assert.deepEqual(page.revisions(), [1, 2])
  } finally {
    await page.view.close()
  }
})

test('a deadline changed here stays whole, and putting the older one back is still a change', async () => {
  const page = await twoTasks(weekly, v2)
  const older = page.date().value

  try {
    await typeInto(page.date(), '05/20/2030')
    await blur(page.date())
    await page.changed({ due: moved.due })
    await page.go('Edit Task one')
    assert.match(page.date().value, /20\/2030$/u)
    await typeInto(page.date(), older)
    await blur(page.date())
    await page.go('Close')
    assert.equal(page.asks(), true)
    await page.go('Keep editing')
    await page.save()
    assert.deepEqual(page.fields(), {
      ...weekly,
      listId: 'inbox',
      due: { date: '2030-05-06', time: '10:00', zone: 'America/Sao_Paulo' },
    })
  } finally {
    await page.view.close()
  }
})

test('nothing in the open task changes by itself, and with nothing typed nothing is asked', async () => {
  const page = await twoTasks(weekly, v2)

  try {
    const older = page.date().value

    page.notes()?.focus()
    await page.changed(moved)
    assert.equal(page.notes()?.value, 'From Todoist')
    assert.equal(page.date().value, older)
    assert.ok(page.notes()?.matches(':focus'))
    await page.go('Edit Task one')
    assert.equal(page.notes()?.value, 'From the phone')
    await page.go('Close')
    assert.equal(page.asks(), false)
    assert.equal(page.notes(), null)
  } finally {
    await page.view.close()
  }
})

test('a change put back before opening again follows the newest version', async () => {
  const page = await twoTasks(weekly, v2)
  const older = page.date().value

  try {
    await page.type('Typed here')
    await page.type('From Todoist')
    // Changing the day clears the offset of its time: putting the day back is still no change.
    await page.go('Today')
    await typeInto(page.date(), older)
    await blur(page.date())
    await page.changed(moved)
    await page.go('Edit Task one')
    assert.equal(page.find('Mark as done').disabled, false)
    await page.save()
    assert.deepEqual(page.fields(), { ...moved, listId: 'inbox' })
  } finally {
    await page.view.close()
  }
})

test('over a newer version, what is typed is asked about even as it was before', async () => {
  const page = await twoTasks(weekly, v2)

  try {
    await page.type('Typed here')
    await page.changed(moved)
    await page.go('Edit Task one')
    await page.type('From Todoist')
    await page.go('Edit Task two')
    assert.equal(page.asks(), true)
    await page.go('Keep editing')
    assert.equal(page.notes()?.value, 'From Todoist')
    await page.changed({ notes: 'From a Bot', priority: 'normal' })
    await page.go('Edit Task one')
    await page.save()
    assert.deepEqual(page.fields(), {
      ...moved,
      notes: 'From Todoist',
      priority: 'normal',
      listId: 'inbox',
    })
  } finally {
    await page.view.close()
  }
})

test('line breaks saved the Windows way are not a change', async () => {
  const page = await twoTasks({ ...weekly, notes: 'Milk\r\nBread' }, v2)
  const notes = page.notes()

  try {
    assert.ok(notes)
    // As a browser holds it.
    notes.value = 'Milk\nBread'
    await page.changed(moved)
    await page.go('Edit Task one')
    assert.equal(notes.value, 'From the phone')
  } finally {
    await page.view.close()
  }
})

test('the end of a repeat typed here keeps the repeat it was typed for', async () => {
  const page = await twoTasks(weekly, v2)
  const until = () =>
    field(page.view.container.querySelector('dialog[open]') as never, 'Ends on (optional)')

  try {
    await typeInto(until(), '06/30/2030')
    await blur(until())
    await page.changed({ ...moved, repeat: { every: 'month', interval: 1, day: 13 } })
    await page.go('Edit Task one')
    await page.save()
    assert.deepEqual(page.fields(), {
      ...moved,
      repeat: { every: 'week', interval: 1, until: '2030-06-30' },
      listId: 'inbox',
    })
  } finally {
    await page.view.close()
  }
})

test('a date still being typed is not replaced by the newest one', async () => {
  const page = await twoTasks(weekly, v2)

  try {
    await typeInto(page.date(), '05/')
    await blur(page.date())
    await page.changed(moved)
    await page.go('Edit Task one')
    assert.equal(page.date().value, '05/')
    assert.equal(page.notes()?.value, 'From the phone')
    await typeInto(page.date(), '05/20/2030')
    await blur(page.date())
    await page.save()
    assert.deepEqual(page.fields(), {
      ...moved,
      due: { date: '2030-05-20', time: '10:00', zone: 'America/Sao_Paulo' },
      listId: 'inbox',
    })
  } finally {
    await page.view.close()
  }
})

test('a priority and a repeat chosen here stay, with the day the repeat needs', async () => {
  const page = await twoTasks({ ...weekly, repeat: null }, v2)
  const choose = async (label: string, value: string) => {
    const menu = page.find(label).closest('.personal-task-property')?.querySelector('input')

    assert.ok(menu, label)
    await act(() => typeInto(menu as never, value))
  }

  try {
    await choose('Priority', 'normal')
    await choose('Repeat', 'day')
    await page.changed({ ...moved, due: null, repeat: null })
    await page.go('Edit Task one')
    assert.match(page.date().value, /6\/2030$/u)
    await page.save()
    assert.deepEqual(page.fields(), {
      ...moved,
      priority: 'normal',
      due: weekly.due,
      repeat: { every: 'day', interval: 1 },
      listId: 'inbox',
    })
  } finally {
    await page.view.close()
  }
})

test('quick add uses the active list and search keeps a draft intact', async () => {
  const { view, applied } = await mountWith(v2, [], [{ id: 'list-1', name: 'Errands', rev: 1 }])

  try {
    const list = [...view.container.querySelectorAll<HTMLButtonElement>('nav button')].find(
      (button) => button.textContent?.includes('Errands'),
    )

    assert.ok(list)
    await act(() => {
      list.click()
    })
    const input = quickInput(view.container)

    await typeInto(input, 'Buy fruit')
    await pressEnter(input)
    assert.equal(applied[0]?.fields?.listId, 'list-1')
    assert.match(view.container.textContent, /Saved in Errands/u)
    const search = view.container.querySelector<HTMLInputElement>('input[type="search"]')

    assert.ok(search)
    await typeInto(input, 'next')
    await typeInto(search, 'bread')
    assert.equal(view.container.querySelector('.personal-task-row'), null)
    await typeInto(search, 'FRUIT')
    assert.ok(view.container.querySelector('.personal-task-row'))
    assert.equal(input.value, 'next')
  } finally {
    await view.close()
  }
})
