import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  Event: dom.Event,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

mock.module('../../hooks/useCurrentUser', () => ({ useCurrentUser: () => ({ id: 'fixture' }) }))
const { createRoot } = await import('react-dom/client')
const { ConnectionModels } = await import('./ConnectionModels')

test('search, bulk choices on the shown models and new-model policy save only the edited connection', async () => {
  const ids = ['swift/flash', 'steady/pro']
  const writes: unknown[] = []
  let refreshed = 0
  const rootElement = dom.document.createElement('div')
  const root = createRoot(rootElement as unknown as HTMLElement)

  dom.document.body.append(rootElement)
  dom.addEventListener('nuphos:runtime-instances-changed', () => {
    refreshed++
  })
  Object.assign(dom, {
    api: {
      engineModels: async (
        id: string,
        action: 'read' | 'refresh' | { visible: string[]; showNew: boolean },
      ) => {
        assert.equal(id, 'fixture-connection')
        if (typeof action === 'string')
          return { showNew: true, models: ids.map((id) => ({ id, visible: true })) }
        writes.push(action)

        return {
          showNew: action.showNew,
          models: ids.map((id) => ({ id, visible: action.visible.includes(id) })),
        }
      },
    },
  })
  const button = (text: string) =>
    [...rootElement.querySelectorAll('button')].find((row) => row.textContent === text)

  try {
    await act(async () =>
      root.render(<ConnectionModels instanceId="fixture-connection" teamId="team" />),
    )
    const search = rootElement.querySelector('input[type="search"]')
    const value = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

    assert.ok(search && value)
    await act(async () => {
      value.call(search, 'FLASH')
      search.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
    assert.match(rootElement.textContent ?? '', /swift\/flash/)
    assert.doesNotMatch(rootElement.textContent ?? '', /steady\/pro/)
    await act(async () => button('Clear selection')?.click())
    const boxes = rootElement.querySelectorAll('[role="checkbox"]')

    assert.equal(boxes[1]?.getAttribute('aria-checked'), 'false')
    const inputs = rootElement.querySelectorAll<HTMLInputElement>('input[type=checkbox]')

    assert.equal(inputs.length, 2)
    await act(async () => inputs[0].click())
    await act(async () => button('Save')?.click())
    assert.deepEqual(writes, [{ showNew: false, visible: ['steady/pro'] }])
    assert.equal(refreshed, 2)
  } finally {
    await act(async () => root.unmount())
    rootElement.remove()
  }
})

test('batch, free and TEE variants stay hidden until their filter is turned off', async () => {
  const ids = ['gate/model', 'gate/model:batch', 'gate/model:free', 'gate/model:tee']
  const rootElement = dom.document.createElement('div')
  const root = createRoot(rootElement as unknown as HTMLElement)

  dom.document.body.append(rootElement)
  Object.assign(dom, {
    api: {
      engineModels: async () => ({
        showNew: true,
        models: ids.map((id) => ({ id, visible: true })),
      }),
    },
  })
  const text = () => rootElement.querySelector('ul')?.textContent ?? ''
  const toggle = (label: string) =>
    [...rootElement.querySelectorAll('label')]
      .find((row) => row.textContent === label)
      ?.querySelector<HTMLButtonElement>('[role="switch"]')

  try {
    await act(async () =>
      root.render(<ConnectionModels instanceId="fixture-connection" teamId="team" />),
    )
    assert.match(text(), /gate\/model/)
    assert.doesNotMatch(text(), /:batch|:free|:tee/)
    assert.equal(toggle('Hide :batch')?.getAttribute('aria-checked'), 'true')
    await act(async () => toggle('Hide :batch')?.click())
    assert.match(text(), /gate\/model:batch/)
    assert.doesNotMatch(text(), /model:free|model:tee/)
    await act(async () => toggle('Hide :free and :tee')?.click())
    assert.match(text(), /gate\/model:free/)
    assert.match(text(), /gate\/model:tee/)
  } finally {
    await act(async () => root.unmount())
    rootElement.remove()
  }
})

test('the list opens on text models and each other type is one press away', async () => {
  const rows = [
    { id: 'lab/chat', visible: true },
    { id: 'lab/picture', visible: true, kind: 'image' },
    { id: 'lab/film', visible: true, kind: 'video' },
  ]
  const rootElement = dom.document.createElement('div')
  const root = createRoot(rootElement as unknown as HTMLElement)

  dom.document.body.append(rootElement)
  Object.assign(dom, { api: { engineModels: async () => ({ showNew: true, models: rows }) } })
  const text = () => rootElement.querySelector('ul')?.textContent ?? ''
  const type = (label: string) =>
    [...rootElement.querySelectorAll('[role="group"] button')].find(
      (row) => row.textContent === label,
    ) as HTMLButtonElement | undefined

  try {
    await act(async () =>
      root.render(<ConnectionModels instanceId="fixture-connection" teamId="team" />),
    )
    assert.deepEqual(
      [...rootElement.querySelectorAll('[role="group"] button')].map((row) => row.textContent),
      ['Text', 'Image', 'Video'],
    )
    assert.equal(type('Text')?.getAttribute('aria-pressed'), 'true')
    assert.equal(text(), 'lab/chat')
    await act(async () => type('Video')?.click())
    assert.equal(text(), 'lab/film')
  } finally {
    await act(async () => root.unmount())
    rootElement.remove()
  }
})

test('a list with only one type shows no type choice', async () => {
  const rootElement = dom.document.createElement('div')
  const root = createRoot(rootElement as unknown as HTMLElement)

  dom.document.body.append(rootElement)
  Object.assign(dom, {
    api: {
      engineModels: async () => ({ showNew: true, models: [{ id: 'lab/chat', visible: true }] }),
    },
  })
  try {
    await act(async () =>
      root.render(<ConnectionModels instanceId="fixture-connection" teamId="team" />),
    )
    assert.equal(rootElement.querySelector('[role="group"]'), null)
  } finally {
    await act(async () => root.unmount())
    rootElement.remove()
  }
})
