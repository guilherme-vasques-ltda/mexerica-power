// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
// The call list against a real MongoDB, on fictional data in a throwaway database.
// Runs when TEST_MONGODB_URI is set.
import { afterAll, beforeAll, beforeEach, describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { MongoClient, ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useDb } from '@/lib/test/doubles/db'

import type { McpCallDoc } from './record'
import type { Db } from 'mongodb'

const uri = process.env.TEST_MONGODB_URI
const useFixtureDb = useDb({})
const TEAM = 'team-fixture'
const READER = 'reader-fixture'
const OTHER = 'other-fixture'
const ROUNDS = 3

const conversations = [
  { sessionId: 'mine', userId: READER, teamId: TEAM },
  { sessionId: 'shared', userId: OTHER, teamId: TEAM, generalAccess: 'view' },
  {
    sessionId: 'invited',
    userId: OTHER,
    teamId: TEAM,
    generalAccess: 'none',
    participantIds: [READER],
  },
  { sessionId: 'private', userId: OTHER, teamId: TEAM, generalAccess: 'none' },
  { sessionId: 'other-bot', userId: OTHER, teamId: TEAM, avatar: 'bot', generalAccess: 'view' },
  { sessionId: 'external', userId: OTHER, teamId: TEAM, generalAccess: 'view', external: 'slack' },
  { sessionId: 'other-team', userId: OTHER, teamId: 'team-else', generalAccess: 'view' },
]
const SHOWN = ['mine', 'shared', 'invited']
const HIDDEN = ['private', 'other-bot', 'external', 'other-team', 'no-conversation']

let n = 0
const call = (sessionId: string, over: Partial<McpCallDoc> = {}): McpCallDoc => ({
  _id: ObjectId.createFromTime(1_700_000_000 + ++n),
  teamId: TEAM,
  serverKind: 'native',
  serverId: 'native-tools',
  toolName: `tool_${n}`,
  sessionId,
  startedAt: new Date(1_700_000_000_000 + n * 1000),
  status: 'ok',
  expiresAt: new Date(Date.now() + 3_600_000),
  ...over,
})

describe.skipIf(!uri)('the call list against MongoDB', () => {
  let client: MongoClient
  let database: Db
  let routes: typeof import('./routes')

  beforeAll(async () => {
    client = new MongoClient(uri!)
    database = client.db(`mcp_call_audit_test_${crypto.randomUUID().replaceAll('-', '')}`)
    routes = await import('./routes')
    await database.collection('agent_conversations').insertMany(conversations as never[])
  })

  beforeEach(() => {
    useFixtureDb({ db: () => database })
  })

  afterAll(async () => {
    await database.dropDatabase()
    await client.close()
  })

  const app = (
    membership: () => Promise<{ role?: string } | null> = async () => ({ role: 'MEMBER' }),
  ) => {
    const hono = new Hono()

    hono.route(
      '/m',
      routes.createMcpCallAuditRoutes({
        enabled: () => true,
        available: () => true,
        membership,
        authenticate: async (c, next) => {
          c.set('userId' as never, READER as never)
          await next()
        },
        verifyTeamId: async (_c, team) => team,
        serverLabels: async () => new Map(),
      }),
    )
    hono.onError(errorHandler)

    return hono
  }

  const reseed = async (docs: McpCallDoc[]) => {
    const audit = database.collection<McpCallDoc>('mexerica_mcp_call_audit')

    await audit.deleteMany({})
    if (docs.length > 0) await audit.insertMany(docs)
  }

  async function pages(limit = 2, query = '') {
    const out: string[] = []
    let cursor: string | null = null

    for (let guard = 0; guard < 50; guard++) {
      const after = cursor ? `&afterId=${cursor}` : ''
      const res = await app().request(`/m/calls?teamId=${TEAM}&limit=${limit}${query}${after}`)
      const text = await res.text()

      expect(res.status).toBe(200)
      out.push(text)
      cursor = (JSON.parse(text) as { nextCursor: string | null }).nextCursor
      if (!cursor) return out
    }
    throw new Error('the list did not end')
  }

  test('hidden calls, none, one, many or interleaved, never change a page or a cursor', async () => {
    for (let round = 0; round < ROUNDS; round++) {
      n = 0
      const stamp = (ns: number) => ns
      const visible = [1, 2, 3, 4, 5, 6, 7].map((i) =>
        call(SHOWN[i % 3]!, { startedAt: new Date(stamp(i)) }),
      )

      await reseed(visible)
      const baseline = await pages()

      expect(baseline.length).toBeGreaterThan(1)
      const hiddenCall = (i: number) => call(HIDDEN[i % HIDDEN.length]!)
      const variants = [
        [...visible, hiddenCall(0)],
        [...visible, ...Array.from({ length: 80 }, (_, i) => hiddenCall(i))],
        [
          ...visible.slice(0, 3),
          hiddenCall(1),
          ...visible.slice(3, 5),
          hiddenCall(2),
          hiddenCall(3),
          ...visible.slice(5),
        ],
      ]

      for (const docs of variants) {
        await reseed(docs)
        expect(await pages()).toEqual(baseline)
      }
    }
  })

  test('hidden calls inserted before, between and after leave the ids and order alone', async () => {
    n = 0
    const first = call('mine')
    const hiddenBefore = call('private')
    const second = call('shared')
    const hiddenAfter = call('external')

    await reseed([first, hiddenBefore, second, hiddenAfter])
    const [page] = await pages(10)
    const ids = (JSON.parse(page!) as { calls: { id: string }[] }).calls.map((c) => c.id)

    expect(ids).toEqual([second._id.toHexString(), first._id.toHexString()])
  })

  test('a call past its expiry is not listed, even before the database removes it', async () => {
    n = 0
    const live = call('mine')
    const expired = call('mine', { expiresAt: new Date(Date.now() - 1000) })

    await reseed([live, expired])
    const body = (await pages(10)).join('')

    expect(body).toContain(live._id.toHexString())
    expect(body).not.toContain(expired._id.toHexString())
  })

  test('a reader removed from the team gets 403 and sees nothing', async () => {
    n = 0
    await reseed([call('mine')])
    const res = await app(async () => null).request(`/m/calls?teamId=${TEAM}`)

    expect(res.status).toBe(403)
    expect(await res.text()).not.toContain('tool_')
  })

  test('an external, private, other-team or conversation-less call is not listed', async () => {
    n = 0
    const docs = HIDDEN.map((session) => call(session, { toolName: `secret_${session}` }))

    await reseed([...docs, call('mine', { toolName: 'plain' })])
    const body = (await pages(10)).join('')

    expect(body).toContain('plain')
    expect(body).not.toContain('secret_')
  })
})
