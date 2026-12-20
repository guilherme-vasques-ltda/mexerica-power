import assert from 'node:assert/strict'

import { beforeEach, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()
const browser: Record<string, unknown> = {
  window: dom,
  navigator: dom.navigator,
  document: dom.document,
  localStorage: dom.localStorage,
  IS_REACT_ACT_ENVIRONMENT: true,
}

for (const name of Object.getOwnPropertyNames(dom))
  if (!(name in globalThis)) browser[name] = Reflect.get(dom, name)
for (const [name, value] of Object.entries(browser))
  Object.defineProperty(globalThis, name, { configurable: true, writable: true, value })

dom.localStorage.setItem('nuphos.locale', 'en')

const { snoozeTimes } = await import('./snooze')
const { SnoozeMenu } = await import('./SnoozeMenu')
const { datetimeLocalValue } = await import('../../mexerica/conversation-lifecycle/snooze')
const { createRoot } = await import('react-dom/client')

async function render(onSnooze: (until: Date) => void) {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(SnoozeMenu, { className: 'pill', onSnooze })))

  return {
    container,
    close: async () => {
      await act(() => root.unmount())
      container.remove()
      dom.document.body.innerHTML = ''
    },
  }
}

const menuItem = (label: string) =>
  [...dom.document.querySelectorAll('[role="menuitem"]')].find(
    (item) => item.textContent?.trim() === label,
  ) as HTMLElement | undefined

beforeEach(() => {
  dom.document.body.innerHTML = ''
  dom.localStorage.clear()
  dom.localStorage.setItem('nuphos.locale', 'en')
})

test('SnoozeMenu offers the shared presets and a custom date and time', async () => {
  const picked: Date[] = []
  const view = await render((until) => picked.push(until))

  try {
    const trigger = [...view.container.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === 'Snooze',
    )!

    await act(() => trigger.click())
    await act(() => Promise.resolve())
    for (const { label } of snoozeTimes(new Date())) assert.ok(menuItem(label), label)
    assert.ok(menuItem('Pick date and time…'))
    await act(() => menuItem('1 hour')!.click())
    await act(() => Promise.resolve())
    assert.equal(picked.length, 1)
    assert.ok(picked[0]!.getTime() > Date.now() - 1000)
    await act(() => trigger.click())
    await act(() => Promise.resolve())
    await act(() => menuItem('Pick date and time…')!.click())
    await act(() => Promise.resolve())
    const dialog = dom.document.querySelector('[role="dialog"]') as HTMLElement

    assert.match(dialog.textContent ?? '', /Snooze until/)
    const input = dialog.querySelector<HTMLInputElement>('input[type="date"]')
    const minute = dialog.querySelector<HTMLElement>('[role="combobox"][aria-label="Minute"]')
    const submit = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')

    assert.ok(input)
    assert.ok(minute)
    assert.ok(submit)
    assert.ok(dialog.querySelector('[role="combobox"][aria-label="Hour"]'))
    const setDay = (value: string) =>
      act(() => {
        const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')?.set

        assert.ok(setter)
        setter.call(input, value)
        input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
      })

    await setDay('2020-01-01')
    await act(() => submit.click())
    await act(() => Promise.resolve())
    assert.match(dialog.textContent ?? '', /Choose a date in the future, up to one year ahead\./)
    assert.equal(picked.length, 1)
    const future = new Date()

    future.setDate(future.getDate() + 2)
    const day = datetimeLocalValue(future).slice(0, 10)

    await setDay(day)
    await act(() => minute.click())
    const option = [...dom.document.querySelectorAll('[role="option"]')].find(
      (item) => item.textContent?.trim() === '37',
    )

    assert.ok(option)
    await act(() => option.click())
    await act(() => submit.click())
    await act(() => Promise.resolve())
    assert.equal(picked.length, 2)
    assert.equal(datetimeLocalValue(picked[1]), `${day}T09:37`)
  } finally {
    await view.close()
  }
})
