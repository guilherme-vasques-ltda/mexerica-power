import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act } from 'react'

import type { ConnectedApps } from '../../../shared/mexerica/connected-apps'

const dom = new Window()

for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  localStorage: { getItem: () => 'en', setItem: () => {} },
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  getComputedStyle: dom.getComputedStyle.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
}))
  Object.defineProperty(globalThis, key, { configurable: true, value })

const app = (id: string, over: object = {}) => ({
  id,
  app: `App ${id}`,
  destination: 'app.example',
  team: 'Orchard',
  bots: ['Sales', 'Support'],
  grantedAt: '2026-12-20T12:00:00Z',
  expiresAt: '2026-12-27T12:00:00Z',
  lastReadAt: null,
  ...over,
})
let server: ConnectedApps = { address: 'https://server.example/mexerica/mcp', connections: [] }
const revoke = mock(async (id: string) => {
  server = { ...server, connections: server.connections.filter((one) => one.id !== id) }
})

Object.assign(dom, {
  api: { mexericaConnectedApps: async () => server, mexericaRevokeConnectedApp: revoke },
})

const { createRoot } = await import('react-dom/client')
const { queryClient } = await import('../../lib/query/client')
const { ConnectedAppsSection } = await import('./ConnectedAppsSection')

async function shown(state: ConnectedApps, run: (settle: () => Promise<void>) => Promise<void>) {
  server = state
  queryClient.clear()
  const node = dom.document.createElement('div')
  const root = createRoot(node as unknown as HTMLElement)
  const settle = () => act(async () => new Promise((resolve) => setTimeout(resolve, 30)))

  dom.document.body.append(node)
  try {
    await act(async () => root.render(<ConnectedAppsSection userId="ana" />))
    await settle()
    await run(settle)
  } finally {
    await act(async () => root.unmount())
    node.remove()
  }
}

const text = () => dom.document.body.textContent
const buttons = (label: string) =>
  [...dom.document.querySelectorAll('button')].filter((one) => one.textContent.trim() === label)

test('each app shows what it reads, and its access ends only after the person confirms', () =>
  shown({ ...server, connections: [app('one'), app('two', { app: null })] }, async (settle) => {
    for (const part of [
      'https://server.example/mexerica/mcp',
      'App one',
      'An app',
      'Sales, Support',
    ])
      assert.ok(text().includes(part), part)
    await act(async () => buttons('Revoke access')[0]!.click())
    await settle()
    assert.equal(revoke.mock.calls.length, 0)
    assert.ok(text().includes('Revoke access for App one?'))
    await act(async () => buttons('Revoke access').at(-1)!.click())
    await settle()
    assert.deepEqual(revoke.mock.calls, [['one']])
    assert.ok(!text().includes('App one'))
    assert.ok(text().includes('An app'))
  }))

test('with new connections off, the list stays and there is no address to paste', () =>
  shown({ address: null, connections: [app('one')] }, async () => {
    assert.ok(text().includes('This server is not accepting new connections.'))
    assert.equal(buttons('Copy').length, 0)
    assert.equal(buttons('Revoke access').length, 1)
  }))

test('legacy tools show delegated actions and the scope of disconnect', () =>
  shown(
    {
      address: null,
      connections: [],
      tools: [
        {
          legacy: true,
          id: 'legacy:mcp_x',
          app: 'Editor',
          destination: 'localhost',
          lastUsedAt: '2026-12-20T12:00:00Z',
        },
      ],
    },
    async (settle) => {
      assert.ok(text().includes('approve actions'))
      assert.ok(text().includes('Last used'))
      await act(async () => buttons('Revoke access')[0]!.click())
      await settle()
      assert.ok(text().includes('all sessions for this MCP client'))
    },
  ))
