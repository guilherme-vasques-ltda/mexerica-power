// Mexerica: the shared list is read again as soon as an agent of this computer connects.
import assert from 'node:assert/strict'

import { spyOn, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { LocalRuntimeState } from '../api'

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

const { createRoot } = await import('react-dom/client')
const { api } = await import('../api')
const { RUNTIME_INSTANCES_CHANGED } = await import('./useRuntimeInstances')
const { useLocalRuntimeState } = await import('./useLocalRuntimeState')

const added = (online: boolean) =>
  ({ agents: {}, instances: [{ instanceId: 'added', online }] }) as unknown as LocalRuntimeState

test('an added agent that connects has the list read again', async () => {
  let push!: (state: LocalRuntimeState) => void
  let reads = 0

  spyOn(api, 'localRuntimeGetState').mockResolvedValue(added(false))
  spyOn(api, 'onLocalRuntimeState').mockImplementation((listener) => {
    push = listener

    return () => {}
  })
  const root = createRoot(document.createElement('div'))

  function Reader() {
    useLocalRuntimeState()

    return null
  }

  await act(async () => root.render(createElement(Reader)))
  await new Promise((done) => setTimeout(done, 1_100))
  window.addEventListener(RUNTIME_INSTANCES_CHANGED, () => reads++)
  await act(async () => push(added(false)))
  await new Promise((done) => setTimeout(done, 20))
  assert.equal(reads, 0, 'nothing changed')
  await act(async () => push(added(true)))
  await new Promise((done) => setTimeout(done, 20))
  assert.equal(reads, 1)
  await act(() => root.unmount())
})
