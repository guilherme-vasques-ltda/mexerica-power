// How a server with translation and the apps of either version get along: an app of today reads
// the same transcription offer and usage it always did, and an app that knows translation finds
// nothing of it on a server that does not offer it, so it shows nothing new.
import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'
import { ObjectId } from 'mongodb'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { memoryDeps } from '@/mexerica/voice/test-doubles'
import { requireAuth } from '@/middleware/auth'

import { transcriptionCapabilities } from './capabilities'
import { createTranscriptionRoutes } from './routes'

import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { Upstream } from '@/mexerica/voice/keys'

const owner = { id: new ObjectId().toHexString() }

useIdentity({
  authenticateToken: () => Promise.resolve({ user: owner, sessionId: 'fixture-app' } as never),
})

const base: MexericaTranscriptionSettings = {
  enabled: true,
  managedKey: 'operator-key',
  freeMinutes: 0,
  overageUsdPerHour: 1,
  maxFileMinutes: 60,
  maxFileBytes: 1024,
  alertMinutes: null,
  apiUrl: 'https://transcription.test',
  uploadHosts: [],
}
const translation = { freeChars: 100, overageUsdPerMChars: 3, maxChars: 5000 }
const withTranslation = { ...base, translation }
const KEY = 'mamute-0123456789abcdefWXYZ'

function setup(settings: MexericaTranscriptionSettings, balance = '{"data":{"availableUsd":1}}') {
  const seen: string[] = []
  const upstream: Upstream = (url) => {
    seen.push(url)

    return Promise.resolve(
      new Response(url.endsWith('/v1/translations/balance') ? balance : '{"data":{}}'),
    )
  }
  const deps = {
    ...memoryDeps({ upstream }),
    monthUsage: () =>
      Promise.resolve({
        month: '2026-12',
        usedMinutes: 1,
        reservedMinutes: 0,
        limitMinutes: 10,
      }),
    monthChars: () =>
      Promise.resolve({
        month: '2026-12',
        usedChars: 60,
        reservedChars: 40,
        limitChars: 100,
      }),
  }
  const app = new Hono()
    .use('*', requireAuth)
    .route(
      '/agent',
      createTranscriptionRoutes(() => settings, deps),
    )
    .onError(errorHandler)
  const call = async (method: string, path: string, body?: unknown) => {
    const response = await app.request(`/agent/mexerica-transcription${path}`, {
      method,
      headers: { Authorization: 'Bearer t', 'Content-Type': 'application/json' },
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    })

    return { status: response.status, body: (await response.json()) as Record<string, unknown> }
  }

  return { call, seen }
}

describe('the translation offer', () => {
  test('the transcription offer is the same with translation on: an app of today reads it as is', () => {
    const before = transcriptionCapabilities(base, true)
    const after = transcriptionCapabilities(withTranslation, true)

    expect(after.transcription).toEqual(before.transcription)
    expect(after.translation).toEqual({
      version: 1,
      personalKey: true,
      managed: true,
      overage: true,
      maxChars: 5000,
    })
  })

  test('absent where translation is off: an app that knows it shows nothing new', () => {
    expect(transcriptionCapabilities(base, true).translation).toBeUndefined()
    expect(transcriptionCapabilities({ ...withTranslation, enabled: false }, true)).toEqual({})
  })

  test('only where someone can pay; buying more only where the operator priced it', () => {
    expect(transcriptionCapabilities({ ...withTranslation, managedKey: undefined }, false)).toEqual(
      {},
    )
    expect(
      transcriptionCapabilities(
        { ...base, managedKey: undefined, translation: { ...translation, overageUsdPerMChars: 3 } },
        true,
      ).translation,
    ).toEqual({ version: 1, personalKey: true, maxChars: 5000 })
    expect(
      transcriptionCapabilities(
        { ...base, translation: { ...translation, overageUsdPerMChars: null } },
        false,
      ).translation,
    ).toEqual({ version: 1, managed: true, maxChars: 5000 })
  })

  test('never announces the key, the free characters or the price', () => {
    const body = JSON.stringify(transcriptionCapabilities(withTranslation, true))

    expect(body).not.toContain('operator-key')
    expect(body).not.toContain('100')
    expect(body).not.toContain(':3')
  })
})

describe('translation usage', () => {
  test('beside the minutes, which keep their shape, with the code once the month is full', async () => {
    const { call } = setup(withTranslation)

    expect((await call('GET', '/usage')).body).toEqual({
      usage: { month: '2026-12', usedMinutes: 1, reservedMinutes: 0, limitMinutes: 10 },
      translation: {
        month: '2026-12',
        usedChars: 60,
        reservedChars: 40,
        limitChars: 100,
        code: 'translation_quota_exceeded',
      },
    })
  })

  test('absent where translation is off', async () => {
    const { call } = setup(base)

    expect((await call('GET', '/usage')).body).toEqual({
      usage: { month: '2026-12', usedMinutes: 1, reservedMinutes: 0, limitMinutes: 10 },
    })
  })
})

describe('the key check with translation', () => {
  test("a key without translation balance still transcribes; translation's state is apart", async () => {
    const { call, seen } = setup(withTranslation, '{"data":{"availableUsd":0}}')
    const saved = await call('PUT', '/keys/mamute', { key: KEY })

    expect(saved.status).toBe(200)
    expect(saved.body).toMatchObject({
      key: { status: 'ok' },
      translation: { status: 'no_balance' },
    })
    expect((await call('POST', '/keys/mamute/test')).body).toMatchObject({
      key: { status: 'ok' },
      translation: { status: 'no_balance' },
    })
    expect(seen).toEqual([
      'https://transcription.test/v1/transcripts/balance',
      'https://transcription.test/v1/translations/balance',
      'https://transcription.test/v1/transcripts/balance',
      'https://transcription.test/v1/translations/balance',
    ])
  })

  test('where translation is off, only the transcription balance is read', async () => {
    const { call, seen } = setup(base)
    const saved = await call('PUT', '/keys/mamute', { key: KEY })

    expect(saved.body).not.toHaveProperty('translation')
    expect(seen).toEqual(['https://transcription.test/v1/transcripts/balance'])
  })
})
