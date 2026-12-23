// The day's one notice against a real MongoDB: whose use counts, whose day it is, and that two
// checks at once, a restart, a deleted team and a deleted account behave.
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
import { users } from '@/lib/identity/shared'

import { checkUsageSpike, readUsageSpike } from './service'
import {
  claimNotice,
  eraseAccountUsageSpike,
  eraseTeamUsageSpike,
  readSpikeRow,
  saveSpikeChoice,
} from './store'

const hasMongo = Boolean(
  process.env.TEST_MONGODB_URI && process.env.TEST_MONGODB_URI === config.mongoUri,
)
const ANA = new ObjectId().toHexString()
const BIA = new ObjectId().toHexString()
const TEAM = new ObjectId().toHexString()
const OTHER = new ObjectId().toHexString()
const ZONE = 'America/Sao_Paulo'
// 22:30 on the 22nd in São Paulo, already the 23rd in UTC.
const NOW = new Date('2026-12-23T01:30:00Z')
const later = (minutes: number) => new Date(NOW.getTime() + minutes * 60_000)
const viewer = { userId: ANA, teamId: TEAM, teamRole: 'EDITOR' as const }

type Use = {
  at: string
  millions: number
  session?: string
  user?: string
  actor?: string
  team?: string
  model?: string
}

/** One turn's rows; a million input tokens of Opus 5 is $5 at list prices. */
async function use(...turns: Use[]) {
  await agentTokenUsage().insertMany(
    turns.flatMap((turn) =>
      (['step_total', 'input'] as const).map((kind) => ({
        recordId: new ObjectId().toHexString(),
        sessionId: turn.session ?? 'ana-task',
        userId: turn.user ?? ANA,
        ...(turn.actor ? { actorUserId: turn.actor } : {}),
        teamId: turn.team ?? TEAM,
        operation: 'agent.turn',
        source: 'agent-runtime' as const,
        accounting: 'upstream_reported' as const,
        provider: 'claude-code',
        modelId: turn.model ?? 'claude-opus-5',
        kind,
        tokens: {
          [kind === 'input' ? 'inputTokens' : 'totalTokens']: turn.millions * 1_000_000,
        },
        createdAt: new Date(turn.at),
      })),
    ),
  )
}

const normalDays = (team = TEAM) =>
  use(
    ...['2026-12-18', '2026-12-19', '2026-12-21'].map((day) => ({
      at: `${day}T15:00:00Z`,
      millions: 1,
      team,
    })),
  )

describe.skipIf(!hasMongo)('unusual use, with MongoDB', () => {
  setDefaultTimeout(30_000)
  const savedDb = config.mongoDb
  const testDb = `nuphos_test_usage_spike_${new ObjectId().toHexString()}`

  beforeAll(async () => {
    await closeDb()
    Object.assign(config, { mongoDb: testDb })
    await connectDb()
  })
  beforeEach(async () => {
    await Promise.all([
      agentTokenUsage().deleteMany({}),
      agentConversations().deleteMany({}),
      users().deleteMany({}),
      db().collection('mexerica_usage_spike_v1').deleteMany({}),
    ])
    await users().insertMany(
      [ANA, BIA].map((id) => ({ _id: new ObjectId(id), email: `${id}@example.test` })) as never,
    )
    await agentConversations().insertMany([
      { sessionId: 'ana-task', teamId: TEAM, userId: ANA, title: 'Revisar catálogo' },
      { sessionId: 'ana-small', teamId: TEAM, userId: ANA, title: 'Outra' },
      { sessionId: 'bia-bot', teamId: TEAM, userId: BIA, title: 'Segredo da Bia' },
    ] as never)
  })
  afterAll(async () => {
    if (db().databaseName === testDb) await db().dropDatabase()
    await closeDb()
    Object.assign(config, { mongoDb: savedDb })
  })

  test('a day far above normal tells once, with the multiple and the conversation', async () => {
    await normalDays()
    await use(
      { at: '2026-12-22T12:00:00Z', millions: 3 },
      { at: '2026-12-23T01:00:00Z', millions: 0.7, session: 'ana-small' },
    )
    const { enabled, notice } = await readUsageSpike(viewer, ZONE, NOW)

    expect(enabled).toBe(true)
    expect(notice).toEqual({
      unit: 'cost',
      multiple: 3.7,
      average: 5,
      today: expect.closeTo(18.5, 6),
      day: '2026-12-22',
      shown: false,
      conversation: { sessionId: 'ana-task', title: 'Revisar catálogo' },
    })
    expect(await Promise.all([1, 2].map(() => claimNotice(ANA, TEAM, '2026-12-22')))).toEqual(
      expect.arrayContaining([true, false]),
    )
    // More use the same day, seen after a restart, does not tell again.
    await use({ at: '2026-12-23T01:35:00Z', millions: 20 })
    await checkUsageSpike(ANA, TEAM, later(20))
    expect((await readUsageSpike(viewer, ZONE, later(21))).notice).toMatchObject({
      multiple: 3.7,
      shown: true,
    })
    // Past midnight it is no longer today's.
    expect((await readUsageSpike(viewer, ZONE, new Date('2026-12-23T03:05:00Z'))).notice).toBeNull()
  })

  test('a normal day tells nothing', async () => {
    await normalDays()
    await use({ at: '2026-12-22T12:00:00Z', millions: 1.2 })
    expect(await readUsageSpike(viewer, ZONE, NOW)).toEqual({ enabled: true, notice: null })
  })

  test('two turns ending together keep one notice, and the next check waits', async () => {
    await normalDays()
    await saveSpikeChoice(ANA, { timeZone: ZONE })
    await use({ at: '2026-12-22T12:00:00Z', millions: 1 })
    await checkUsageSpike(ANA, TEAM, NOW)
    await use({ at: '2026-12-22T13:00:00Z', millions: 9 })
    await checkUsageSpike(ANA, TEAM, later(9))
    expect((await readSpikeRow(ANA))?.notice).toBeUndefined()
    await Promise.all([1, 2, 3].map(() => checkUsageSpike(ANA, TEAM, later(11))))
    expect((await readSpikeRow(ANA))?.notice).toMatchObject({ multiple: 10, day: '2026-12-22' })
  })

  test('a second team the same day does not tell again', async () => {
    await normalDays()
    await normalDays(OTHER)
    await use(
      { at: '2026-12-22T12:00:00Z', millions: 4 },
      { at: '2026-12-22T12:00:00Z', millions: 9, team: OTHER },
    )
    await readUsageSpike(viewer, ZONE, NOW)
    expect((await readUsageSpike({ ...viewer, teamId: OTHER }, ZONE, later(1))).notice).toBeNull()
    expect(await claimNotice(ANA, OTHER, '2026-12-22')).toBe(false)
    expect((await readSpikeRow(ANA))?.notice?.teamId).toBe(TEAM)
  })

  test('other people and other teams are not in the count nor in the words', async () => {
    await normalDays()
    await use(
      { at: '2026-12-22T12:00:00Z', millions: 1 },
      { at: '2026-12-22T12:00:00Z', millions: 50, user: BIA, session: 'bia-bot' },
      // Bia wrote in Ana's conversation: hers.
      { at: '2026-12-22T12:00:00Z', millions: 50, actor: BIA },
      { at: '2026-12-22T12:00:00Z', millions: 50, team: OTHER },
    )
    expect((await readUsageSpike(viewer, ZONE, NOW)).notice).toBeNull()
    // Ana's own use in Bia's Bot counts, but its name is not hers to see.
    await use({
      at: '2026-12-22T14:00:00Z',
      millions: 9,
      user: BIA,
      actor: ANA,
      session: 'bia-bot',
    })
    const { notice } = await readUsageSpike(viewer, ZONE, later(11))

    expect(notice).toMatchObject({ multiple: 10, conversation: null })
  })

  test('the day is the person’s own, and going back a day by travel tells nothing again', async () => {
    await normalDays()
    await use({ at: '2026-12-22T12:00:00Z', millions: 4 })
    // In Tokyo the 22nd 12:00Z is still the 22nd, but now is the 23rd: a quiet day so far.
    expect((await readUsageSpike(viewer, 'Asia/Tokyo', NOW)).notice).toBeNull()
    expect((await readUsageSpike(viewer, ZONE, later(11))).notice?.day).toBe('2026-12-22')
    expect((await readUsageSpike(viewer, 'Asia/Tokyo', later(22))).notice).toBeNull()
    await claimNotice(ANA, TEAM, '2026-12-22')
    expect((await readUsageSpike(viewer, ZONE, later(33))).notice?.shown).toBe(true)
  })

  test('days are whole across a clock change', async () => {
    const zone = 'America/New_York'

    // Clocks go back on November 7, 2027: that day has 25 hours.
    await use(
      { at: '2027-11-05T16:00:00Z', millions: 1 },
      { at: '2027-11-06T16:00:00Z', millions: 1 },
      { at: '2027-11-07T04:30:00Z', millions: 0.5 },
      { at: '2027-11-08T04:30:00Z', millions: 0.5 },
      { at: '2027-11-08T16:00:00Z', millions: 4 },
    )
    const { notice } = await readUsageSpike(viewer, zone, new Date('2027-11-08T17:00:00Z'))

    expect(notice).toMatchObject({ day: '2027-11-08', multiple: 4 })
  })

  test('a model without a price compares by volume', async () => {
    await normalDays()
    await use(
      { at: '2026-12-22T12:00:00Z', millions: 5 },
      { at: '2026-12-20T12:00:00Z', millions: 1, model: 'some-model' },
    )
    expect((await readUsageSpike(viewer, ZONE, NOW)).notice).toMatchObject({
      unit: 'tokens',
      multiple: 5,
      average: 1_000_000,
    })
  })

  test('off tells nothing, and an unknown time zone compares nothing', async () => {
    await normalDays()
    await use({ at: '2026-12-22T12:00:00Z', millions: 9 })
    await checkUsageSpike(ANA, TEAM, NOW)
    expect(await readSpikeRow(ANA)).toBeNull()
    await saveSpikeChoice(ANA, { enabled: false })
    expect(await readUsageSpike(viewer, ZONE, NOW)).toEqual({ enabled: false, notice: null })
    expect((await readSpikeRow(ANA))?.notice).toBeUndefined()
    await saveSpikeChoice(ANA, { enabled: true })
    expect((await readUsageSpike(viewer, ZONE, NOW)).notice?.multiple).toBe(9)
  })

  test('a deleted team and a deleted account take the record with them', async () => {
    await normalDays()
    await use({ at: '2026-12-22T12:00:00Z', millions: 9 })
    await readUsageSpike(viewer, ZONE, NOW)
    await eraseTeamUsageSpike(TEAM)
    expect(await readSpikeRow(ANA)).toEqual({ _id: new ObjectId(ANA), timeZone: ZONE, checks: {} })
    await eraseAccountUsageSpike(ANA)
    expect(await saveSpikeChoice(ANA, { enabled: true })).toBe(false)
    await readUsageSpike(viewer, ZONE, later(11))
    expect(await readSpikeRow(ANA)).toBeNull()
  })
})
