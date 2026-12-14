import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, writable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
dom.localStorage.setItem('nuphos.locale', 'en')
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
const { createRoot } = await import('react-dom/client')

let enabled = false

mock.module('./queries', () => ({ useProjectsAreaEnabled: () => enabled }))
const { useWorkspaceNavItems } = await import('./workspace-nav')

async function keys() {
  let seen: string[] = []
  const Probe = () => {
    seen = useWorkspaceNavItems('team-1').map((item) => item.key)

    return null
  }
  const host = document.createElement('div')
  const root = createRoot(host)

  await act(async () => root.render(createElement(Probe)))
  await act(async () => root.unmount())

  return seen
}

test('New Tab offers Projects first only while the server has the area', async () => {
  enabled = false
  const off = await keys()

  assert.ok(!off.includes('team.projects'))
  assert.ok(off.includes('team.browser'))
  enabled = true
  const on = await keys()

  assert.equal(on[0], 'team.projects')
  assert.deepEqual(on.slice(1), off)
})
