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

const calls: unknown[][] = []

mock.module('../berga/Welcome', () => ({
  BergaFace: () => createElement('i', { 'data-berga': '' }),
}))
mock.module('../projects/client', () => ({
  createGroup: async (...args: unknown[]) => {
    calls.push(['createGroup', ...args])

    return 'new-group'
  },
  placeTask: async (...args: unknown[]) => calls.push(['placeTask', ...args]),
}))
const { BergaSuggestion } = await import('./BergaSuggestion')

const task = (ref: string, title: string): AreaTask => ({
  ref,
  title,
  state: 'done',
  who: 'Nina',
  lastActivityAt: null,
  source: 'native',
  own: true,
})
const views: AreaGroupView[] = [
  {
    id: null,
    name: 'Loose',
    tasks: [task('task:a', 'Avisos por e-mail'), task('task:b', 'Avisos do celular')],
  },
]

async function render() {
  const container = dom.document.createElement('div')
  let changed = 0

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(BergaSuggestion, {
        teamId: 'team',
        projectId: 'p',
        views,
        onChanged: async () => {
          changed++
        },
      }),
    ),
  )
  const button = (label: string) =>
    [...container.querySelectorAll('button')].find((b) => b.textContent === label)!

  return {
    container,
    button,
    changed: () => changed,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('one tap makes the group and files the tasks shown, nothing else', async () => {
  localStorage.clear()
  calls.length = 0
  const view = await render()

  try {
    assert.match(view.container.textContent ?? '', /gathering 2 loose tasks in “Avisos”/)
    await act(async () => view.button('Gather them').click())
    assert.deepEqual(calls, [
      ['createGroup', 'team', 'p', 'Avisos'],
      ['placeTask', 'team', 'p', 'task:a', 'new-group'],
      ['placeTask', 'team', 'p', 'task:b', 'new-group'],
    ])
    assert.equal(view.changed(), 1)
  } finally {
    await view.close()
  }
})

test('no thanks hides it for good on this computer, without asking again', async () => {
  localStorage.clear()
  calls.length = 0
  const view = await render()

  try {
    await act(async () => view.button('No, thanks').click())
    assert.equal(view.container.textContent, '')
    assert.deepEqual(calls, [])
  } finally {
    await view.close()
  }
  const again = await render()

  try {
    assert.equal(again.container.textContent, '')
  } finally {
    await again.close()
  }
})
