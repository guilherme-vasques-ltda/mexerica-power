import assert from 'node:assert/strict'

import { mock, test } from 'bun:test'
import { Window } from 'happy-dom'
import { act, createElement } from 'react'

import type { CatalogCapabilities, CatalogConnection } from '../composio/contract'

const calls: { name: string; args: unknown[] }[] = []
let capabilities: CatalogCapabilities = { catalog: true, connections: true, chatConnect: 2 }
const notion: CatalogConnection = {
  id: '64b5f1c2e4b0a1d2c3e4f5c1',
  toolkit: 'notion',
  serviceName: 'Notion',
  status: 'active',
  displayName: 'Notion 1',
  name: null,
  number: 1,
}
const record =
  (name: string, reply: unknown = undefined) =>
  async (...args: unknown[]) => {
    calls.push({ name, args })

    return reply
  }

mock.module('../composio/use-catalog', () => ({
  useCatalogCapabilities: () => capabilities,
  useCatalogServices: () => ({
    data: {
      items: [
        {
          slug: 'notion',
          name: 'Notion',
          description: '',
          authState: 'composio_managed',
          logoUrl: null,
        },
      ],
      nextCursor: null,
    },
  }),
  useCatalogConnections: () => [notion],
  refreshCatalog: async () => {},
  showConnectError: () => {},
}))
mock.module('../../components/sidebar/agentSessions', () => ({
  agentSessionsQuery: () => ({
    queryKey: ['bots'],
    queryFn: async () => [
      { sessionId: 'chat', title: 'Writer', avatar: 'a' },
      { sessionId: 'other', title: 'Reviewer', avatar: 'b' },
    ],
  }),
}))
const windowApi = {
  atlasConnectionNames: record('names', [
    { id: notion.id, displayName: 'Notion 1', name: null, number: 1, revision: 3, editable: true },
  ]),
  atlasRenameConnection: record('rename'),
  atlasConnectionPolicies: record('policies', {
    version: 1,
    connections: [
      {
        connection: `composio:${notion.id}`,
        applicableEffects: ['read', 'create', 'edit', 'delete'],
        policy: { mode: 'unset', effects: [], revision: 0 },
      },
    ],
  }),
  atlasWriteConnectionPolicy: record('write'),
  atlasChatConnectAnswer: record('answer', {
    connection: `composio:${notion.id}`,
    bots: ['chat'],
    forThisBot: true,
  }),
  atlasConnectCatalogInWindow: record('window'),
}

const { ChatConnectOr } = await import('./ChatConnectOr')
const { CardConversationContext } = await import('../../components/agent/panel/connectCardContext')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
    document: dom.document,
    HTMLElement: dom.HTMLElement,
    Element: dom.Element,
    Node: dom.Node,
    ResizeObserver: dom.ResizeObserver,
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  }

  for (const [key, value] of Object.entries(values))
    Object.defineProperty(globalThis, key, { configurable: true, value })

  return dom
}

async function render(input: unknown, open = true) {
  const dom = setUpDom()
  const { createRoot } = await import('react-dom/client')
  const container = dom.document.createElement('div')

  dom.document.body.append(container)
  const root = createRoot(container as unknown as HTMLElement)

  await act(() =>
    root.render(
      createElement(
        CardConversationContext.Provider,
        { value: { teamId: 'team', sessionId: 'chat' } },
        createElement(ChatConnectOr, {
          input,
          teamId: 'team',
          requestId: 'req-1',
          question: 'Connect Notion?',
          open,
          fallback: createElement('p', null, 'plain question'),
        }),
      ),
    ),
  )
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  const click = async (label: string) => {
    const button = [...container.querySelectorAll('button')].find((b) =>
      b.textContent?.includes(label),
    )

    assert.ok(button, label)
    await act(async () => {
      button.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }

  return { container, click }
}

const ask = { category: 'preference', options: ['a', 'b'], mexericaConnect: { service: 'notion' } }

test('an older server, a plain question or a closed card show the plain question', async () => {
  capabilities = { catalog: true, connections: true, chatConnect: 1 }
  assert.equal((await render(ask)).container.textContent, 'plain question')
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
  assert.equal(
    (await render({ ...ask, mexericaConnect: undefined })).container.textContent,
    'plain question',
  )
  assert.equal((await render(ask, false)).container.textContent, 'plain question')
})

test('the card enables the chosen Bot, then the server answers it: the app sends no words', async () => {
  calls.length = 0
  const { container, click } = await render(ask)

  assert.match(container.textContent ?? '', /Notion with Mexerica Plugins/)
  assert.doesNotMatch(container.textContent ?? '', /Composio/)
  await click('Use Notion 1')
  await click('Done')
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['policies', 'write', 'answer'],
  )
  assert.deepEqual(calls[1]!.args, [
    'team',
    {
      botId: 'chat',
      connection: `composio:${notion.id}`,
      write: { mode: 'selected', effects: ['read', 'create', 'edit'], revision: 0 },
    },
  ])
  assert.deepEqual(calls[2]!.args, [
    'team',
    {
      sessionId: 'chat',
      requestId: 'req-1',
      connection: `composio:${notion.id}`,
      botIds: ['chat'],
    },
  ])
  assert.match(container.textContent ?? '', /Connected/)
})
