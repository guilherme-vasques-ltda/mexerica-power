import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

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

type Status = {
  installed: boolean
  connected: boolean
  mac: boolean
  foreground: boolean
  accessibility: boolean
}

const base: Status = {
  installed: true,
  connected: false,
  mac: true,
  foreground: false,
  accessibility: false,
}
/** What the main process answers on each call, in order; the last one repeats. */
let answers: Status[] = []
const calls: string[] = []
const next = () => (answers.length > 1 ? answers.shift() : answers[0])

mock.module('../../api', () => ({
  api: {
    nativeControl: async (action: string) => {
      calls.push(action)

      return next()
    },
    appRelaunch: async () => {
      calls.push('relaunch')
    },
    appRevealMacApp: async () => {
      calls.push('reveal')
    },
  },
}))
mock.module('../../components/ui/toast', () => ({ toast: { apiError: () => null } }))

Object.assign(dom, { api: { nativeControl: () => null } })

const { NativeControlSection } = await import('./NativeControlSection')
const { createRoot } = await import('react-dom/client')

async function render() {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() => root.render(createElement(NativeControlSection)))
  const labels = () => [...container.querySelectorAll('button')].map((b) => b.textContent)
  const click = (label: string) => {
    const button = [...container.querySelectorAll('button')].find((b) => b.textContent === label)

    assert.ok(button, `no ${label} button in ${container.textContent}`)

    return act(() => button.click())
  }

  return { container, labels, click, unmount: () => act(() => root.unmount()) }
}

const wait = (ms: number) => act(() => new Promise((resolve) => setTimeout(resolve, ms)))

test('a Mac that already allowed Accessibility shows it on, without asking again', async () => {
  answers = [{ ...base, accessibility: true }]
  const view = await render()

  assert.match(view.container.textContent, /Accessibility: On/)
  assert.ok(!view.labels().includes('Ask for access'))
  assert.doesNotMatch(view.container.textContent, /quit and reopen/)
  await view.unmount()
})

test('the grant shows up by itself once macOS reports it, and the restart help goes away', async () => {
  answers = [base, base, { ...base, accessibility: true }]
  calls.length = 0
  const view = await render()

  assert.match(view.container.textContent, /Accessibility: Off/)
  assert.match(view.container.textContent, /If it still shows Off, quit and reopen Mexerica/)
  assert.ok(!view.labels().includes('Quit and reopen Mexerica'))

  assert.doesNotMatch(view.container.textContent, /If an old Mexerica is listed/)
  await view.click('Ask for access')
  assert.match(
    view.container.textContent,
    /If an old Mexerica is listed, select it and click − to remove it/,
  )
  assert.deepEqual(
    view.labels().filter((label) => label !== 'Allow foreground keyboard input'),
    [
      'Open extension folder',
      'Copy pairing invitation',
      'Ask for access',
      'Quit and reopen Mexerica',
      'Show Mexerica in Finder',
    ],
  )
  await view.click('Show Mexerica in Finder')
  await view.click('Quit and reopen Mexerica')
  assert.deepEqual(calls.slice(1), ['accessibility', 'reveal', 'relaunch'])

  await wait(1_700)
  assert.match(view.container.textContent, /Accessibility: On/)
  assert.ok(!view.labels().includes('Ask for access'))
  assert.ok(!view.labels().includes('Quit and reopen Mexerica'))
  await view.unmount()
})

test('a disconnected Chrome profile explains how to connect, a connected one does not', async () => {
  answers = [base]
  const off = await render()

  assert.match(off.container.textContent, /Disconnected/)
  assert.match(off.container.textContent, /paste it in the extension within 60 seconds/)
  assert.match(off.container.textContent, /lasts up to 15 minutes/)
  await off.unmount()

  answers = [{ ...base, connected: true }]
  const on = await render()

  assert.match(on.container.textContent, /Connected/)
  assert.doesNotMatch(on.container.textContent, /within 60 seconds/)
  assert.ok(on.labels().includes('Disconnect'))
  await on.unmount()
})

test('off macOS there is no keyboard section', async () => {
  answers = [{ ...base, mac: false }]
  const view = await render()

  assert.doesNotMatch(view.container.textContent, /macOS keyboard control/)
  await view.unmount()
})
