import { afterAll, beforeAll, describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { closeDb, connectDb } from '@/lib/db'
import { usageEvents } from '@/mexerica/metering/events'

import { VOICE_TEAM_DATA } from '../../team-data/voice-data'
import { audioUsageCollection } from '../audio-tools/store'
import { voicePreferenceCollection } from '../speech-voices'

import { mongoCostCapStore } from './cap'
import { monthUsage } from './usage'

import type { UsageEvent } from '@/mexerica/metering/events'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const person = new ObjectId().toHexString()
const other = new ObjectId().toHexString()
const leaving = new ObjectId().toHexString()
const BOT = `bot-${person}`
const NOW = new Date('2026-12-19T12:00:00Z')

const event = (n: number, fields: Partial<UsageEvent>): UsageEvent => ({
  _id: `cost-test:${person}:${String(n)}`,
  at: new Date('2026-12-10T10:00:00Z'),
  service: 'voice-dictation',
  provider: 'openai',
  model: 'gpt-transcribe',
  payerUserId: person,
  actorUserId: null,
  teamId: null,
  botId: null,
  keySource: 'own',
  units: { seconds: 60 },
  status: 'ok',
  costUsd: null,
  priceVersion: null,
  ...fields,
})

describe.skipIf(!mongoEnabled)('voice cost with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await usageEvents().deleteMany({ payerUserId: { $in: [person, other] } })
    await audioUsageCollection().deleteMany({ payerUserId: person })
    await voicePreferenceCollection().deleteMany({ _id: { $in: [person, other, leaving] } })
    await closeDb()
  })

  test("the month sums only the person's own-key uses, by provider, and per Bot when asked", async () => {
    await usageEvents().insertMany([
      event(1, {}),
      event(2, { units: { seconds: 30 } }),
      event(3, {
        service: 'voice-speech',
        provider: 'xai',
        model: null,
        units: { chars: 500 },
        botId: BOT,
      }),
      event(4, { keySource: 'ours', units: { seconds: 999 } }),
      event(5, { status: 'failed', units: { seconds: 999 } }),
      event(6, { at: new Date('2026-11-30T23:59:59Z'), units: { seconds: 999 } }),
      event(7, { payerUserId: other, units: { seconds: 999 } }),
      event(8, { service: 'jev', units: { seconds: 999 } }),
      event(9, {
        service: 'transcription',
        provider: 'deepgram',
        model: null,
        botId: BOT,
        units: { seconds: 120 },
      }),
    ])
    await audioUsageCollection().insertMany([
      {
        _id: `${BOT}:2026-12-02`,
        botId: BOT,
        teamId: 't',
        payerUserId: person,
        day: '2026-12-02',
        count: 3,
        byTool: {},
        expiresAt: new Date('2027-03-01'),
      },
      {
        _id: `${BOT}:2026-11-29`,
        botId: BOT,
        teamId: 't',
        payerUserId: person,
        day: '2026-11-29',
        count: 9,
        byTool: {},
        expiresAt: new Date('2027-03-01'),
      },
    ])
    const rows = await monthUsage(person, NOW)
    const byBlock = Object.fromEntries(rows.map((row) => [row.block, row]))

    expect(rows).toHaveLength(4)
    expect(byBlock.dictation).toEqual({
      block: 'dictation',
      provider: 'openai',
      model: 'gpt-transcribe',
      amount: 90,
      uses: 2,
    })
    expect(byBlock.readAloud).toMatchObject({ provider: 'xai', amount: 500, uses: 1 })
    expect(byBlock.transcription).toMatchObject({ provider: 'deepgram', amount: 120 })
    expect(byBlock.audioTools).toMatchObject({ amount: 3, uses: 3 })
    const bot = await monthUsage(person, NOW, BOT)

    expect(bot.map((row) => row.block).sort((a, b) => a.localeCompare(b))).toEqual([
      'audioTools',
      'readAloud',
      'transcription',
    ])
    expect(await monthUsage(other, NOW, BOT)).toEqual([])
  })

  test('a cap is unset by default, saved, removed, and gone with the account', async () => {
    const store = mongoCostCapStore(() => Promise.resolve(false))

    expect(await store.read(person)).toBeNull()
    await store.save(person, 12.5)
    expect(await store.read(person)).toBe(12.5)
    expect(await store.read(other)).toBeNull()
    await store.save(person, null)
    expect(await store.read(person)).toBeNull()
    await store.save(person, 3)
    await VOICE_TEAM_DATA.find(
      (data) => data.collection === 'mexerica_voice_preferences',
    )?.eraseAccount?.(person)
    expect(await store.read(person)).toBeNull()
  })

  test('speech groups keep complete measurements separate from legacy and incomplete uses', async () => {
    const speech: Partial<UsageEvent> = {
      service: 'voice-speech',
      provider: 'google',
      model: 'gemini-3.8-flash-tts',
      at: new Date('2026-12-31T23:59:59Z'),
    }

    await usageEvents().insertMany([
      event(10, { ...speech, units: { chars: 20, inputTokens: 7, outputTokens: 25 } }),
      event(11, { ...speech, units: { chars: 15 } }),
      event(12, { ...speech, units: { chars: 10, inputTokens: 99 } }),
      event(13, {
        ...speech,
        status: 'failed',
        units: { chars: 10, inputTokens: 1, outputTokens: 1 },
      }),
      event(14, {
        ...speech,
        at: new Date('2027-01-01T00:00:00Z'),
        units: { chars: 10, inputTokens: 4, outputTokens: 8 },
      }),
    ])

    expect((await monthUsage(person, NOW)).find((row) => row.provider === 'google')).toMatchObject({
      amount: 45,
      uses: 3,
      speechTokens: { input: 7, output: 25, uses: 1 },
    })
    expect((await monthUsage(person, new Date('2027-01-01T00:00:00Z')))[0]).toMatchObject({
      speechTokens: { input: 4, output: 8, uses: 1 },
    })
  })

  test('a cap saved while the account is being deleted does not outlive it', async () => {
    const store = mongoCostCapStore((userId) => Promise.resolve(userId === leaving))

    expect(
      await store.save(leaving, 5).catch((error: unknown) => (error as { code?: string }).code),
    ).toBe('account_deletion_pending')
    expect(await voicePreferenceCollection().findOne({ _id: leaving })).toBeNull()
  })
})
