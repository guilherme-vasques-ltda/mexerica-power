import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ComponentStatus } from '../../../shared/mexerica/plugin-components'

const dom = new Window()

for (const key of Object.getOwnPropertyNames(dom)) {
  if (!(key in globalThis))
    Object.defineProperty(globalThis, key, {
      configurable: true,
      writable: true,
      value: Reflect.get(dom, key),
    })
}
Object.defineProperty(globalThis, 'window', { configurable: true, value: dom })
Object.defineProperty(globalThis, 'navigator', { configurable: true, value: dom.navigator })
Object.assign(globalThis, { IS_REACT_ACT_ENVIRONMENT: true })
dom.localStorage.setItem('nuphos.locale', 'en')

let server = 'ready'
let retried = 0
const refetch = () => {
  retried += 1
}

mock.module('./queries', () => ({
  usePlugins: () => ({
    data: server === 'services' ? undefined : { destinations: [], plans: [], providers: ['capy'] },
    error: server === 'services' ? new Error('offline') : null,
    isPending: false,
    refetch,
    mutation: { isPending: false, error: false },
  }),
  usePluginCatalog: () => ({
    data: { available: false },
    isPending: server === 'loading',
    isError: server === 'catalog',
    refetch,
  }),
}))
mock.module('../projects/queries', () => ({ useServerProjects: () => [] }))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({ data: [] }),
}))
mock.module('../../app/workspace/openInApp', () => ({ openInApp: () => undefined }))

const { createRoot } = await import('react-dom/client')
const { PluginsPage } = await import('./PluginsPage')

test('updates wait for local and server reads, preserve services and prefer new events to stale replies', async () => {
  const first = Promise.withResolvers<ComponentStatus[]>()
  const second = Promise.withResolvers<ComponentStatus[]>()
  let reads = 0
  let push!: (items: ComponentStatus[]) => void

  Object.assign(dom, {
    api: {
      mexericaComponents: () => (++reads === 1 ? first.promise : second.promise),
      onMexericaComponents: (cb: typeof push) => {
        push = cb

        return () => {}
      },
      mexericaComponentsCheck: async () => [],
    },
  })
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const render = () =>
    act(() =>
      root.render(
        createElement(PluginsPage, { teamId: 'team', userId: 'ana', onSelectPage: () => {} }),
      ),
    )
  const click = async (name: string) => {
    const button = [...container.querySelectorAll('button')].find((el) =>
      el.textContent?.startsWith(name),
    )

    assert.ok(button)
    await act(async () => {
      button.click()
    })
  }
  const text = () => container.textContent ?? ''
  const count = () =>
    container.querySelector('[role="tab"][aria-selected="true"] .plugin-tab-count')?.textContent
  const unknown = () => {
    assert.equal(count(), undefined)
    assert.doesNotMatch(text(), /Everything is up to date/)
  }

  try {
    await render()
    await click('Updates')
    unknown()
    assert.match(text(), /Checking…/)
    assert.doesNotMatch(text(), /You choose which Agents/)
    await act(async () => {
      first.reject(new Error('offline'))
    })
    unknown()
    assert.match(text(), /Could not check for updates/)
    await click('Available')
    assert.match(text(), /Capy/)
    unknown()
    await click('Updates')
    await click('Try again')
    assert.equal(reads, 2)
    assert.equal(retried, 0)
    unknown()
    const installed = { id: 'wacli' as const, installed: '1.0.0' }

    await act(() => push([{ ...installed, busy: 'check' }]))
    unknown()
    await act(() => push([{ ...installed, latest: '2.0.0' }]))
    await act(async () => {
      second.resolve([])
    })
    assert.equal(count(), '1')
    assert.match(text(), /wacli/)
    await act(() => push([{ ...installed, problem: 'download' }]))
    unknown()
    await click('Try again')
    assert.equal(count(), '0')
    assert.match(text(), /Everything is up to date/)
    for (server of ['loading', 'services', 'catalog']) {
      await render()
      unknown()
      if (server !== 'loading') await click('Try again')
    }
    assert.equal(retried, 2)
    server = 'ready'
    await render()
    assert.equal(count(), '0')
  } finally {
    await act(() => root.unmount())
    container.remove()
  }
})
