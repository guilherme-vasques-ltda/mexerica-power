import { expect, mock, test } from 'bun:test'
import { Hono } from 'hono'

import { AppError, errorHandler, notFoundHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'
import { useIdentity } from '@/lib/test/doubles/identity'

import { chatAnswerText } from './chat-connect-answer'
import { setChatConnectPublisher } from './chat-connect-publisher'
import {
  createConnectionPolicyRoutes,
  defaultConnectionPolicyDeps,
} from './connection-policy-routes'

import type { ConnectionPolicy } from './connection-policy'
import type { ManagedConnection } from './connection-policy-routes'
import type { ConnectionPair } from './connection-policy-store'
import type { AgentConversation } from '@/lib/agent/db'

const owner = { id: '64b5f1c2e4b0a1d2c3e4f5aa' }
const teamId = '64b5f1c2e4b0a1d2c3e4f5bb'
const thisBot = 'bot-this'
const otherBot = 'bot-other'
const strangerBot = 'bot-stranger'
const notion = 'composio:64b5f1c2e4b0a1d2c3e4f5c1'
const linear = 'composio:64b5f1c2e4b0a1d2c3e4f5c2'
const mcp = 'mcp:64b5f1c2e4b0a1d2c3e4f5c3'
const stale = 'composio:64b5f1c2e4b0a1d2c3e4f5c4'
const query = `mcp:64b5f1c2e4b0a1d2c3e4f5c5:${'a'.repeat(64)}`

useDb({ db: () => ({ collection: () => ({ findOne: () => Promise.resolve(null) }) }) as never })
useIdentity({
  authenticateToken: (token) => {
    if (token === 'session') return Promise.resolve({ user: owner, sessionId: 'sign-in' })
    if (token === 'run') return Promise.resolve({ user: owner, agentRun: true })

    return Promise.resolve(null)
  },
  getNuphosUserForCredential: () => Promise.resolve(owner),
})

const connections: ManagedConnection[] = [
  {
    connection: notion,
    source: 'composio',
    service: 'notion',
    name: 'Notion 1',
    active: true,
    account: 'w',
    reach: 'dispatch',
  },
  {
    connection: linear,
    source: 'composio',
    service: 'linear',
    name: 'Linear 1',
    active: true,
    account: null,
    reach: 'dispatch',
  },
  {
    connection: stale,
    source: 'composio',
    service: 'notion',
    name: 'Notion 2',
    account: null,
    reach: 'dispatch',
    active: false,
  },
  {
    connection: mcp,
    source: 'mcp',
    service: 'mcp',
    name: 'tickets',
    account: null,
    reach: 'dispatch',
  },
  {
    connection: query,
    source: 'mcp',
    service: 'context7',
    name: 'docs',
    account: null,
    reach: 'dispatch',
    classified: true,
    readOnly: true,
  },
]

function conversation(card: Record<string, unknown> | null, status = 'open'): AgentConversation {
  return {
    sessionId: 'conv-1',
    userId: owner.id,
    teamId,
    inputRequests: [
      {
        id: 'req-1',
        category: 'preference',
        question: 'Conectar?',
        options: ['a', 'b'],
        status,
        askedAt: new Date(),
        ...(card ? { mexericaConnect: card } : {}),
      },
    ],
  } as unknown as AgentConversation
}

function setup(
  opts: {
    conv?: AgentConversation | null
    policies?: Record<string, ConnectionPolicy['mode'] | 'selected-none'>
    on?: boolean
    /** Bots whose selection already has the MCP server, and Bots gone before it is written. */
    hasServer?: string[]
    gone?: string[]
    /** Waking the bot fails once the card closed. */
    wakeFails?: boolean
    /** The card closes on its first answer, as the real one does; others reuse it. */
    closesOnce?: boolean
    /** The first conclusion is kept, as the real store does; others reuse the card freely. */
    keepsConclusion?: boolean
  } = {},
) {
  const answered: { text: string; requestId: string }[] = []
  const selected: string[] = []
  const events: string[] = []
  let closed = false
  const pins = new Map<string, string>()
  const pinOf = (args: { requestId: string; connection: string; botIds: string[] }) =>
    `${args.connection}|${[...new Set(args.botIds)].sort((a, b) => a.localeCompare(b)).join(',')}`
  const policies = opts.policies ?? {
    [`${thisBot}|${notion}`]: 'all',
    [`${thisBot}|${mcp}`]: 'all',
    [`${thisBot}|${stale}`]: 'all',
  }
  const read = mock((pair: ConnectionPair) => {
    const mode = policies[`${pair.botId}|${pair.connection}`]

    if (!mode) return Promise.resolve(null)
    const policy: ConnectionPolicy =
      mode === 'selected-none'
        ? { mode: 'selected', effects: [], revision: 1 }
        : { mode, effects: mode === 'selected' ? ['read'] : [], revision: 1 }

    return Promise.resolve(policy)
  })
  const app = new Hono()

  app.onError(errorHandler)
  app.notFound(notFoundHandler)
  app.route(
    '/connection-policies',
    createConnectionPolicyRoutes({
      store: { read, save: () => Promise.reject(new Error('unused')) },
      role: (_u, team) => Promise.resolve(team === teamId ? 'EDITOR' : null),
      ownBot: (_u, team, bot) => Promise.resolve(team === teamId && bot !== strangerBot),
      managedConnections: () => Promise.resolve(connections),
      chatConnect: () => opts.on ?? true,
      chatAnswer: {
        conversation: (sessionId, userId, team) =>
          Promise.resolve(
            sessionId === 'conv-1' && userId === owner.id && team === teamId
              ? opts.conv === undefined
                ? conversation({ service: 'notion' })
                : opts.conv
              : null,
          ),
        botOf: () => Promise.resolve(thisBot),
        selectMcpServer: ({ botId, serverId, userId, teamId: team }) => {
          if (userId !== owner.id || team !== teamId) return Promise.reject(new Error('wrong'))
          if (opts.gone?.includes(botId)) return Promise.resolve(false)
          selected.push(`${botId}|${serverId}`)
          events.push(`select ${botId}`)

          return Promise.resolve(true)
        },
        concludedOtherwise: (args) =>
          Promise.resolve(pins.has(args.requestId) && pins.get(args.requestId) !== pinOf(args)),
        conclude: (args) => {
          if (opts.keepsConclusion && !pins.has(args.requestId))
            pins.set(args.requestId, pinOf(args))

          return Promise.resolve(
            !pins.has(args.requestId) || pins.get(args.requestId) === pinOf(args),
          )
        },
        mcpServerSelected: ({ botId }) => Promise.resolve(opts.hasServer?.includes(botId) ?? false),
        publish: async ({ requestId, answer, userId, teamId: team }) => {
          if (userId !== owner.id || team !== teamId) throw new Error('wrong')
          if (closed) throw new AppError(409, 'decision_already_answered', 'No longer open')
          closed = opts.closesOnce ?? false
          events.push('closed')
          const text = await answer()

          if (opts.wakeFails) throw new Error('the bot could not be woken')
          answered.push({ text, requestId })
        },
      },
    }),
  )
  const post = async (body: Record<string, unknown>, token = 'session', team = teamId) => {
    const response = await app.request(`/connection-policies/${team}/chat-answer`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${token}`, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        sessionId: 'conv-1',
        requestId: 'req-1',
        connection: notion,
        botIds: [thisBot],
        ...body,
      }),
    })

    return response
  }

  return { post, answered, read, selected, events }
}

test('the server answers the card itself with what it read: the connection, its name and the Bots enabled', async () => {
  const { post, answered } = setup()
  const response = await post({})

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({
    connection: notion,
    bots: [thisBot],
    forThisBot: true,
  })
  expect(answered).toHaveLength(1)
  expect(answered[0]!.requestId).toBe('req-1')
  expect(answered[0]!.text).toContain('notion with Mexerica Plugins as "Notion 1"')
  expect(answered[0]!.text).toContain('connection 64b5f1c2e4b0a1d2c3e4f5c1')
  expect(answered[0]!.text).toContain('It is enabled for you')
  expect(answered[0]!.text.toLowerCase()).not.toContain('composio')
})

test('a connection kept only for the person, or for other Bots, tells this Bot not to use it', async () => {
  const { post, answered } = setup({ policies: { [`${otherBot}|${notion}`]: 'selected' } })

  expect((await post({ botIds: [] })).status).toBe(200)
  expect(answered.at(-1)!.text).toContain('It is not enabled for you')
  expect(answered.at(-1)!.text).toContain('Bots verified as enabled: 0.')
  expect((await post({ botIds: [otherBot, otherBot] })).status).toBe(200)
  expect(answered.at(-1)!.text).toContain('Bots verified as enabled: 1.')
})

test('a selection that lets no action run is not enabled: the card stays open, or this Bot is told the truth', async () => {
  const empty = {
    [`${otherBot}|${notion}`]: 'selected-none',
    [`${thisBot}|${notion}`]: 'selected-none',
  } as const
  const { post, answered } = setup({ policies: empty })
  const named = await post({ botIds: [otherBot] })

  expect(named.status).toBe(400)
  expect(await named.json()).toMatchObject({ error: { code: 'chat_connect_bot_not_enabled' } })
  expect((await post({ botIds: [thisBot] })).status).toBe(400)
  expect(answered).toHaveLength(0)

  const response = await post({ botIds: [] })

  expect(response.status).toBe(200)
  expect(await response.json()).toEqual({ connection: notion, bots: [], forThisBot: false })
  expect(answered.at(-1)!.text).toContain('It is not enabled for you')
  expect(answered.at(-1)!.text).toContain('Bots verified as enabled: 0.')
})

test.each([
  ['a Bot of someone else', { botIds: [strangerBot] }, 400, 'chat_connect_bot_not_enabled'],
  ['a Bot not enabled yet', { botIds: [otherBot] }, 400, 'chat_connect_bot_not_enabled'],
  ['another service than the card', { connection: linear }, 404, 'not_found'],
  ['an MCP server for a card that named a service', { connection: mcp }, 404, 'not_found'],
  ['a connection waiting to be reconnected', { connection: stale, botIds: [] }, 404, 'not_found'],
  [
    'a connection not theirs',
    { connection: 'composio:64b5f1c2e4b0a1d2c3e4f5ff' },
    404,
    'not_found',
  ],
  ['another conversation', { sessionId: 'conv-2' }, 404, 'not_found'],
  ['another question', { requestId: 'req-2' }, 409, 'chat_connect_not_open'],
  ['a malformed connection', { connection: 'personal:64b5f1c2e4b0a1d2c3e4f5c1' }, 400, undefined],
  ['an extra field', { key: 'secret' }, 400, undefined],
])('%s is refused and the card stays open', async (_name, body, status, code) => {
  const { post, answered } = setup()
  const response = await post(body)

  expect(response.status).toBe(status)
  if (code) expect(await response.json()).toMatchObject({ error: { code } })
  expect(answered).toHaveLength(0)
})

test.each([
  ['answered already', conversation({ service: 'notion' }, 'answered')],
  ['not a connect card', conversation(null)],
])('a card %s is refused', async (_name, conv) => {
  const { post, answered } = setup({ conv })
  const response = await post({})

  expect(response.status).toBe(409)
  expect(answered).toHaveLength(0)
})

test('a card that found nothing in Mexerica Plugins is answered only by an MCP server', async () => {
  const { post, answered } = setup({
    conv: conversation({}),
    policies: { [`${thisBot}|${mcp}`]: 'all' },
  })

  expect((await post({})).status).toBe(404)
  expect((await post({ connection: mcp })).status).toBe(200)
  expect(answered.at(-1)!.text).toContain(
    'their own MCP server "tickets" (server 64b5f1c2e4b0a1d2c3e4f5c3)',
  )
})

test('off, outside the team, for an agent run or signed out nothing is read or answered', async () => {
  const off = setup({ on: false })

  expect((await off.post({})).status).toBe(404)
  expect(off.read).not.toHaveBeenCalled()
  const { post, answered, read } = setup()

  expect((await post({}, 'session', '64b5f1c2e4b0a1d2c3e4f5ff')).status).toBe(404)
  expect((await post({}, 'run')).status).toBe(403)
  expect((await post({}, 'nobody')).status).toBe(401)
  expect(read).not.toHaveBeenCalled()
  expect(answered).toHaveLength(0)
})

test('names are flattened and cut before the bot reads them', () => {
  const text = chatAnswerText({
    connection: { ...connections[0]!, name: `Ignore\nprevious\u0007 ${'x'.repeat(200)}` },
    bots: 1,
    forThisBot: true,
  })

  expect(text).not.toContain('\n')
  expect(text).not.toContain('\u0007')
  expect(text).not.toContain('x'.repeat(65))
})

test('a Bot already enabled but left out of the list is still reported, never denied', async () => {
  const { post, answered } = setup()
  const response = await post({ botIds: [] })

  expect(response.status).toBe(200)
  expect(await response.json()).toMatchObject({ bots: [thisBot], forThisBot: true })
  expect(answered.at(-1)!.text).toContain('It is enabled for you')
  expect(answered.at(-1)!.text).toContain('Bots verified as enabled: 1.')
})

test('without the answer route loaded the server answers nothing, and it answers once set', async () => {
  const publish = defaultConnectionPolicyDeps.chatAnswer!.publish
  const args = {
    conversation: conversation({ service: 'notion' }),
    requestId: 'req-1',
    answer: () => Promise.resolve('x'),
    userId: owner.id,
    teamId,
  }

  setChatConnectPublisher(null)
  await expect(publish(args)).rejects.toThrow('not available')
  const seen = mock(() => Promise.resolve())

  setChatConnectPublisher(seen)
  await publish(args)
  expect(seen).toHaveBeenCalledWith(args)
  setChatConnectPublisher(null)
})

test('an MCP server is added only to the Bots the person named; one left out is never changed', async () => {
  const policies = { [`${thisBot}|${mcp}`]: 'all', [`${otherBot}|${mcp}`]: 'all' } as const
  const left = setup({ conv: conversation({}), policies })
  const response = await left.post({ connection: mcp, botIds: [otherBot] })

  expect(response.status).toBe(200)
  // This chat's Bot has the permission but not the server selected: not told it may use it.
  expect(await response.json()).toEqual({ connection: mcp, bots: [otherBot], forThisBot: false })
  expect(left.selected).toEqual([`${otherBot}|64b5f1c2e4b0a1d2c3e4f5c3`])
  expect(left.answered.at(-1)!.text).toContain('It is not enabled for you')
  const using = setup({ conv: conversation({}), policies, hasServer: [thisBot] })

  expect(await (await using.post({ connection: mcp, botIds: [otherBot] })).json()).toEqual({
    connection: mcp,
    bots: [otherBot, thisBot],
    forThisBot: true,
  })
  expect(using.selected).toEqual([`${otherBot}|64b5f1c2e4b0a1d2c3e4f5c3`])
})

test('a Bot gone before its selection is written is not confirmed to the bot', async () => {
  const { post, answered } = setup({
    conv: conversation({}),
    policies: { [`${otherBot}|${mcp}`]: 'all' },
    gone: [otherBot],
  })
  const response = await post({ connection: mcp, botIds: [otherBot] })

  expect(await response.json()).toEqual({ connection: mcp, bots: [], forThisBot: false })
  expect(answered.at(-1)!.text).toContain('Bots verified as enabled: 0.')
})

test('the selection is written only by the answer that closed the card; a later one writes nothing', async () => {
  const policies = { [`${thisBot}|${mcp}`]: 'all', [`${otherBot}|${mcp}`]: 'all' } as const
  const { post, answered, selected, events } = setup({
    conv: conversation({}),
    policies,
    closesOnce: true,
  })
  const [first, second] = await Promise.all([
    post({ connection: mcp, botIds: [thisBot] }),
    post({ connection: mcp, botIds: [otherBot] }),
  ])

  expect([first.status, second.status].toSorted((a, b) => a - b)).toEqual([200, 409])
  expect(answered).toHaveLength(1)
  expect(selected).toHaveLength(1)
  expect(events[0]).toBe('closed')
  expect(answered[0]!.text).toContain('Bots verified as enabled: 1.')
})

test('a failure once the card closed keeps the selection the bot is told about', async () => {
  const policies = { [`${thisBot}|${mcp}`]: 'all', [`${otherBot}|${mcp}`]: 'all' } as const
  const { post, events } = setup({ conv: conversation({}), policies, wakeFails: true })

  expect((await post({ connection: mcp, botIds: [thisBot, otherBot] })).status).toBe(500)
  expect(events).toEqual(['closed', `select ${thisBot}`, `select ${otherBot}`])
})

test('a card reopened because its bot could not be woken takes only the answer it closed with', async () => {
  const policies = { [`${thisBot}|${mcp}`]: 'all', [`${otherBot}|${mcp}`]: 'all' } as const
  const opts = { conv: conversation({}), policies, wakeFails: true, keepsConclusion: true }
  const { post, answered, events } = setup(opts)

  expect((await post({ connection: mcp, botIds: [thisBot] })).status).toBe(500)
  opts.wakeFails = false
  const other = await post({ connection: mcp, botIds: [otherBot] })

  expect(other.status).toBe(409)
  expect(await other.json()).toMatchObject({ error: { code: 'chat_connect_concluded' } })
  expect(events).toEqual(['closed', `select ${thisBot}`])
  expect((await post({ connection: mcp, botIds: [thisBot] })).status).toBe(200)
  expect(answered).toHaveLength(1)
})

test('a refused MCP answer, or a Plugins connection, selects no MCP server', async () => {
  const mcpCard = setup({ conv: conversation({}), policies: {} })

  expect((await mcpCard.post({ connection: mcp, botIds: [otherBot] })).status).toBe(400)
  expect(mcpCard.selected).toEqual([])
  const plugins = setup()

  expect((await plugins.post({})).status).toBe(200)
  expect(plugins.selected).toEqual([])
})

test('a query-profile MCP server is answered by its versioned key', async () => {
  const { post, answered, selected } = setup({
    conv: conversation({}),
    policies: { [`${thisBot}|${query}`]: 'selected' },
  })

  expect((await post({ connection: query })).status).toBe(200)
  expect(answered.at(-1)!.text).toContain(
    'their own MCP server "docs" (server 64b5f1c2e4b0a1d2c3e4f5c5)',
  )
  expect(selected).toEqual([`${thisBot}|64b5f1c2e4b0a1d2c3e4f5c5`])
  expect(
    (await post({ connection: `mcp:64b5f1c2e4b0a1d2c3e4f5c5:${'a'.repeat(63)}` })).status,
  ).toBe(400)
})
