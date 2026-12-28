import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { closeDb, connectDb } from '@/lib/db'
import { teams } from '@/lib/identity/shared'

import { setAccountBot } from '../connections'
import { completeSignIn, finishCallback, startSignIn } from '../flow'
import { fakeProvider } from '../provider.fixture'
import { OFFICIAL_MCP_PROVIDERS } from '../providers'
import { officialMcpClients, officialMcpConnections, officialMcpPending } from '../store'

import { paidLine, priceLine } from './card'
import { CARD_COPY } from './card-copy'
import { keptAnswer } from './pending'
import { tregToolModule } from './tools'

import type { PaidUse } from './card'
import type { TregToolDeps } from './tools'
import type { PreviewToolContext } from '@/lib/claude-code-preview/preview-tool-context'

const { treg } = OFFICIAL_MCP_PROVIDERS
const teamId = new ObjectId().toHexString()
const userId = new ObjectId().toHexString()
const bot = 'treg-paid-bot'
const initiator = 'i'.repeat(43)
const settings = config.mexericaOfficialMcp
const publicUrl = config.agent.publicBackendUrl
const ctx = { userId, teamId, sessionId: bot, locale: 'en' } as PreviewToolContext

type Sent = { name: string; arguments: Record<string, unknown> }
type Answer = Record<string, unknown> | Response | Promise<Response>

const entry = (extra: Record<string, unknown> = {}, id = 'acme.search') => ({
  endpoint: { id, name: 'Search', kind: 'direct' },
  usd_per_call: 0.00245,
  ...extra,
})

let fake: ReturnType<typeof fakeProvider>
let sent: Sent[]
let shown: PaidUse[]
let quote: Answer
let paid: Answer

const upstream = (async (_url: string, init: { body: Uint8Array }) => {
  const { params } = JSON.parse(new TextDecoder().decode(init.body)) as { params: Sent }

  sent.push(params)
  const answer = await (params.name === 'call' ? paid : quote)

  return answer instanceof Response
    ? answer
    : Response.json({ jsonrpc: '2.0', id: 1, result: { structuredContent: answer } })
}) as never

const deps = (over: Partial<TregToolDeps> = {}): TregToolDeps => ({
  fetch: fake.fetch,
  upstream,
  place: () => Promise.resolve('chat'),
  card: (_ctx, use) => {
    shown.push(use)

    return Promise.resolve('approved')
  },
  ...over,
})

async function connect(allowed = true) {
  const started = await startSignIn({ teamId, userId, provider: 'treg', initiator }, deps())
  const back = await finishCallback('treg', fake.approve(started.authorizeUrl), deps())

  if (!('code' in back)) throw new Error(back.error)
  const view = await completeSignIn(
    { teamId, userId, provider: 'treg', state: back.state, code: back.code, initiator },
    deps(),
  )

  if (allowed) {
    await setAccountBot({
      teamId,
      userId,
      provider: 'treg',
      connection: view.id,
      botId: bot,
      allowed,
    })
  }

  return view
}

async function use(name: string, args: Record<string, unknown>, over: Partial<TregToolDeps> = {}) {
  const handlers = (await tregToolModule(ctx, deps(over))).handlers(ctx)

  return JSON.stringify(await handlers[name]!(args))
}

const paidCalls = () => sent.filter(({ name }) => name === 'call')

describe('the card of a paid Treg use', () => {
  const asked: PaidUse = {
    quote: { id: 'acme.search', name: 'Search', price: 0.00245, limit: 0.05 },
    input: { params: { q: 'café $& {limit}' } },
  }

  for (const language of Object.keys(CARD_COPY) as (keyof typeof CARD_COPY)[]) {
    test(`names the tool and shows the whole input in ${language}`, () => {
      const line = paidLine(language, asked)

      expect(line).toContain('Search (acme.search)')
      expect(line).toContain('{"params":{"q":"café $& {limit}"}}')
      expect(line.replace('{limit}', '')).not.toMatch(/\{(?:tool|price|limit|data)\}/u)
    })
  }

  test('the line a phone shows first starts with the price and the limit', () => {
    const line = priceLine('en', asked.quote).replaceAll('\u00a0', ' ')

    expect(line).toStartWith('Estimated price: USD 0.00245 · Spending limit: USD 0.05 · ')
    expect(line).toEndWith('Search (acme.search)” with your Treg balance')
    expect(line).not.toContain('Data sent')
  })

  test('says the price and the limit, or that the price varies', () => {
    const plain = (use: PaidUse) => paidLine('en', use).replaceAll('\u00a0', ' ')

    expect(plain(asked)).toContain('Estimated price: USD 0.00245 · Spending limit: USD 0.05')
    expect(plain({ ...asked, quote: { ...asked.quote, price: null } })).toContain(
      'Estimated price: varies · Spending limit: USD 0.05',
    )
  })
})

// Real Mongo, never the default database.
describe.skipIf(!process.env.TEST_MONGODB_URI)('paid Treg tools on MongoDB', () => {
  beforeAll(async () => {
    if (
      config.mongoUri !== process.env.TEST_MONGODB_URI ||
      !/^nuphos_test(?:_|$)/u.test(config.mongoDb)
    )
      throw new Error('Use an isolated nuphos_test database')
    await connectDb()
  })

  afterAll(async () => {
    config.mexericaOfficialMcp = settings
    config.agent.publicBackendUrl = publicUrl
    await closeDb()
  })

  beforeEach(async () => {
    config.mexericaOfficialMcp = {
      ...settings,
      enabled: true,
      providers: ['treg'],
      encryptionKey: '11'.repeat(32),
      encryptionKeyPrevious: undefined,
      encryptionKeyId: 'test',
    }
    config.agent.publicBackendUrl = 'https://api.example.test'
    fake = fakeProvider(treg)
    sent = []
    shown = []
    quote = entry()
    paid = { call_id: 'c1', status: 200, cost_usd: 0.00245, body: { found: 3 } }
    for (const each of [officialMcpClients(), officialMcpPending(), officialMcpConnections()])
      await each.deleteMany({} as never)
    await agentConversations().deleteMany({ sessionId: bot })
    await agentConversations().insertOne({
      sessionId: bot,
      userId,
      teamId,
      avatar: '05-rembrandt',
      title: 'Bot',
    } as never)
    await teams().deleteOne({ _id: new ObjectId(teamId) })
    await teams().insertOne({
      _id: new ObjectId(teamId),
      name: 'Team',
      avatarUrl: '',
      ownerID: new ObjectId(),
      contactEmails: [],
      members: [{ userId: new ObjectId(userId), role: 'MEMBER', joinedAt: new Date(0) }],
      createdAt: new Date(),
      updatedAt: new Date(),
    } as never)
  })

  test('the price is read first, and the approved use goes once with that limit', async () => {
    await connect()
    const result = await use('treg_call', {
      toolId: 'acme.search',
      params: { q: 'coffee' },
      maxCostUsd: 0.05,
    })

    expect(shown).toEqual([
      {
        quote: { id: 'acme.search', name: 'Search', price: 0.00245, limit: 0.05 },
        input: { params: { q: 'coffee' } },
      },
    ])
    expect(sent.map(({ name }) => name)).toEqual(['catalog_get', 'call'])
    expect(paidCalls()[0]!.arguments).toEqual({
      endpoint_id: 'acme.search',
      params: { q: 'coffee' },
      max_cost_usd: 0.05,
      idempotency_key: expect.any(String),
    })
    expect(result).toContain('found')
    expect(result).not.toContain('at-')
  })

  test('the catalog price is the limit when the Bot names none', async () => {
    await connect()
    await use('treg_call', { toolId: 'acme.search' })

    expect(paidCalls()[0]!.arguments).toMatchObject({ max_cost_usd: 0.00245 })
  })

  for (const outcome of ['rejected', 'unanswered'] as const) {
    test(`a card that ends ${outcome} sends no paid call`, async () => {
      await connect()
      const result = await use(
        'treg_call',
        { toolId: 'acme.search' },
        { card: () => Promise.resolve(outcome) },
      )

      expect(result).toContain('treg_not_approved')
      expect(paidCalls()).toEqual([])
    })
  }

  test('access taken away while the card is open sends no paid call', async () => {
    const { id } = await connect()
    const result = await use(
      'treg_call',
      { toolId: 'acme.search' },
      {
        card: async () => {
          await setAccountBot({
            teamId,
            userId,
            provider: 'treg',
            connection: id,
            botId: bot,
            allowed: false,
          })

          return 'approved'
        },
      },
    )

    expect(result).toContain('forbidden')
    expect(paidCalls()).toEqual([])
  })

  for (const [name, args, answer] of [
    ['a price that varies and no limit', {}, entry({ usd_per_call: null })],
    ['an entry of another tool', {}, entry({}, 'acme.other')],
    [
      'a tool built by a Treg user',
      {},
      entry({ endpoint: { id: 'acme.search', name: 'x', kind: 'hub' } }),
    ],
    ['no entry', {}, { error: 'unknown endpoint' }],
    ['no answer', {}, new Response('', { status: 500 })],
    ['an input too long to show', { params: { q: 'a'.repeat(3000) } }, entry()],
    ['an invisible character', { params: { q: 'a\u202eb' } }, entry()],
    ['another path', { toolId: 'acme/search' }, entry()],
    ['another variant', { toolId: 'acme.search:free' }, entry()],
    ['headers', { headers: { a: 'b' } }, entry()],
  ] as [string, Record<string, unknown>, Answer][]) {
    test(`${name}: nobody is asked and nothing is spent`, async () => {
      await connect()
      quote = answer
      const result = await use('treg_call', { toolId: 'acme.search', ...args })

      expect(result).toContain('"isError":true')
      expect(shown).toEqual([])
      expect(paidCalls()).toEqual([])
    })
  }

  test('an automation or a shared place never spends', async () => {
    await connect()
    for (const place of ['schedule', null] as const) {
      const result = await use(
        'treg_call',
        { toolId: 'acme.search' },
        { place: () => Promise.resolve(place) },
      )

      expect(result).toContain('never in an automation')
    }
    expect(sent).toEqual([])
  })

  test('an account signed in for lookups only does not spend', async () => {
    fake.state.grantScope = 'treg:catalog treg:read'
    await connect()

    expect(await use('treg_call', { toolId: 'acme.search' })).toContain('treg_lookup_only')
    expect(sent).toEqual([])
  })

  test('a Bot limited by a saved choice does not spend', async () => {
    await connect()
    const asked: unknown[] = []
    const result = await use(
      'treg_call',
      { toolId: 'acme.search' },
      {
        policy: (_pair, action) => {
          asked.push(action)

          return Promise.reject(new Error('refused'))
        },
      },
    )

    expect(asked).toEqual([{ effects: null, verified: true }])
    expect(result).toContain('"isError":true')
    expect(sent).toEqual([])
  })

  test('the tools show only where a Treg account is open', async () => {
    const names = async (over = {}) =>
      (await tregToolModule({ ...ctx, ...over }, deps())).definitions.map(
        (each) => (each as { name: string }).name,
      )

    await connect(false)
    expect(await names()).toEqual([])
    await connect()
    expect(await names()).toEqual(['treg_call', 'treg_answer'])
    expect(await names({ conversationOwnerUserId: 'someone-else' })).toEqual([])
    expect(await names({ agentRuntime: 'antigravity' })).toEqual([])
  })

  test('with two accounts the Bot names one', async () => {
    await connect()
    const started = await startSignIn(
      { teamId, userId, provider: 'treg', initiator, target: { kind: 'add' } },
      deps(),
    )
    const back = await finishCallback('treg', fake.approve(started.authorizeUrl), deps())

    if (!('code' in back)) throw new Error(back.error)
    const { id } = await completeSignIn(
      { teamId, userId, provider: 'treg', state: back.state, code: back.code, initiator },
      deps(),
    )

    await setAccountBot({
      teamId,
      userId,
      provider: 'treg',
      connection: id,
      botId: bot,
      allowed: true,
    })
    expect(await use('treg_call', { toolId: 'acme.search' })).toContain('mexerica-treg-2')
    expect(sent).toEqual([])
    await use('treg_call', { toolId: 'acme.search', account: 'mexerica-treg-2' })
    expect(paidCalls()).toHaveLength(1)
  })

  test('a slow answer is kept for the same conversation, and paid for once', async () => {
    await connect()
    let finish!: (answer: Response) => void

    paid = new Promise((resolve) => {
      finish = resolve
    })
    const quick = { replyWithinMs: 300 }
    const first = await use('treg_call', { toolId: 'acme.search' }, quick)
    const ref = /[0-9a-f]{8}-[0-9a-f-]{27}/u.exec(first)![0]

    expect(first).toContain('running')
    expect(await use('treg_answer', { ref }, quick)).toContain('running')
    expect(keptAnswer(`${userId}:another-chat`, ref)).toBeNull()
    expect(keptAnswer(`${userId}:${bot}`, ref)).not.toBeNull()
    finish(Response.json({ jsonrpc: '2.0', id: 1, result: { structuredContent: { late: 1 } } }))
    expect(await use('treg_answer', { ref })).toContain('late')
    expect(await use('treg_answer', { ref: crypto.randomUUID() })).toContain('treg_answer_gone')
    expect(paidCalls()).toHaveLength(1)
  })

  test('no confirmation from Treg is told as possibly charged, and never repeated', async () => {
    await connect()
    paid = new Response('', { status: 502 })

    expect(await use('treg_call', { toolId: 'acme.search' })).toContain('treg_outcome_unknown')
    expect(paidCalls()).toHaveLength(1)
  })
})
