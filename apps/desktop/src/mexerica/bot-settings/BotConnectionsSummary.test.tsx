import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { ConnectionPolicyEntry } from '../connection-policy-contract'

const opened: unknown[][] = []
const written: unknown[] = []

mock.module('./openBotEditor', () => ({
  openBotEditor: (...args: unknown[]) => opened.push(args),
}))
mock.module('../../components/ui/toast', () => ({
  toast: { error: () => {}, apiError: () => {}, success: () => {} },
}))

const entry = (
  connection: string,
  mode: ConnectionPolicyEntry['policy']['mode'],
  over: Partial<ConnectionPolicyEntry> = {},
): ConnectionPolicyEntry => ({
  connection,
  source: 'composio',
  service: 'notion',
  name: `ana+${connection}@example.test`,
  account: `ana+${connection}@example.test`,
  reach: 'dispatch',
  applicableEffects: ['read', 'create', 'edit', 'delete'],
  policy: { mode, effects: mode === 'selected' ? ['read'] : [], revision: 1 },
  ...over,
})
const server = { source: 'mcp', service: 'mcp', account: null } as const

const { BotConnectionsSummary } = await import('./BotConnectionsSummary')
const { GOOGLE_SLUGS } = await import('../composio/catalog-dedupe')
const { queryClient } = await import('../../lib/query/client')

async function render(connections: ConnectionPolicyEntry[]) {
  const dom = new Window()
  const api = {
    atlasConnectionPolicies: async () => ({ version: 1, connections }),
    atlasWriteConnectionPolicy: async (...args: unknown[]) => {
      written.push(args)
    },
    atlasCatalogServices: async () => ({
      items: [{ slug: 'notion', name: 'Notion', logoUrl: null }],
      nextCursor: null,
    }),
  }
  const values = {
    window: Object.assign(dom, { api }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  queryClient.clear()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)
  const settle = () => act(() => new Promise<void>((done) => setTimeout(done, 30)))

  await act(() => root.render(createElement(BotConnectionsSummary, { teamId: 't', botId: 'b' })))
  await settle()

  return {
    container,
    press: async (label: string) => {
      const button = [...container.querySelectorAll('button')].find((each) =>
        each.textContent.includes(label),
      )

      assert.ok(button, label)
      await act(() => button.click())
      await settle()
    },
    rows: () => [...container.querySelectorAll('li')].map((row) => row.textContent),
    unmount: () => act(() => root.unmount()),
  }
}

test('starts folded, and opens to short names with no e-mail, permission or control', async () => {
  const view = await render([
    entry('1', 'all'),
    entry('2', 'selected'),
    entry('3', 'none', { service: 'slack' }),
    entry('4', 'unset', { service: 'hubspot' }),
    entry('5', 'all', { ...server, name: 'Docs server' }),
    entry('6', 'none', { ...server, name: 'Closed server' }),
  ])

  assert.deepEqual(view.rows(), [])
  await view.press('Connections')
  assert.deepEqual(view.rows().sort(), ['Docs server', 'Notion'])
  assert.doesNotMatch(view.container.textContent, /@example/u)
  assert.equal(view.container.querySelector('input, [role="group"], [role="switch"]'), null)
  assert.equal(view.container.querySelectorAll('button').length, 2)
  assert.deepEqual(written, [])
  await view.unmount()
})

test('a service connected in two ways is one row, and counts once', async () => {
  const google = (slug: string, personal: string) => [
    entry(`composio-${slug}`, 'all', { service: slug }),
    entry(`personal-${slug}`, 'all', { source: 'personal', service: personal }),
  ]
  const view = await render(
    Object.entries(GOOGLE_SLUGS).flatMap(([personal, slug]) => google(slug, personal)),
  )
  const services = Object.keys(GOOGLE_SLUGS).length

  assert.match(view.container.textContent, new RegExp(`Connections${String(services)}$`, 'u'))
  await view.press('Connections')
  assert.equal(view.rows().length, services)
  await view.unmount()
})

test('with nothing allowed, it tells a choice made from one still to make', async () => {
  const closed = await render([entry('1', 'none')])

  await closed.press('Connections')
  assert.match(closed.container.textContent, /No connection allowed for this Agent\./u)
  await closed.unmount()
  const waiting = await render([entry('1', 'none'), entry('2', 'unset')])

  await waiting.press('Connections')
  assert.match(waiting.container.textContent, /No connection chosen for this Agent yet\./u)
  await waiting.unmount()
})

test('its link opens this Bot’s Connections in Settings', async () => {
  const view = await render([entry('1', 'none')])

  await view.press('Connections')
  await view.press('See the Agent’s connections')
  assert.deepEqual(opened, [['b', 'connections']])
  await view.unmount()
})

test('with no connection to manage, or an older server, nothing shows', async () => {
  const view = await render([])

  assert.equal(view.container.textContent, '')
  await view.unmount()
})
