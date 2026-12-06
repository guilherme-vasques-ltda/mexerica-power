import { randomBytes } from 'node:crypto'

import { afterAll, beforeAll, describe, expect, test } from 'bun:test'

import { closeDb, connectDb } from '@/lib/db'

import { transcriptionUsage, usageId } from './store'
import { translate } from './translate'

import type { TranslateDeps } from './translate'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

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

  test('managed: a failure or an unreachable provider gives the hold back', async () => {
    const userId = person()
    const failing = answering([[200, { data: { id: 'abc', status: 'error', error: 'x' } }]])
    const input = { userId, text: 'Olá', source: 'pt', targets: ['en'] }

    expect(await translate(input, failing.deps)).toEqual({ ok: false, code: 'translation_failed' })
    expect(await translate(input, answering([[503, null]]).deps)).toEqual({
      ok: false,
      code: 'translation_provider_unreachable',
    })
    expect(await usage(userId)).toMatchObject({ chars: 0, charsReserved: 0, charHolds: {} })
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
