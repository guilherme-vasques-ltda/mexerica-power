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
  (name: string, reply?: unknown) =>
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
        {
          slug: 'sentry',
          name: 'Sentry',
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
mock.module('../../components/ui/toast', () => ({
  toast: {
    error: (...args: unknown[]) => calls.push({ name: 'toast', args }),
    apiError: (...args: unknown[]) => calls.push({ name: 'apiError', args }),
    success: () => {},
  },
}))

let noBots = false

mock.module('../../components/sidebar/agentSessions', () => ({
  agentSessionsQuery: () => ({
    queryKey: ['bots', noBots],
    queryFn: async () =>
      noBots
        ? []
        : [
            { sessionId: 'chat', title: 'Writer', avatar: 'a' },
            { sessionId: 'other', title: 'Reviewer', avatar: 'b' },
          ],
  }),
}))
let role: string | undefined = 'ADMINISTRATOR'
let mcpKey = 'mcp:64b5f1c2e4b0a1d2c3e4f5d1'
let mcpEffects: string[] = []
const MARKER = 'mcp-secret-marker-7f3a'
const server = {
  id: '64b5f1c2e4b0a1d2c3e4f5d1',
  name: 'homelab',
  url: 'https://mcp.example.test/mcp',
  headers: ['Authorization'],
  createdAt: '2026-12-05T00:00:00.000Z',
  updatedAt: '2026-12-05T00:00:00.000Z',
}

mock.module('../../hooks/useTeamRole', () => ({ useTeamRole: () => role }))
mock.module('../../views/settings/shared', () => ({
  AdminOnlyHint: () => createElement('p', null, 'Only team administrators can change this'),
}))
// The Connectors dialog itself is unchanged; this stands in for a person filling it in.
mock.module('../../views/connector-info/McpServerEditorDialog', () => ({
  McpServerEditorDialog: ({
    teamId,
    target,
    onCreated,
  }: {
    teamId: string
    target: unknown
    onCreated?: (server: unknown) => void
  }) =>
    target === 'new'
      ? createElement(
          'button',
          {
            onClick: async () =>
              onCreated?.(
                await windowApi.atlasCreateMcpServer(teamId, {
                  name: 'homelab',
                  url: server.url,
                  headers: [{ name: 'Authorization', value: `Bearer ${MARKER}` }],
                }),
              ),
          },
          'Save server',
        )
      : null,
}))
let signedIn: (result: unknown) => void = () => {}
let otherCanUse = false
let failing: 'write' | 'answer' | null = null
let writes = 0
const windowApi = {
  atlasConnectionNames: record('names', [
    { id: notion.id, displayName: 'Notion 1', name: null, number: 1, revision: 3, editable: true },
  ]),
  atlasRenameConnection: record('rename'),
  // The other Bot cannot use this connection unless a test says so: no permission row for it.
  atlasConnectionPolicies: async (...args: unknown[]) => {
    calls.push({ name: 'policies', args })

    return {
      version: 1,
      connections:
        args[1] === 'other' && !otherCanUse
          ? []
          : [
              {
                connection: `composio:${notion.id}`,
                applicableEffects: ['read', 'create', 'edit', 'delete'],
                policy: { mode: 'unset', effects: [], revision: 0 },
              },
              {
                connection: mcpKey,
                applicableEffects: mcpEffects,
                policy: { mode: 'unset', effects: [], revision: 0 },
              },
            ],
    }
  },
  atlasWriteConnectionPolicy: async (...args: unknown[]) => {
    calls.push({ name: 'write', args })
    writes += 1
    if (failing === 'write' && writes === 2) throw new Error('offline')
  },
  atlasChatConnectAnswer: async (...args: unknown[]) => {
    calls.push({ name: 'answer', args })
    if (failing === 'answer') throw new Error('offline')

    return { connection: `composio:${notion.id}`, bots: ['chat'], forThisBot: true }
  },
  atlasListMcpServers: async () => [],
  atlasCreateMcpServer: record('create', server),
  atlasConnectCatalogInWindow: (...args: unknown[]) => {
    calls.push({ name: 'window', args })

    return new Promise((resolve) => {
      signedIn = resolve
    })
  },
}

const { ChatConnectOr } = await import('./ChatConnectOr')
const { CardConversationContext, ConnectCardContext } =
  await import('../../components/agent/panel/connectCardContext')

function setUpDom() {
  const dom = new Window()
  const values = {
    window: Object.assign(dom, { api: windowApi }),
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

  return dom
}

type Open = {
  id: string
  question: string
  options?: string[]
  mexericaConnect?: { service?: string }
}

const asked: Open = {
  id: 'req-1',
  question: 'Connect Notion?',
  options: ['a', 'b'],
  mexericaConnect: { service: 'notion' },
}

async function render(
  openQuestions: Open[],
  open = true,
  toolCallId = 'req-1',
  requestId?: string,
) {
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
        createElement(
          ConnectCardContext.Provider,
          {
            value: {
              send: (...args: unknown[]) => {
                calls.push({ name: 'send', args })

                return true
              },
              openQuestions,
            },
          },
          createElement(ChatConnectOr, {
            card: { toolCallId, requestId, question: 'Connect Notion?', options: ['a', 'b'] },
            teamId: 'team',
            open,
            fallback: createElement('p', null, 'plain question'),
          }),
        ),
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

  const choose = async (bot: string) => {
    const label = [...container.querySelectorAll('label')].find((row) =>
      row.textContent?.includes(bot),
    )
    // Base UI toggles through its hidden input, as a click on the label does.
    const box = label?.querySelector('input[type="checkbox"]') as HTMLElement | null

    assert.ok(box, bot)
    await act(async () => {
      box.click()
      await new Promise((resolve) => setTimeout(resolve, 10))
    })
  }

  return { container, click, choose }
}

test('an older server, a plain question or a closed card show the plain question', async () => {
  capabilities = { catalog: true, connections: true, chatConnect: 1 }
  assert.equal((await render([asked])).container.textContent, 'plain question')
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
  assert.equal(
    (await render([{ ...asked, mexericaConnect: undefined }])).container.textContent,
    'plain question',
  )
  assert.equal((await render([asked], false)).container.textContent, 'plain question')
  assert.equal((await render([])).container.textContent, 'plain question')
  // A service with its own steps on its page, like a project to pick, keeps the plain question.
  assert.equal(
    (await render([{ ...asked, mexericaConnect: { service: 'sentry' } }])).container.textContent,
    'plain question',
  )
})

test('the card enables the chosen Bot, then the server answers it: the app sends no words', async () => {
  calls.length = 0
  // A runtime that kept its own call id: the answer names the open request the card asked.
  const { container, click } = await render([asked], true, 'runtime-call-7')

  assert.match(container.textContent ?? '', /Notion with Mexerica Plugins/)
  assert.doesNotMatch(container.textContent ?? '', /Composio/)
  await click('Use Notion 1')
  await click('Done')
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['policies', 'write', 'answer'],
  )
  assert.match(container.textContent ?? '', /Connected\. Enabled for this Bot\./)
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

test('a chosen Bot that cannot use the connection stops it before anything is enabled', async () => {
  calls.length = 0
  const { click, choose } = await render([asked])

  await click('Use Notion 1')
  await choose('Reviewer')
  await click('Done')
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['policies', 'policies', 'toast'],
  )
  assert.equal(calls[2]!.args[1], 'This Bot cannot use what you chose.')
})

test('a card never stands for another open request: two alike, or its own already answered', async () => {
  const twin = { ...asked, id: 'req-2' }

  assert.equal(
    (await render([asked, twin], true, 'runtime-call-7')).container.textContent,
    'plain question',
  )
  assert.equal(
    (await render([twin], true, 'runtime-call-7', 'req-1')).container.textContent,
    'plain question',
  )
  assert.match((await render([twin], true, 'runtime-call-7')).container.textContent ?? '', /Notion/)
  // A known request id is the only one that counts, never a request named by the call id.
  const byCall = { ...asked, id: 'runtime-call-7' }

  assert.equal(
    (await render([byCall], true, 'runtime-call-7', 'req-1')).container.textContent,
    'plain question',
  )
})

test('a card that knows its request answers that one, even beside one named by its call id', async () => {
  calls.length = 0
  const { click } = await render(
    [
      { ...asked, id: 'runtime-call-7' },
      { ...asked, id: 'req-9' },
    ],
    true,
    'runtime-call-7',
    'req-9',
  )

  await click('Use Notion 1')
  await click('Done')
  assert.equal((calls.at(-1)!.args[1] as { requestId: string }).requestId, 'req-9')
})

for (const step of ['write', 'answer'] as const) {
  test(`${step === 'write' ? 'a write' : 'an answer'} that fails after a Bot was enabled tells how many were`, async () => {
    calls.length = 0
    writes = 0
    otherCanUse = true
    failing = step
    const { container, click, choose } = await render([asked])

    await click('Use Notion 1')
    await choose('Reviewer')
    await click('Done')
    otherCanUse = false
    failing = null
    const toast = calls.find(({ name }) => name === 'toast')

    assert.ok(toast)
    assert.equal(
      toast.args[1],
      `It was enabled for ${step === 'write' ? 1 : 2} of the Bots before it failed. Check them in Bot details.`,
    )
    assert.equal(calls.filter(({ name }) => name === 'apiError').length, 0)
    assert.doesNotMatch(container.textContent ?? '', /Connected/)
  })
}

test('signing in waits for the window or the browser, then names the connection that came back', async () => {
  calls.length = 0
  const { container, click } = await render([asked])

  await click('Sign in to Notion')
  assert.match(container.textContent ?? '', /Finish signing in/)
  const fresh = { ...notion, id: '64b5f1c2e4b0a1d2c3e4f5c2', displayName: 'Notion 2', number: 2 }

  await act(async () => {
    signedIn({ state: 'flow-1', teamId: 'team', connection: fresh })
    await new Promise((resolve) => setTimeout(resolve, 10))
  })
  assert.doesNotMatch(container.textContent ?? '', /Finish signing in/)
  assert.equal(container.querySelector('input')?.value, 'Notion 2')
})

const nothingFound = { ...asked, mexericaConnect: {} }

function resetMcp() {
  calls.length = 0
  role = 'ADMINISTRATOR'
  mcpKey = `mcp:${server.id}`
  mcpEffects = []
  capabilities = { catalog: true, connections: true, chatConnect: 3 }
}

test('an older server, or a card that named a service, never offers an MCP server', async () => {
  resetMcp()
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
  assert.equal((await render([nothingFound])).container.textContent, 'plain question')
  capabilities = { catalog: true, connections: true, chatConnect: 3 }
  assert.doesNotMatch((await render([asked])).container.textContent ?? '', /MCP/)
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
})

test('nothing found in the catalog: an administrator adds their server and consents to all its actions', async () => {
  resetMcp()
  const { container, click, choose } = await render([nothingFound])

  assert.match(container.textContent ?? '', /Your own connector \(MCP\)/)
  await click('Add own connector')
  await click('Save server')
  assert.match(container.textContent ?? '', /All actions of this server, including new ones/)
  const done = [...container.querySelectorAll('button')].find((b) => b.textContent === 'Done')

  assert.equal(done?.hasAttribute('disabled'), true)
  await choose('All actions of this server')
  await click('Done')
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['create', 'policies', 'policies', 'write', 'answer'],
  )
  assert.deepEqual(calls[3]!.args, [
    'team',
    {
      botId: 'chat',
      connection: `mcp:${server.id}`,
      write: { mode: 'all', confirmAllActions: true, revision: 0 },
    },
  ])
  assert.deepEqual(calls[4]!.args, [
    'team',
    { sessionId: 'chat', requestId: 'req-1', connection: `mcp:${server.id}`, botIds: ['chat'] },
  ])
  assert.match(
    container.textContent ?? '',
    /Saved\. Access to this connector has not been checked yet/,
  )
  assert.doesNotMatch(container.textContent ?? '', /Connected/)
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
})

test('a query-profile server is enabled by its versioned key, with the actions it classifies', async () => {
  resetMcp()
  mcpKey = `mcp:${server.id}:${'b'.repeat(64)}`
  mcpEffects = ['read']
  const { click } = await render([nothingFound])

  await click('Add own connector')
  await click('Save server')
  await click('Done')
  const write = calls.find(({ name }) => name === 'write')

  assert.deepEqual(write?.args[1], {
    botId: 'chat',
    connection: mcpKey,
    write: { mode: 'selected', effects: ['read'], revision: 0 },
  })
  assert.equal((calls.at(-1)!.args[1] as { connection: string }).connection, mcpKey)
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
})

test('the header value reaches only the server store: never a message, the answer or the card', async () => {
  resetMcp()
  const { container, click, choose } = await render([nothingFound])

  await click('Add own connector')
  await click('Save server')
  await choose('All actions of this server')
  await click('Done')
  const create = calls.filter(({ name }) => name === 'create')

  assert.equal(create.length, 1)
  assert.match(JSON.stringify(create[0]!.args), new RegExp(MARKER))
  assert.doesNotMatch(
    JSON.stringify(calls.filter(({ name }) => name !== 'create')),
    new RegExp(MARKER),
  )
  assert.equal(calls.filter(({ name }) => name === 'answer').length, 1)
  assert.equal(calls.filter(({ name }) => name === 'send').length, 0)
  assert.doesNotMatch(container.textContent ?? '', new RegExp(MARKER))
  assert.doesNotMatch(container.innerHTML, new RegExp(MARKER))
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
})

test('a member who is not an administrator is told who adds MCP servers, and nothing is saved', async () => {
  resetMcp()
  role = 'MEMBER'
  const { container } = await render([nothingFound])

  role = 'ADMINISTRATOR'
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
  assert.match(
    container.textContent ?? '',
    /A team administrator adds your own connectors \(MCP\) in Connectors/,
  )
  assert.equal(
    [...container.querySelectorAll('button')].some((b) => b.textContent === 'Add own connector'),
    false,
  )
  assert.equal(calls.length, 0)
})

test('more Bots than one answer may name are refused before any is read or enabled', async () => {
  setUpDom()
  calls.length = 0
  const { enableAndAnswer } = await import('./finish')
  const result = await enableAndAnswer({
    teamId: 'team',
    sessionId: 'chat',
    requestId: 'req-1',
    key: `composio:${notion.id}`,
    botIds: Array.from({ length: 21 }, (_, index) => `bot-${String(index)}`),
    effects: ['read'],
  })

  assert.deepEqual(result, { tooManyBots: 20 })
  assert.equal(calls.length, 0)
})

test('without a Bot to read the permissions, a server is not offered: its key is never guessed', async () => {
  resetMcp()
  noBots = true
  mcpKey = `mcp:${server.id}:${'b'.repeat(64)}`
  const { container, click } = await render([nothingFound])

  await click('Add own connector')
  await click('Save server')
  noBots = false
  capabilities = { catalog: true, connections: true, chatConnect: 2 }
  assert.match(container.textContent ?? '', /This server cannot be enabled for Bots from the chat/)
  assert.equal(
    [...container.querySelectorAll('button')].some((b) => b.textContent === 'Done'),
    false,
  )
  assert.deepEqual(
    calls.map(({ name }) => name),
    ['create'],
  )
})
