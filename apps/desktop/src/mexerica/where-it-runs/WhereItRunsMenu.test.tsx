import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const globals: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis) && !(key in globals)) globals[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(globals))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { WhereItRunsMenu } = await import('./WhereItRunsMenu')

const places = [
  { id: 'a', kind: 'other' as const, name: 'Studio', runtimeId: 'r-a' },
  { id: 'b', kind: 'cloud' as const, name: 'Cloud', disabledReason: 'Turned off' },
]
const body = dom.document.body
const items = () => [...body.querySelectorAll('[role="menuitem"]')]
const settle = () => act(() => new Promise<void>((resolve) => setTimeout(resolve, 20)))

async function open(list: Parameters<typeof WhereItRunsMenu>[0]['places'] = places) {
  const picked: string[] = []
  let settings = 0
  const container = dom.document.createElement('div')

  body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(WhereItRunsMenu, {
        current: { kind: 'this', name: 'Laptop' },
        places: list,
        itemLabel: (place) => `Move to ${place.name}`,
        onPick: (place) => picked.push(place.id),
        onSettings: () => settings++,
        open: true,
        onOpenChange: () => {},
      }),
    ),
  )
  await settle()

  return {
    picked,
    settings: () => settings,
    trigger: container.querySelector('button'),
    close: async () => {
      await act(() => root.unmount())
      container.remove()
    },
  }
}

test('the chip names the computer and lists where the conversation can go', async () => {
  const menu = await open()

  try {
    assert.equal(menu.trigger?.getAttribute('aria-label'), 'Runs on Laptop')
    assert.match(menu.trigger?.textContent ?? '', /Laptop/u)
    assert.deepEqual(
      items().map((item) => item.textContent),
      ['Move to Studio', 'Move to CloudTurned off'],
    )
    await act(() => (items()[0] as unknown as HTMLElement).click())
    assert.deepEqual(menu.picked, ['a'])
  } finally {
    await menu.close()
  }
})

test('a place that cannot be picked stays reachable by keyboard and picks nothing', async () => {
  const menu = await open()

  try {
    const off = items()[1] as unknown as HTMLElement

    assert.equal(off.getAttribute('aria-disabled'), 'true')
    assert.equal(off.hasAttribute('data-disabled'), false)
    await act(() => off.focus())
    assert.equal(document.activeElement, off)
    await act(() => off.click())
    assert.deepEqual(menu.picked, [])
  } finally {
    await menu.close()
  }
})

test('with no other computer it says so and opens Computers', async () => {
  const menu = await open([])

  try {
    assert.match(body.textContent, /No other computer connected/u)
    await act(() => (items()[0] as unknown as HTMLElement).click())
    assert.equal(menu.settings(), 1)
  } finally {
    await menu.close()
  }
})
