// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { PluginOp, Snapshot } from './contract'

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
  AppSelect: (props: {
    ariaLabel: string
    value: string
    autoFocus?: boolean
    options: { value: string; label: string }[]
    onValueChange: (value: string) => void
  }) =>
    createElement(
      'select',
      {
        'aria-label': props.ariaLabel,
        value: props.value,
        autoFocus: props.autoFocus,
        onChange: (event: { target: { value: string } }) => props.onValueChange(event.target.value),
      },
      props.options.map((o) => createElement('option', { key: o.value, value: o.value }, o.label)),
    ),
}))
let snapshot: Snapshot | undefined = { destinations: [], plans: [], providers: ['devin', 'capy'] }
const ops: PluginOp[] = []

mock.module('./queries', () => ({
  usePluginCatalog: () => ({ data: { available: false }, isPending: false, isError: false }),
  usePlugins: () => ({
    data: snapshot,
    error: null,
    isPending: false,
    refetch: () => Promise.resolve(),
    mutation: {
      isPending: false,
      error: null,
      refusal: null,
      mutateAsync: async (op: PluginOp) => void ops.push(op),
    },
  }),
}))
mock.module('../projects/queries', () => ({ useServerProjects: () => [] }))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('../../app/workspace/openInApp', () => ({ openInApp: () => undefined }))

const { ConnectForm } = await import('./ConnectForm')
const { PluginsPage } = await import('./PluginsPage')

async function render(element: ReturnType<typeof createElement>) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(element))

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}
type Container = {
  querySelectorAll: (s: string) => ArrayLike<unknown>
  querySelector: (s: string) => unknown
}
const button = (container: Container, label: string) =>
  (Array.from(container.querySelectorAll('button')) as HTMLButtonElement[]).find(
    (item) => item.textContent === label,
  )
const input = (container: Container, label: string) =>
  (Array.from(container.querySelectorAll('label')) as HTMLLabelElement[])
    .find((item) => item.textContent?.startsWith(label))
    ?.querySelector('input') as HTMLInputElement

async function type(field: HTMLInputElement, value: string) {
  await act(() => {
    const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

    setter.call(field, value)
    field.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
  })
}
function form(onConnect: (op: PluginOp) => Promise<unknown>, onCancel = () => {}) {
  return createElement(ConnectForm, {
    providers: ['devin'],
    bots: [{ sessionId: 'bot', title: 'Bento' }],
    busy: false,
    onConnect,
    onCancel,
  })
}
async function fill(container: Container) {
  await type(input(container, 'Project alias'), 'Checkout')
  await type(input(container, 'Repository'), 'org/repo')
  await type(input(container, 'Organization code'), 'org-1')
  await type(input(container, 'API token'), 'secret-value')
}

test('three visible steps, the first field focused, optional fields folded away', async () => {
  const view = await render(form(async () => {}))

  try {
    const legends = (Array.from(view.container.querySelectorAll('legend')) as HTMLElement[]).map(
      (item) => item.textContent,
    )

    assert.deepEqual(legends.slice(0, 3), [
      '1. Choose the service',
      '2. Find the project',
      '3. Review each Agent’s access',
    ])
    assert.equal(
      dom.document.activeElement,
      view.container.querySelector('select[aria-label="Service"]'),
    )
    const advanced = view.container.querySelector('details') as HTMLDetailsElement

    assert.equal(advanced.open, false)
    assert.match(advanced.textContent ?? '', /ACU limit/)
    assert.doesNotMatch(advanced.textContent ?? '', /Organization code/)
  } finally {
    await view.close()
  }
})

test('cancelling after typing asks before discarding; nothing typed closes at once', async () => {
  let closed = 0
  const view = await render(
    form(
      async () => {},
      () => {
        closed += 1
      },
    ),
  )

  try {
    await act(() => button(view.container, 'Cancel')!.click())
    assert.equal(closed, 1)
    await type(input(view.container, 'Project alias'), 'Checkout')
    await act(() => button(view.container, 'Cancel')!.click())
    assert.equal(closed, 1)
    assert.match(view.container.textContent ?? '', /Discard draft\?/)
    await act(() => button(view.container, 'Keep editing')!.click())
    assert.equal(input(view.container, 'Project alias').value, 'Checkout')
    await act(() => button(view.container, 'Cancel')!.click())
    await act(() => button(view.container, 'Discard draft')!.click())
    assert.equal(closed, 2)
  } finally {
    await view.close()
  }
})

test('a double click or Enter connects once, and a failure keeps the form to retry', async () => {
  const calls: PluginOp[] = []
  let fail = true
  let release = () => {}
  let closed = 0
  const view = await render(
    form(
      (op) => {
        calls.push(op)

        return new Promise<void>((resolve, reject) => {
          release = () => (fail ? reject(new Error('refused')) : resolve())
        })
      },
      () => {
        closed += 1
      },
    ),
  )

  try {
    await fill(view.container)
    const submit = button(view.container, 'Verify and connect')!
    const element = view.container.querySelector('form') as HTMLFormElement

    await act(() => {
      submit.click()
      submit.click()
      element.dispatchEvent(new dom.Event('submit', { bubbles: true, cancelable: true }) as never)
    })
    assert.equal(calls.length, 1)
    await act(async () => {
      release()
      await Promise.resolve()
    })
    assert.equal(closed, 0)
    assert.equal(input(view.container, 'Project alias').value, 'Checkout')
    fail = false
    await act(() => button(view.container, 'Verify and connect')!.click())
    assert.equal(calls.length, 2)
    await act(async () => {
      release()
      await Promise.resolve()
    })
    assert.equal(closed, 1)
  } finally {
    await view.close()
  }
})

test('the credential never lands in storage', async () => {
  dom.localStorage.clear()
  dom.sessionStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'en')
  const view = await render(form(async () => {}))

  try {
    await fill(view.container)
    for (const storage of [dom.localStorage, dom.sessionStorage]) {
      for (let i = 0; i < storage.length; i += 1) {
        assert.doesNotMatch(storage.getItem(storage.key(i)!) ?? '', /secret-value/)
      }
    }
  } finally {
    await view.close()
  }
})

test('opening turns the top button into Cancel, and closing gives focus back to it', async () => {
  ops.length = 0
  const view = await render(createElement(PluginsPage, { teamId: 'team', userId: 'ana' }))

  try {
    const add = button(view.container, 'Add service')!

    add.focus()
    await act(() => add.click())
    assert.ok(view.container.querySelector('form'))
    assert.equal(button(view.container, 'Add service'), undefined)
    const top = view.container.querySelector('header button') as HTMLButtonElement

    assert.equal(top.textContent, 'Cancel')
    await act(() => top.click())
    assert.equal(view.container.querySelector('form'), null)
    assert.equal(dom.document.activeElement, button(view.container, 'Add service'))
    await act(() => button(view.container, 'Add service')!.click())
    assert.equal(input(view.container, 'API token').value, '', 'reopening starts empty')
  } finally {
    await view.close()
  }
})

test('a server without services or without the newer fields still opens', async () => {
  snapshot = { destinations: [], plans: [], providers: [] }
  const none = await render(createElement(PluginsPage, { teamId: 'team', userId: 'ana' }))

  try {
    assert.equal(button(none.container, 'Add service')?.disabled, true)
    assert.match(none.container.textContent ?? '', /unavailable on this server/)
  } finally {
    await none.close()
  }
  snapshot = { destinations: [], plans: [], providers: ['capy'] } as Snapshot
  const older = await render(createElement(PluginsPage, { teamId: 'team', userId: 'ana' }))

  try {
    assert.equal(button(older.container, 'Add service')?.disabled, false)
  } finally {
    await older.close()
    snapshot = { destinations: [], plans: [], providers: ['devin', 'capy'] }
  }
})
