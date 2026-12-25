import { afterAll, afterEach, beforeAll, expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { config } from '@/config'
import { withoutSecretCard } from '@/lib/agent/tools-skilled/decision-secrets'
import { createUserDecisionTools } from '@/lib/agent/tools-skilled/decision-tools'
import { errorHandler, notFoundHandler } from '@/lib/errors'

import {
  CHAT_CONNECT_INSTRUCTION,
  chatConnectAvailable,
  chatConnectOf,
  chatConnectProblem,
  chatConnectReply,
  chatConnectSchema,
  renderChatConnectPrompt,
  withChatConnect,
} from './chat-connect'
import { createComposioActionRoutes } from './composio-action-routes'
import { conversationTeamApiRoute } from '@/routes/teams/conversation-api-routes'

import type { CatalogBot } from './composio-actions'
import type { ComposioConnection } from './composio-connections'

const on = { mexericaChatConnect: true, mexericaComposioCatalog: true, composio: { apiKey: 'k' } }
const offs = [
  { ...on, mexericaChatConnect: false },
  { ...on, mexericaChatConnect: undefined },
  { ...on, mexericaComposioCatalog: false },
  { ...on, composio: { apiKey: '  ' } },
]
const team = 'a'.repeat(24)
const ask = {
  category: 'preference',
  question: 'Conectar o Notion?',
  body: 'Encontrei o Notion nos Mexerica Plugins.',
  options: ['Usar Mexerica Plugins', 'Tenho um MCP próprio'],
  mexericaConnect: { service: 'notion' },
}

const saved = { ...config.byos }
const publicUrl = config.agent.publicBackendUrl

beforeAll(() => {
  config.agent.publicBackendUrl = 'https://api.example.test'
})
afterAll(() => {
  config.agent.publicBackendUrl = publicUrl
})

afterEach(() => {
  Object.assign(config.byos, saved)
})

type RequestTool = {
  inputSchema: { safeParse: (v: unknown) => { success: boolean } }
  execute: (input: unknown, options: unknown) => Promise<Record<string, unknown>>
}

function requestTool(): RequestTool {
  const tools = withChatConnect(
    createUserDecisionTools({ agentOrigin: 'user', onExplicitUserDecision: () => {} }),
  )

  return tools.request_user_decision as RequestTool
}

test.each(offs)('off unless the flag, the catalog and its key are all set: %p', (flags) => {
  expect(chatConnectAvailable(flags)).toBe(false)
  expect(chatConnectSchema(flags)).toEqual({} as never)
  expect(renderChatConnectPrompt(team, flags)).toBe('')
  expect(chatConnectProblem(ask, flags)).toContain('cannot be connected')
})

test('with everything on the field is offered and a well-formed card passes', () => {
  expect(chatConnectAvailable(on)).toBe(true)
  expect(Object.keys(chatConnectSchema(on))).toEqual(['mexericaConnect'])
  expect(chatConnectProblem(ask, on)).toBeNull()
  expect(chatConnectProblem({ ...ask, mexericaConnect: {} }, on)).toBeNull()
  expect(chatConnectProblem({ category: 'preference' }, on)).toBeNull()
})

test.each([
  [{ category: 'integration' }, 'category `preference`'],
  [{ providers: ['notion'] }, '`providers`'],
  [{ secretName: 'KEY' }, '`secretName`'],
  [{ questions: [] }, '`questions`'],
  [{ options: undefined }, 'two or three `options`'],
  [{ options: ['a', 'b', 'c', 'd'] }, 'two or three `options`'],
  [{ multiSelect: true }, '`multiSelect`'],
  [{ mexericaConnect: { service: 'Notion!' } }, 'takes only `service`'],
  [{ mexericaConnect: { service: 'notion', key: 'x' } }, 'takes only `service`'],
])('a card asked the wrong way is refused: %p', (patch, message) => {
  expect(chatConnectProblem({ ...ask, ...patch }, on)).toContain(message)
})

test('the record keeps only a valid card', () => {
  expect(chatConnectOf(ask)).toEqual({ mexericaConnect: { service: 'notion' } })
  expect(chatConnectOf({ ...ask, mexericaConnect: { service: 'x', extra: 1 } })).toEqual({})
  expect(chatConnectOf({ category: 'preference' })).toEqual({})
})

test('what the bot reads says Mexerica Plugins and never the provider name or a key in chat', () => {
  const prompt = renderChatConnectPrompt(team, on)
  const spoken = prompt.replaceAll('skills/composio-catalog/scripts/catalog.sh', 'SCRIPT')

  for (const text of [spoken, CHAT_CONNECT_INSTRUCTION]) {
    expect(text).toContain('Mexerica Plugins')
    expect(text.toLowerCase()).not.toContain('composio')
    expect(text).toContain('Never ask for a key')
  }
  expect(prompt).toContain('without interrupting their request')
  expect(prompt).toContain('pending or declined')
  expect(prompt).toContain(`catalog.sh ${team} services`)
  expect(CHAT_CONNECT_INSTRUCTION).toContain('open the Mexerica app')
})

test('with the flag off request_user_decision refuses the field, as it did before', () => {
  Object.assign(config.byos, { ...on, mexericaChatConnect: false })
  const tool = requestTool()

  expect(tool.inputSchema.safeParse({ label: 'x', ...ask }).success).toBe(false)
  const { mexericaConnect: _card, ...plain } = ask

  expect(tool.inputSchema.safeParse({ label: 'x', ...plain }).success).toBe(true)
})

test('with the flag on the field is accepted, the plain question older apps draw stays, and other refinements still apply', async () => {
  Object.assign(config.byos, on)
  const tool = requestTool()

  expect(tool.inputSchema.safeParse({ label: 'x', ...ask }).success).toBe(true)
  expect(
    tool.inputSchema.safeParse({ label: 'x', ...ask, mexericaConnect: { key: 'v' } }).success,
  ).toBe(false)
  expect(tool.inputSchema.safeParse({ label: 'x', ...ask, body: undefined }).success).toBe(false)
  expect(tool.inputSchema.safeParse({ label: 'x', ...ask, choices: [] }).success).toBe(false)
  const result = await tool.execute({ label: 'x', ...ask }, { toolCallId: 't', messages: [] })

  expect(result).toMatchObject({
    status: 'awaiting_user_decision',
    category: 'preference',
    question: ask.question,
    body: ask.body,
    options: ask.options,
  })
  expect(chatConnectReply(ask)).toEqual({ instruction: CHAT_CONNECT_INSTRUCTION })
  expect(chatConnectReply({ ...ask, mexericaConnect: undefined })).toEqual({})
  expect(withoutSecretCard({ ...ask })).toHaveProperty('mexericaConnect')
})

const bot: CatalogBot = {
  teamId: team,
  ownerUserId: 'alice',
  botId: 'bot-alice',
  stillAllowed: () => Promise.resolve(true),
}

function connection(id: string, toolkit: string): ComposioConnection {
  return {
    _id: { toHexString: () => id },
    teamId: team,
    userId: 'alice',
    space: 'personal',
    toolkit,
    serviceName: toolkit,
    composioUserId: 'u',
    composioAccountId: `ca_${id}`,
    authConfigId: `ac_${toolkit}`,
    identity: `${toolkit}-workspace`,
    status: 'active',
    createdAt: new Date(0),
    updatedAt: new Date(0),
  } as unknown as ComposioConnection
}

function servicesApp(flags: typeof on | (typeof offs)[number]) {
  const listServices = mock(() =>
    Promise.resolve({
      items: Array.from({ length: 12 }, (_, i) => ({
        slug: i === 0 ? 'notion' : `svc_${String(i)}`,
        name: i === 0 ? 'Notion' : `Service ${String(i)}`,
        description: 'd',
        logoUrl: null,
        authState: i === 0 ? ('composio_managed' as const) : ('personal_key' as const),
      })),
      nextCursor: null,
    }),
  )
  const rateLimit = mock(() => Promise.resolve())
  const granted = mock(() =>
    Promise.resolve([connection('1'.repeat(24), 'notion'), connection('2'.repeat(24), 'linear')]),
  )
  const resolveBot = mock(() => Promise.resolve(bot))
  const app = new Hono()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.use('*', async (c, next) => {
    c.set('conversationAgent' as never, {} as never)
    await next()
  })
  app.route(
    '/teams/:teamId/a',
    createComposioActionRoutes(
      { ...flags, mexericaConnectionNames: false },
      {
        resolveBot,
        actions: { rateLimit, granted } as never,
        catalog: { listActions: () => Promise.reject(new Error('unused')) },
        services: { listServices },
      },
    ),
  )

  return { app, listServices, rateLimit, granted, resolveBot }
}

test.each(offs.filter((flags) => flags.mexericaComposioCatalog && flags.composio.apiKey.trim()))(
  'searching services is refused before the catalog is read while chat connect is off: %p',
  async (flags) => {
    const { app, listServices, resolveBot } = servicesApp(flags)
    const response = await app.request(`/teams/${team}/a/services?q=notion`)

    expect(response.status).toBe(404)
    expect(await response.json()).toMatchObject({ error: { code: 'chat_connect_disabled' } })
    expect(resolveBot).not.toHaveBeenCalled()
    expect(listServices).not.toHaveBeenCalled()
    expect((await app.request(`/teams/${team}/a/connections`)).status).not.toBe(404)
    expect(resolveBot).toHaveBeenCalledTimes(1)
  },
)

test('searching services returns at most ten, how each connects and only connections this bot may use', async () => {
  const { app, listServices, rateLimit } = servicesApp(on)
  const response = await app.request(`/teams/${team}/a/services?q=notion`)
  const body = (await response.json()) as {
    services: { slug: string; name: string; connects: string; connections: unknown[] }[]
  }

  expect(response.status).toBe(200)
  expect(response.headers.get('cache-control')).toBe('no-store')
  expect(listServices).toHaveBeenCalledWith({ q: 'notion' })
  expect(rateLimit).toHaveBeenCalledTimes(1)
  expect(body.services).toHaveLength(10)
  expect(body.services[0]).toEqual({
    slug: 'notion',
    name: 'Notion',
    connects: 'sign_in',
    connections: [{ id: '1'.repeat(24), name: 'notion-workspace' }],
  })
  expect(body.services.map((service) => service.connects)).toEqual([
    'sign_in',
    ...Array.from({ length: 9 }, () => 'key'),
  ])
  expect(body.services[1]!.connections).toEqual([])
  const text = JSON.stringify(body)

  for (const hidden of ['ac_', 'ca_', 'authConfig', 'identity', 'description', 'logo', 'composio'])
    expect(text).not.toContain(hidden)
})

test('a search needs a name', async () => {
  const { app, listServices } = servicesApp(on)

  for (const query of ['', '?q=', `?q=${'x'.repeat(121)}`, '?q=a&extra=1'])
    expect((await app.request(`/teams/${team}/a/services${query}`)).status).toBe(400)
  expect(listServices).not.toHaveBeenCalled()
})

test('without an https return address chat connect stays off, as the capabilities say', () => {
  config.agent.publicBackendUrl = 'http://api.example.test'
  try {
    expect(chatConnectAvailable(on)).toBe(false)
    expect(chatConnectSchema(on)).toEqual({} as never)
    expect(renderChatConnectPrompt(team, on)).toBe('')
    expect(chatConnectProblem(ask, on)).toContain('cannot be connected')
  } finally {
    config.agent.publicBackendUrl = 'https://api.example.test'
  }
})

test('a conversation token reaches the service search through the real team dispatcher', () => {
  expect(conversationTeamApiRoute('GET', '/composio-catalog-actions/services')).toBe('canonical')
  expect(conversationTeamApiRoute('POST', '/composio-catalog-actions/services')).toBeNull()
  expect(conversationTeamApiRoute('GET', '/composio-catalog-actions/services/x')).toBeNull()
  expect(conversationTeamApiRoute('GET', '/composio-connections')).toBeNull()
})
