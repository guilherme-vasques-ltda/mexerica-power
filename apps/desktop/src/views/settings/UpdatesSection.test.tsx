// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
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

const ready = { kind: 'ready', version: '2.0.0', installerUrl: null }
let updater: { kind: string } = ready
let installs = 0
let autoInstall: { enabled: boolean; checks?: boolean } = { enabled: true }
const opened: string[] = []

// `api` calls through to the preload bridge.
Reflect.set(dom, 'api', {
  appGetVersion: () => Promise.resolve('1.0.0'),
  updaterCheck: () => Promise.resolve(),
  updaterGetAutoInstall: () => Promise.resolve(autoInstall),
  appOpenExternal: (url: string) => {
    opened.push(url)

    return Promise.resolve()
  },
  updaterInstall: () => {
    installs += 1

    return Promise.resolve()
  },
})
mock.module('../../components/useReadyUpdate', () => ({
  useUpdaterState: () => updater,
}))

const { UpdatesSection } = await import('./UpdatesSection')
const { createRoot } = await import('react-dom/client')

const click = (element: Element | undefined) =>
  act(async () => {
    element?.dispatchEvent(new dom.MouseEvent('click', { bubbles: true }) as unknown as Event)
    await new Promise((resolve) => setTimeout(resolve, 0))
  })

test('Restart now asks first, and only confirming restarts', async () => {
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(createElement(UpdatesSection))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const restart = [...container.querySelectorAll('button')].find(
      (button) => button.textContent === 'Restart now',
    )

    await click(restart as unknown as Element)
    assert.equal(installs, 0)
    const dialog = dom.document.querySelector('[role="alertdialog"]')

    assert.match(dialog?.textContent ?? '', /Update ready/)
    assert.match(dialog?.textContent ?? '', /Agents and jobs on this computer stop/)
    const update = [...(dialog?.querySelectorAll('button') ?? [])].find(
      (button) => button.textContent === 'Restart now',
    )

    await click(update as unknown as Element)
    assert.equal(installs, 1)
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})

test('with another server it says there is no check and offers the download', async () => {
  const container = dom.document.createElement('div')

  autoInstall = { enabled: true, checks: false }
  updater = { kind: 'idle' }
  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  try {
    await act(async () => {
      root.render(createElement(UpdatesSection))
      await new Promise((resolve) => setTimeout(resolve, 0))
    })
    const text = container.textContent ?? ''

    assert.match(text, /does not look for updates/)
    assert.doesNotMatch(text, /in the background|Install updates automatically|Restart/)
    const buttons = [...container.querySelectorAll('button')]

    assert.deepEqual(
      buttons.map((button) => button.textContent),
      ['Download installer'],
    )
    await click(buttons[0] as unknown as Element)
    assert.deepEqual(opened, ['https://www.mexerica.app'])
  } finally {
    autoInstall = { enabled: true }
    updater = ready
    await act(() => root.unmount())
    container.remove()
  }
})
