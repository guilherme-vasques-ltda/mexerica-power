import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ComputerUseState } from '../../../shared/mexerica/computer-use'

const dom = new Window()
const pushes = new Set<(state: ComputerUseState) => void>()
const pause = mock(async () => ({ paused: true, active: false }))
const resume = mock(async () => ({ paused: false, active: false }))

for (const [key, value] of Object.entries({
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Event: dom.Event,
  Element: dom.Element,
  Node: dom.Node,
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })
Object.defineProperty(dom, 'api', {
  configurable: true,
  value: {
    mexericaComputerUse: async () => ({ paused: false, active: false }),
    mexericaPauseComputerUse: pause,
    mexericaResumeComputerUse: resume,
    onMexericaComputerUse: (cb: (state: ComputerUseState) => void) => {
      pushes.add(cb)

      return () => pushes.delete(cb)
    },
  },
})
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
mock.module('../../components/ui/toast', () => ({ toast: { apiError: mock() } }))

const { ComputerUseControl } = await import('./ComputerUseControl')

const push = (state: ComputerUseState) =>
  act(() => {
    for (const cb of pushes) cb(state)
  })

test('nothing shows while no bot uses the computer; Stop while one does; Resume while paused', async () => {
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(async () => {
    root.render(<ComputerUseControl />)
    await Promise.resolve()
  })
  assert.equal(container.textContent, '')

  await push({ paused: false, active: true })
  const stop = container.querySelector('button')

  assert.equal(stop?.textContent, 'Stop Agents')
  await act(async () => {
    stop?.click()
    await Promise.resolve()
  })
  assert.equal(pause.mock.calls.length, 1)
  assert.match(container.textContent ?? '', /Agents paused on this computer/)
  assert.equal(container.querySelector('[role="status"]') !== null, true)

  const again = container.querySelector('button')

  assert.equal(again?.textContent, 'Resume')
  await act(async () => {
    again?.click()
    await Promise.resolve()
  })
  assert.equal(resume.mock.calls.length, 1)
  assert.equal(container.textContent, '')
  await act(() => root.unmount())
})
