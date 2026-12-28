import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { UpdaterState } from '../../types'

const browser = new Window()

Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  IS_REACT_ACT_ENVIRONMENT: true,
})
for (const key of Object.getOwnPropertyNames(browser))
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, { configurable: true, value: Reflect.get(browser, key) })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: browser.navigator })
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: browser.localStorage,
})

let state: UpdaterState = { kind: 'idle' }
let restarts = 0

mock.module('../../components/useReadyUpdate', () => ({ useUpdaterState: () => state }))
Reflect.set(browser, 'api', {
  updaterInstall: async () => {
    restarts += 1
  },
})

const { RestartUpdateNotice } = await import('./RestartUpdateNotice')
const { updateRailStatus } = await import('./updateRailStatus')
const { createRoot } = await import('react-dom/client')

test('the rail distinguishes every update state, including a failed installation', () => {
  assert.equal(updateRailStatus(state), null)
  assert.equal(updateRailStatus({ kind: 'available', version: '1.0.0' })?.label, 'Update available')
  assert.match(
    updateRailStatus({
      kind: 'downloading',
      version: '1.0.0',
      total: 10,
      transferred: 4,
      bytesPerSecond: 1,
    })?.label ?? '',
    /40%/,
  )
  assert.equal(
    updateRailStatus({ kind: 'ready', version: '1.0.0', installerUrl: null })?.ready,
    true,
  )
  assert.equal(
    updateRailStatus({ kind: 'ready', version: '1.0.0', installerUrl: 'https://example.test' })
      ?.error,
    true,
  )
  assert.equal(updateRailStatus({ kind: 'error' })?.error, true)
  assert.equal(updateRailStatus({ kind: 'withdrawn', version: '1.0.0' })?.error, true)
})

test('Later hides the same version without restarting; a new version can show again', async () => {
  const host = browser.document.createElement('div')

  browser.document.body.append(host)
  const render = () => createRoot(host as unknown as HTMLElement)
  let root = render()
  const update = async (value: UpdaterState) => {
    state = value
    await act(() => root.render(createElement(RestartUpdateNotice)))
  }
  const ready = { kind: 'ready', version: '1.0.0', installerUrl: null } as const
  const click = (label: string) =>
    act(async () => {
      const button = [...host.querySelectorAll('button')].find((el) => el.textContent === label)

      assert.ok(button, label)
      button.click()
    })

  try {
    await update({ kind: 'available', version: ready.version })
    assert.equal(host.textContent, '')
    await update(ready)
    assert.match(host.textContent, /Update ready/)
    await click('Later')
    assert.equal(restarts, 0)
    assert.equal(host.textContent, '')
    await act(() => root.unmount())
    root = render()
    await update(ready)
    assert.equal(host.textContent, '')
    // Put away as ready, it is still said when it is withdrawn.
    await update({ kind: 'withdrawn', version: ready.version })
    assert.match(host.textContent, /no longer offered.*when you quit/)
    await click('OK')
    assert.equal(host.textContent, '')
    await update({ ...ready, version: '1.0.1' })
    await click('Restart now')
    assert.equal(restarts, 1)
    await update({ ...ready, version: '1.0.2', installerUrl: 'https://example.test' })
    assert.equal(host.textContent, '')
  } finally {
    await act(() => root.unmount())
    host.remove()
  }
})
