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

const { DirectorInterval } = await import('./DirectorInterval')
const { createRoot } = await import('react-dom/client')

async function mount(value: number, busy = false) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const saves: number[] = []
  const onSave = (next: number) => saves.push(next)

  await act(() => root.render(createElement(DirectorInterval, { value, busy, onSave })))
  const button = (name: string) => {
    const item = [...container.querySelectorAll('button')].find((el) => el.textContent === name)

    assert.ok(item, name)

    return item
  }
  const press = (name: string) => act(() => button(name).click())
  const type = (minutes: string) =>
    act(() => {
      const input = container.querySelector('input')
      const set = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

      assert.ok(input && set)
      set.call(input, minutes)
      input.dispatchEvent(new dom.Event('input', { bubbles: true }))
    })
  const key = (name: string) =>
    act(() => {
      const input = container.querySelector('input')

      assert.ok(input)
      input.dispatchEvent(new dom.KeyboardEvent('keydown', { key: name, bubbles: true }))
    })

  return { container, saves, button, press, type, key, unmount: () => act(() => root.unmount()) }
}

test('all intervals are visible and clicking a different preset writes just once', async () => {
  const ui = await mount(60)

  assert.equal(ui.container.querySelectorAll('button').length, 8)
  assert.equal(ui.button('1 h').getAttribute('aria-pressed'), 'true')
  await ui.press('1 h')
  await ui.press('15 min')
  assert.deepEqual(ui.saves, [15])
  await ui.unmount()
})

test('custom minutes need an explicit save and respect the server bounds', async () => {
  const ui = await mount(10)

  await ui.press('Custom')
  for (const invalid of ['4', '5.5', '1441', '']) {
    await ui.type(invalid)
    assert.equal(ui.button('Save').disabled, true)
    await ui.key('Enter')
  }
  await ui.type('1440')
  await ui.key('Enter')
  assert.deepEqual(ui.saves, [1440])
  assert.equal(ui.container.querySelector('input'), null)
  await ui.unmount()
})

test('custom time remains editable and Escape restores focus without saving', async () => {
  const ui = await mount(37)

  await ui.press('37 min')
  await ui.type('47')
  await ui.key('Escape')
  assert.equal(dom.document.activeElement === ui.button('37 min'), true)
  await ui.press('37 min')
  assert.equal(ui.container.querySelector('input')?.value, '37')
  await ui.type('21')
  await ui.press('Save')
  assert.deepEqual(ui.saves, [21])
  await ui.unmount()
})

test('no interaction submits another interval during a write', async () => {
  const ui = await mount(60, true)

  await ui.press('10 min')
  await ui.press('Custom')
  assert.equal(ui.container.querySelector('input'), null)
  assert.deepEqual(ui.saves, [])
  await ui.unmount()
})
