import assert from 'node:assert/strict'

import { jest, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

const reads: string[] = []
let connections = true
const windowApi = {
  atlasCatalogCapabilities: async () => {
    reads.push('capabilities')

    return { catalog: true, connections }
  },
  atlasCatalogServices: async () => {
    reads.push('services')

    return {
      items: [{ slug: 'miro', name: 'Miro', authState: 'composio_managed' }],
      nextCursor: null,
    }
  },
}

const { queryClient } = await import('../../lib/query/client')
const { useCatalogAhead } = await import('./use-catalog-list')

/** Mounts the hook as the app's rail does, with the storage given, and lets a second go by. */
async function openApp(saved: Record<string, string> = {}) {
  queryClient.clear()
  reads.length = 0
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    localStorage: dom.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  for (const [key, value] of Object.entries(saved)) dom.localStorage.setItem(key, value)
  const { createRoot } = await import('react-dom/client')
  const root = createRoot(dom.document.createElement('div') as unknown as HTMLElement)
  const Rail = () => {
    useCatalogAhead('team')

    return null
  }

  jest.useFakeTimers()
  await act(() => root.render(createElement(Rail)))
  assert.deepEqual(reads, [])
  jest.advanceTimersByTime(1000)
  jest.useRealTimers()
  await act(() => new Promise((done) => setTimeout(done, 20)))
  await act(() => root.unmount())

  return dom.localStorage.getItem('mexerica.catalog-index.v1:team')
}

test('a computer that never saved the catalog reads it soon after the app opens', async () => {
  assert.match((await openApp()) ?? '', /miro/)
  assert.deepEqual(reads, ['capabilities', 'services'])
})

test('a computer with a saved catalog reads nothing ahead', async () => {
  const saved = JSON.stringify({ items: [], savedAt: 1 })

  assert.equal(await openApp({ 'mexerica.catalog-index.v1:team': saved }), saved)
  assert.deepEqual(reads, [])
})

test('a server without the catalog is not asked for its list', async () => {
  connections = false
  assert.equal(await openApp(), null)
  assert.deepEqual(reads, ['capabilities'])
  connections = true
})
