import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CatalogConnection } from './contract'

type Policy = { mode: string; effects: string[]; revision: number }

const added: unknown[] = []
const writes: unknown[] = []
let rows: CatalogConnection[] = []
let view = { mode: 'selected', revision: 0 }
let policies: Record<string, Policy> = {}
let failing = false
const toConfirm = [
  { sessionId: 'ana', title: 'Ana', madeByOwner: true },
  { sessionId: 'bia', title: 'Bia', madeByOwner: false },
]
let listFailing = false

mock.module('../../api', () => ({
  api: {
    atlasCatalogConnections: async () => rows,
    atlasConnectionNames: async () => [],
    atlasConnectionPolicies: async (_team: string, botId: string) => ({
      version: 1,
      connections: rows.map(({ id }) => ({
        connection: 'composio:' + id,
        source: 'composio',
        service: 'notes_app',
        name: 'Notes',
        account: null,
        reach: 'dispatch',
        applicableEffects: ['read', 'create', 'edit', 'delete'],
        policy: policies[botId] ?? { mode: 'unset', effects: [], revision: 0 },
      })),
    }),
    mexericaBotsToConfirm: async () => {
      if (listFailing) throw new Error('offline')

      return { version: 'v1', bots: toConfirm }
    },
    mexericaBotAccess: async () => {
      if (failing) throw new Error('offline')

      return view
    },
    mexericaWriteBotAccess: async (...args: unknown[]) => {
      writes.push(args)

      return { ...view, revision: view.revision + 1 }
    },
  },
}))
mock.module('../../components/ui/toast', () => ({
  toast: { error: () => undefined, apiError: () => undefined, success: () => undefined },
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  useAgentSessions: () => ({
    data: [
      { sessionId: 'ana', title: 'Ana', avatar: 'robot', isOwner: true },
      { sessionId: 'bia', title: 'Bia', avatar: 'robot', isOwner: true },
      { sessionId: 'other', title: 'Of someone else', avatar: 'robot', isOwner: false },
    ],
  }),
}))
mock.module('../../components/channels/channelParts', () => ({
  ChatIcon: (props: { title: string }) => createElement('i', { 'data-face': props.title }),
}))
mock.module('./ConnectionLogo', () => ({ ConnectionLogo: () => null }))
mock.module('../connectors/ConnectorSkills', () => ({ ConnectorSkills: () => null }))

const { CatalogServicePage } = await import('./CatalogServicePage')
const { queryClient } = await import('../../lib/query/client')
const account: CatalogConnection = {
  id: 'c1',
  toolkit: 'notes_app',
  serviceName: 'Notes',
  status: 'active',
  displayName: 'Notes',
  name: null,
  number: null,
}
const wait = () => new Promise((resolve) => setTimeout(resolve, 30))

async function render(botAccess = true) {
  const dom = new Window()

  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    MutationObserver: dom.MutationObserver,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }))
    Object.defineProperty(globalThis, key, { configurable: true, value })
  queryClient.clear()
  added.length = 0
  writes.length = 0
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(CatalogServicePage, {
        teamId: 'team',
        caps: { catalog: true, connections: true, ...(botAccess ? { botAccess: true } : {}) },
        slug: 'notes_app',
        name: 'Notes',
        keyed: false,
        busy: false,
        onAdd: (bots) => added.push(bots),
      }),
    ),
  )
  await act(wait)
  const click = async (element: unknown) => {
    assert.ok(element)
    await act(async () => {
      ;(element as HTMLElement).click()
      await wait()
    })
  }
  const named = (selector: string, text: string) =>
    [...dom.document.querySelectorAll(selector)].find(
      (each) => (each.getAttribute('aria-label') ?? each.textContent ?? '').trim() === text,
    )

  return {
    text: () => dom.document.body.textContent ?? '',
    press: (text: string) => click(named('button', text)),
    choose: (text: string) => click(named('[role="radio"]', text)),
    turn: (bot: string) => click(named('[role="switch"]', 'Allow ' + bot + ' to use Notes')),
    checked: () =>
      dom.document.querySelector('[role="radio"][aria-checked="true"]')?.textContent ?? null,
    open: () =>
      click(
        [...dom.document.querySelectorAll('button')].find((each) =>
          each.textContent?.startsWith('Which Agents can use it'),
        ),
      ),
    unmount: () => act(() => root.unmount()),
  }
}

test('a new account asks first, with every Bot chosen, and starts only once confirmed', async () => {
  rows = []
  const page = await render()

  await page.press('Connect')
  assert.deepEqual(added, [])
  assert.equal(page.checked(), 'All Agents')
  assert.ok(page.text().includes('including the ones you create later'))
  await page.press('Cancel')
  assert.deepEqual(added, [])
  await page.press('Connect')
  await page.press('Allow and connect')
  assert.deepEqual(added, [
    { mode: 'all', botIds: ['ana', 'bia'], listVersion: 'v1', confirmAllActions: true },
  ])
  await page.unmount()
})

test('the confirmation names each Bot, marks the unknown ones and lets each be turned off', async () => {
  rows = []
  const page = await render()

  await page.press('Connect')
  for (const text of ['Ana', 'Bia', 'These Agents will be turned on.'])
    assert.ok(page.text().includes(text))
  assert.equal(page.text().split('We could not confirm who made this Agent').length, 2)
  await page.turn('Bia')
  await page.press('Allow and connect')
  assert.deepEqual(added, [
    { mode: 'all', botIds: ['ana'], listVersion: 'v1', confirmAllActions: true },
  ])
  await page.unmount()
})

test('all cannot be confirmed without the list', async () => {
  rows = []
  listFailing = true
  const page = await render()

  await page.press('Connect')
  for (let tries = 0; tries < 40 && !page.text().includes('Could not load your Agents'); tries++)
    await act(wait)
  await page.press('Allow and connect')
  assert.deepEqual(added, [])
  listFailing = false
  await page.press('Try again')
  await page.press('Allow and connect')
  assert.equal(added.length, 1)
  await page.unmount()
})

test('picking Bots names only the ones turned on, from the person’s own', async () => {
  rows = []
  const page = await render()

  await page.press('Connect')
  await page.choose('Selected Agents')
  assert.ok(!page.text().includes('Of someone else'))
  assert.ok(page.text().includes('Connect without Agents'))
  await page.turn('Bia')
  await page.press('Allow and connect')
  assert.deepEqual(added, [{ mode: 'selected', botIds: ['bia'], confirmAllActions: true }])
  await page.unmount()
})

test('a server without the choice connects as before, with no promise about Bots', async () => {
  rows = []
  const page = await render(false)

  await page.press('Connect')
  assert.deepEqual(added, [undefined])
  assert.ok(!page.text().includes('All Agents'))
  await page.unmount()
})

test('opening a connected account to all Bots asks first and sends the revision shown', async () => {
  rows = [account]
  view = { mode: 'selected', revision: 4 }
  policies = { ana: { mode: 'all', effects: [], revision: 1 } }
  const page = await render()

  assert.ok(page.text().includes('Agents allowed: 1'))
  await page.open()
  await page.choose('All Agents')
  assert.deepEqual(writes, [])
  await page.press('Allow all Agents')
  assert.deepEqual(writes, [
    [
      'team',
      'c1',
      { mode: 'all', botIds: ['ana', 'bia'], listVersion: 'v1', confirmAllActions: true },
      4,
    ],
  ])
  await page.unmount()
})

test('with all chosen, a Bot with its own choice shows as an exception and picking keeps the rest', async () => {
  rows = [account]
  view = { mode: 'all', revision: 1 }
  policies = {
    ana: { mode: 'all', effects: [], revision: 0 },
    bia: { mode: 'none', effects: [], revision: 2 },
  }
  const page = await render()

  assert.ok(page.text().includes('All Agents, with exceptions'))
  await page.open()
  assert.ok(page.text().includes('These Agents do not follow this choice.'))
  await page.choose('Selected Agents')
  assert.deepEqual(writes, [
    ['team', 'c1', { mode: 'selected', botIds: ['ana'], confirmAllActions: true }, 1],
  ])
  await page.unmount()
})

test('a failed read offers to try again and changes nothing', async () => {
  rows = [account]
  failing = true
  const page = await render()

  await page.open()
  for (let tries = 0; tries < 40 && !page.text().includes('Try again'); tries++) await act(wait)
  failing = false
  await page.press('Try again')
  assert.ok(page.text().includes('All Agents'))
  assert.deepEqual(writes, [])
  await page.unmount()
})
