// The phone takes the same one turn a day as the Desktop, against a real MongoDB.
// Runs when TEST_MONGODB_URI is set, with MONGODB_URI pointing at the same server.
import {
  afterAll,
  beforeAll,
  beforeEach,
  describe,
  expect,
  setDefaultTimeout,
  test,
} from 'bun:test'
import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db'
import { agentTokenUsage } from '@/lib/agent/token-usage'
import { closeDb, connectDb, db } from '@/lib/db'
import { teams, users } from '@/lib/identity/shared'

import { saveSilence } from '../silence/store'

import { createUsageSpikePush } from './push'
import { checkUsageSpike } from './service'
import { claimNotice, readSpikeRow, saveNotice, saveSpikeChoice } from './store'
import { takeTerminalNotice } from './terminal'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const ANA = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const DAY = '2026-12-22'
const NOW = new Date('2026-12-22T18:00:00Z')
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)

type Device = { platform: 'ios' | 'android'; token: string; projectId?: string }
let devices: Device[]
let android: { data: Record<string, string> }[]
let ios: Record<string, unknown>[]

const phones = {
  credentials: () => ({}),
  send: async (_credentials: unknown, { payload }: { payload: Record<string, unknown> }) => {
    ios.push(payload)

    return { status: 200 }
  },
  devices: { listForUser: async () => devices, removeToken: async () => undefined },
  now: () => Date.now(),
  fcmProject: () => 'project',
  sendFcm: async (_project: string, body: { message: { data: Record<string, string> } }) => {
    android.push(body.message)

    return { status: 200, deadToken: false }
  },
  language: async () => 'pt-BR',
}
// A new one each test: it holds back repeats of a key for some seconds.
let push: ReturnType<typeof createUsageSpikePush>
const check = (minutes: number) => checkUsageSpike(ANA, TEAM, later(minutes), push)
const shown = async () => (await readSpikeRow(ANA))?.notice?.shown

describe.skipIf(!hasMongo)('the phone notice of unusual use, with MongoDB', () => {
  setDefaultTimeout(30_000)
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_usage_spike_push_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
  })
  beforeEach(async () => {
    devices = [
      { platform: 'android', token: 'a', projectId: 'project' },
      { platform: 'ios', token: 'i' },
    ]
    android = []
    ios = []
    push = createUsageSpikePush(phones as never)
    await Promise.all(
      [
        agentTokenUsage(),
        agentConversations(),
        users(),
        teams(),
        db().collection('mexerica_usage_spike_v1'),
        db().collection('mexerica_notice_silence_v1'),
      ].map((collection) => collection.deleteMany({})),
    )
    await users().insertOne({ _id: new ObjectId(ANA), email: 'ana@example.test' } as never)
    await teams().insertOne({
      _id: new ObjectId(TEAM),
      name: 'Equipe',
      ownerID: new ObjectId(ANA),
      createdAt: NOW,
      members: [{ userId: new ObjectId(ANA), role: 'EDITOR' }],
    } as never)
    await agentConversations().insertOne({
      sessionId: 'chat',
      teamId: TEAM,
      userId: ANA,
      title: 'Revisar catálogo',
    } as never)
    await agentTokenUsage().insertMany(
      (['18', '19', '21', '22'] as const).flatMap((day) =>
        (['step_total', 'input'] as const).map((kind) => ({
          recordId: new ObjectId().toHexString(),
          sessionId: 'chat',
          userId: ANA,
          teamId: TEAM,
          operation: 'agent.turn',
          source: 'agent-runtime' as const,
          accounting: 'upstream_reported' as const,
          provider: 'claude-code',
          modelId: 'claude-opus-5',
          kind,
          tokens: {
            [kind === 'input' ? 'inputTokens' : 'totalTokens']: day === '22' ? 4e6 : 1e6,
          },
          createdAt: new Date(`2026-12-${day}T15:00:00Z`),
        })),
      ),
    )
    await saveSpikeChoice(ANA, { timeZone: 'America/Sao_Paulo' })
  })
  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test('waits for the Desktop, then tells the phones once and opens the conversation', async () => {
    await check(0)
    expect([android.length, ios.length]).toEqual([0, 0])
    await check(11)
    expect(android[0]?.data).toMatchObject({
      kind: 'mexerica-usage-spike',
      conversationId: 'chat',
      title: 'Hoje você já usou 4 vezes o seu normal',
    })
    // An older Android app would take this for a reply in the chat.
    expect(android[0]?.data).not.toHaveProperty('sessionId')
    expect(ios[0]).toMatchObject({ teamId: TEAM, sessionId: 'chat', accountId: ANA })
    await check(22)
    expect([android.length, ios.length]).toEqual([1, 1])
    // The Desktop does not say it again.
    expect(await claimNotice(ANA, TEAM, DAY)).toBe(false)
  })

  test('a Desktop that told it first leaves the phones quiet', async () => {
    await check(0)
    await claimNotice(ANA, TEAM, DAY)
    await check(11)
    expect([android.length, ios.length]).toEqual([0, 0])
  })

  test('without a phone, the Desktop can still tell it', async () => {
    devices = []
    await check(0)
    await check(11)
    expect(await shown()).toBe(false)
  })

  test('silenced, it neither rings nor is told later', async () => {
    await saveSilence(ANA, { choice: 'one_hour', timeZone: 'UTC' }, NOW)
    await check(0)
    await check(11)
    await check(90)
    expect([android.length, ios.length]).toEqual([0, 0])
    expect(await shown()).toBe(true)
  })

  test('off, on another day or out of the team, nothing goes to the phone', async () => {
    await check(0)
    await saveSpikeChoice(ANA, { enabled: false })
    await check(11)
    await saveSpikeChoice(ANA, { enabled: true })
    await teams().updateOne(
      { _id: new ObjectId(TEAM) },
      { $set: { 'members.0.deletedAt': new Date() } },
    )
    await check(22)
    await check(24 * 60)
    expect([android.length, ios.length]).toEqual([0, 0])
    expect(await saveNotice(ANA, (await readSpikeRow(ANA))!.notice!)).toBe(false)
  })

  test('the command line tells it once, and the phones then stay quiet', async () => {
    const viewer = { userId: ANA, teamId: TEAM, teamRole: 'EDITOR' as const }

    expect(await takeTerminalNotice(viewer, 'pt-BR', later(0))).toBeNull()
    await check(0)
    await saveSilence(ANA, { choice: 'one_hour', timeZone: 'UTC' }, NOW)
    expect(await takeTerminalNotice(viewer, 'pt-BR', later(1))).toBeNull()
    expect(await shown()).toBe(false)
    expect(await takeTerminalNotice(viewer, 'pt-BR', later(24 * 60))).toBeNull()
    expect(await takeTerminalNotice(viewer, 'pt-BR', later(61))).toEqual({
      title: 'Hoje você já usou 4 vezes o seu normal',
      body: expect.stringContaining('“Revisar catálogo”'),
    })
    expect(await takeTerminalNotice(viewer, 'pt-BR', later(62))).toBeNull()
    await check(70)
    expect([android.length, ios.length]).toEqual([0, 0])
  })
})
