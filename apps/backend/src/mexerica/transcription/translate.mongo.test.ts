import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, spyOn, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { transcriptionJobs } from './jobs'
import { transcriptionUsage, usageId } from './store'
import { translate } from './translate'

import type { TranscriptionJob } from './jobs'
import type { TranslateDeps } from './translate'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { ProviderUse } from '@/mexerica/metering/sources'

const mongoEnabled = Boolean(process.env.TEST_MONGODB_URI)
const run = randomBytes(6).toString('hex')
const now = new Date('2026-12-05T12:00:00Z')
let count = 0
const person = () => `${run}${String(count++)}`
const usage = (userId: string) => transcriptionUsage().findOne({ _id: usageId(userId, now) })
const full = {
  enabled: true,
  managedKey: 'operator-key',
  apiUrl: 'https://api.example.test',
  translation: { freeChars: 100, overageUsdPerMChars: null, maxChars: 1000 },
} as unknown as MexericaTranscriptionSettings
const none = () => Promise.resolve(null)
const no = () => Promise.resolve(false)
const ownKey = () => Promise.resolve('own-key')

/** A provider double answering in order, and the keys it was called with. */
function answering(answers: [number, unknown][]) {
  const keys: string[] = []
  const deps: TranslateDeps = {
    settings: () => full,
    ownerKey: none,
    deletionPending: no,
    now: () => now,
    sleep: () => Promise.resolve(),
    upstream: (_url, init) => {
      keys.push((init.headers as Record<string, string>).Authorization!)
      const [status, body] = answers.shift() ?? [500, null]

      return Promise.resolve(new Response(JSON.stringify(body), { status }))
    },
  }

  return { deps, keys }
}

const done = (billed: number) => ({
  data: {
    id: 'abc',
    status: 'done',
    characters: billed,
    billedCharacters: billed,
    translations: [{ language: 'en', content: 'Hi' }],
    expiresAt: null,
  },
})

describe.skipIf(!mongoEnabled)('the translate service with MongoDB', () => {
  beforeAll(async () => {
    await connectDb()
  })

  afterAll(async () => {
    await transcriptionUsage().deleteMany({ userId: { $regex: `^${run}` } })
    await transcriptionJobs().deleteMany({ ownerId: { $regex: `^${run}` } })
    await closeDb()
  })

  test('managed: holds, waits, settles by what was billed', async () => {
    const userId = person()
    const { deps, keys } = answering([
      [202, { data: { id: 'abc', status: 'queued' } }],
      [200, done(3)],
    ])
    const result = await translate({ userId, text: 'Olá', source: 'pt', targets: ['en'] }, deps)

    expect(result).toEqual({
      ok: true,
      payment: 'managed',
      translations: [{ language: 'en', content: 'Hi' }],
      characters: 3,
      billedCharacters: 3,
      expiresAt: null,
    })
    expect(keys).toEqual(['operator-key', 'operator-key'])
    expect(await usage(userId)).toMatchObject({ chars: 3, charsReserved: 0 })
  })

  test('managed: past the month is refused before the provider hears of it', async () => {
    const userId = person()
    const { deps, keys } = answering([])
    const text = 'x'.repeat(60)
    const result = await translate({ userId, text, source: 'pt', targets: ['en', 'es'] }, deps)

    expect(result).toEqual({ ok: false, code: 'translation_quota_exceeded' })
    expect(keys).toEqual([])
  })

  test('managed: a failure or a refusal the provider answered gives the hold back', async () => {
    const userId = person()
    const failing = answering([[200, { data: { id: 'abc', status: 'error', error: 'x' } }]])
    const input = { userId, text: 'Olá', source: 'pt', targets: ['en'] }
    const warn = spyOn(console, 'warn').mockImplementation(() => {})

    expect(await translate(input, failing.deps)).toEqual({ ok: false, code: 'translation_failed' })
    expect(await translate(input, answering([[400, null]]).deps)).toEqual({
      ok: false,
      code: 'translation_provider_unreachable',
    })
    expect(await translate(input, answering([[402, null]]).deps)).toEqual({
      ok: false,
      code: 'translation_no_balance',
    })
    expect(await usage(userId)).toMatchObject({ chars: 0, charsReserved: 0, charHolds: {} })
    expect(warn).not.toHaveBeenCalled()
    warn.mockRestore()
  })

  test('managed: an end the provider never confirmed gives the hold back and is logged', async () => {
    const userId = person()
    const input = { userId, text: 'x'.repeat(30), source: 'pt', targets: ['en'] }
    const lost = answering([])
    const lostAfter = answering([
      [202, { data: { id: 'abc', status: 'queued' } }],
      [503, null],
    ])
    const warn = spyOn(console, 'warn').mockImplementation(() => {})
    const unreachable = { ok: false, code: 'translation_provider_unreachable' } as const

    lost.deps.upstream = () => Promise.reject(new Error('socket hang up'))
    expect(await translate(input, lost.deps)).toEqual(unreachable)
    expect(await translate(input, answering([[503, null]]).deps)).toEqual(unreachable)
    expect(await translate(input, lostAfter.deps)).toEqual(unreachable)
    expect(
      await translate(
        input,
        answering([
          [202, { data: { id: 'abc', status: 'queued' } }],
          [429, null],
        ]).deps,
      ),
    ).toEqual(unreachable)
    expect(
      await translate(
        input,
        answering([[200, { data: { ...done(30).data, billedCharacters: null } }]]).deps,
      ),
    ).toEqual(unreachable)
    expect(await usage(userId)).toMatchObject({ chars: 0, charsReserved: 0, charHolds: {} })
    const lines = warn.mock.calls.map(([line]) => String(line))

    warn.mockRestore()
    expect(lines).toHaveLength(5)
    for (const line of lines) {
      expect(JSON.parse(line)).toMatchObject({
        event: 'mexerica.translation.unknown_outcome',
        heldChars: 30,
      })
      expect(line).not.toContain('xxx')
      expect(line).not.toContain('operator-key')
    }
  })

  test("managed: only the person's own transcript is translated", async () => {
    const userId = person()
    const job = (ownerId: string, transcriptId: string) =>
      ({ _id: `${ownerId}-${transcriptId}`, ownerId, transcriptId }) as unknown as TranscriptionJob

    await transcriptionJobs().insertMany([job(userId, 'tr-mine'), job(person(), 'tr-other')])
    const provider = answering([[200, done(5)]])
    const keys = provider.keys
    const translation = { ...full.translation!, maxChars: 50 }
    const deps = { ...provider.deps, settings: () => ({ ...full, translation }) }
    const other = { userId, transcriptId: 'tr-other', targets: ['en'] }

    expect(await translate(other, deps)).toEqual({
      ok: false,
      code: 'translation_request_invalid',
    })
    expect(keys).toEqual([])
    expect(await translate({ ...other, transcriptId: 'tr-mine' }, deps)).toMatchObject({
      ok: true,
      payment: 'managed',
    })
    const own = answering([[200, done(5)]])

    expect(await translate(other, { ...own.deps, ownerKey: ownKey })).toMatchObject({
      ok: true,
      payment: 'personal',
    })
  })

  test('managed: an empty provider balance is told apart', async () => {
    const { deps } = answering([[402, null]])

    expect(
      await translate({ userId: person(), text: 'a', source: 'pt', targets: ['en'] }, deps),
    ).toEqual({ ok: false, code: 'translation_no_balance' })
  })

  test("the person's own key pays first and counts nothing here", async () => {
    const userId = person()
    const { deps, keys } = answering([[200, done(500)]])
    const input = { userId, text: 'x'.repeat(500), source: 'pt', targets: ['en'] }

    expect(await translate(input, { ...deps, ownerKey: ownKey })).toMatchObject({
      ok: true,
      payment: 'personal',
    })
    expect(keys).toEqual(['own-key'])
    expect(await usage(userId)).toBeNull()

    const invalid = answering([[401, null]])

    expect(await translate(input, { ...invalid.deps, ownerKey: ownKey })).toEqual({
      ok: false,
      code: 'translation_key_invalid',
    })
  })

  test('each call goes in the usage record with whose key paid and the billed characters', async () => {
    const metered: ProviderUse[] = []
    const meter = (use: ProviderUse) => {
      metered.push(use)

      return Promise.resolve()
    }
    const context = { teamId: 'team-1', botId: 'bot-1', actorUserId: 'actor-1' }
    const managed = answering([[200, done(4)]])
    const userId = person()

    await translate(
      { userId, text: 'Olá!', source: 'pt', targets: ['en'] },
      { ...managed.deps, meter },
      context,
    )
    const own = answering([[200, done(7)]])

    await translate(
      { userId, text: 'x'.repeat(7), source: 'pt', targets: ['en'] },
      { ...own.deps, ownerKey: ownKey, meter },
    )

    expect(metered).toMatchObject([
      { payerUserId: userId, keySource: 'ours', units: { chars: 4 }, ok: true, context },
      { payerUserId: userId, keySource: 'own', units: { chars: 7 }, ok: true },
    ])
    expect(new Set(metered.map((use) => use.requestId)).size).toBe(2)
  })

  test('off, or a request the provider would refuse, never reaches it', async () => {
    const { deps, keys } = answering([])
    const off = { ...deps, settings: () => ({ ...full, translation: undefined }) }
    const input = { userId: person(), text: 'a', source: 'pt', targets: ['en'] }

    expect(await translate(input, off)).toEqual({ ok: false, code: 'translation_off' })
    expect(await translate({ ...input, source: undefined }, deps)).toEqual({
      ok: false,
      code: 'translation_request_invalid',
    })
    expect(keys).toEqual([])
  })
})
