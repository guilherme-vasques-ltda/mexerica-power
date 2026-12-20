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
    const input = dialog.querySelector('input[type="datetime-local"]') as HTMLInputElement

    await act(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

      setter.call(input, '2020-01-01T09:00')
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
    })
    const submit = [...dialog.querySelectorAll('button')].find(
      (item) => item.textContent?.trim() === 'Snooze',
    )!

    await act(() => submit.click())
    await act(() => Promise.resolve())
    assert.match(dialog.textContent ?? '', /Choose a date in the future, up to one year ahead\./)
    const future = new Date(Date.now() + 86_400_000)
    const pad = (n: number) => String(n).padStart(2, '0')
    const value = `${future.getFullYear()}-${pad(future.getMonth() + 1)}-${pad(future.getDate())}T${pad(future.getHours())}:${pad(future.getMinutes())}`

    await act(() => {
      const setter = Object.getOwnPropertyDescriptor(dom.HTMLInputElement.prototype, 'value')!.set!

      setter.call(input, value)
      input.dispatchEvent(new dom.Event('input', { bubbles: true }) as never)
    })
    await act(() => submit.click())
    await act(() => Promise.resolve())
    assert.equal(picked.length, 2)
  } finally {
    await view.close()
  }
})
