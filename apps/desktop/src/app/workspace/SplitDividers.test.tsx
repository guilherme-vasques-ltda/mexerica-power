import assert from 'node:assert/strict'

import { test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, useState } from 'react'

import type { SplitLayout } from './splitLayout'

const dom = new Window({ url: 'https://mexerica.local' })
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const key of Object.getOwnPropertyNames(dom))
  if (!(key in globalThis)) browser[key] = Reflect.get(dom, key)
for (const [key, value] of Object.entries(browser))
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value })

const { createRoot } = await import('react-dom/client')
const { SplitDividers } = await import('./SplitDividers')
const { paneRects } = await import('./splitLayout')

async function open(direction: 'row' | 'column') {
  let current: SplitLayout = { direction, children: [{ id: 'a' }, { id: 'b' }] }

  function Desk() {
    const [layout, setLayout] = useState(current)

    current = layout

    return (
      <div className="workspace-desk">
        <SplitDividers layout={layout} onLayoutChange={setLayout} />
      </div>
    )
  }

  const host = document.createElement('div')

  document.body.append(host)
  const root = createRoot(host)

  await act(async () => root.render(<Desk />))
  const divider = host.querySelector<HTMLElement>('[role="separator"]')!
  const send = (event: Event) => act(async () => void divider.dispatchEvent(event))

  host.querySelector('.workspace-desk')!.getBoundingClientRect = () => new DOMRect(0, 0, 1000, 600)

  return {
    press: (key: string) =>
      send(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true })),
    pointer: (type: string, clientX: number, clientY: number) =>
      send(new PointerEvent(type, { clientX, clientY, pointerId: 1, button: 0, bubbles: true })),
    doubleClick: () => send(new MouseEvent('dblclick', { bubbles: true, cancelable: true })),
    /** The first pane's share of the desk, in whole percent. */
    share: () => {
      const [first] = paneRects(current)

      return Math.round(direction === 'row' ? first.width : first.height)
    },
    close: async () => {
      await act(async () => root.unmount())
      host.remove()
    },
  }
}

for (const [direction, grow, shrink, across] of [
  ['row', 'ArrowRight', 'ArrowLeft', 'ArrowDown'],
  ['column', 'ArrowDown', 'ArrowUp', 'ArrowRight'],
] as const) {
  test(`the arrows along a ${direction} move its divider; Home, Enter and 0 even the panes`, async () => {
    const desk = await open(direction)

    await desk.press(grow)
    assert.equal(desk.share(), 55)
    await desk.press(across)
    assert.equal(desk.share(), 55)
    await desk.press(shrink)
    assert.equal(desk.share(), 50)
    for (const key of ['Home', 'Enter', '0']) {
      await desk.press(grow)
      assert.equal(desk.share(), 55)
      await desk.press(key)
      assert.equal(desk.share(), 50, key)
    }
    await desk.close()
  })
}

test('dragging a divider resizes the panes until release, and a double click evens them', async () => {
  const desk = await open('row')

  await desk.pointer('pointerdown', 500, 300)
  await desk.pointer('pointermove', 650, 300)
  assert.equal(desk.share(), 65)
  await desk.pointer('pointerup', 650, 300)
  await desk.pointer('pointermove', 800, 300)
  assert.equal(desk.share(), 65)
  await desk.doubleClick()
  assert.equal(desk.share(), 50)
  await desk.close()
})
