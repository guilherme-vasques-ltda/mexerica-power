import '@/routes/agent'

import { describe, expect, test } from 'bun:test'
import { Hono } from 'hono'

import { errorHandler } from '@/lib/errors'
import { useIdentity } from '@/lib/test/doubles/identity'
import { requireAuth } from '@/middleware/auth'
import { agent } from '@/routes/agent/router'

import { transcriptionCapabilities } from './capabilities'
import { createTranscriptionRoutes } from './routes'
import { DEFAULT_TRANSCRIPTION_SETTINGS, readTranscriptionSettings, transcribes } from './settings'
import { usageId, usageMonth } from './store'

import type { TranscriptionCapabilities } from './capabilities'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

useIdentity({ authenticateToken: async () => ({ user: { id: '64b5f1c2e4b0a1d2c3e4f5a6' } }) })

const off: MexericaTranscriptionSettings = {
  enabled: false,
  managedKey: undefined,
  freeMinutes: 0,
  overageUsdPerHour: null,
  maxFileMinutes: 60,
  maxFileBytes: 1024,
  alertMinutes: null,
  apiUrl: 'http://127.0.0.1:9',
  uploadHosts: [],
}
let current = off
const routes = new Hono()
  .use('*', requireAuth)
  .route(
    '/agent',
    createTranscriptionRoutes(() => current),
  )
  .onError(errorHandler)
const real = new Hono().route('/agent', agent).onError(errorHandler)

type App = { request: (path: string, init?: RequestInit) => Response | Promise<Response> }
const capabilities = (app: App = routes) =>
  app.request('/agent/mexerica-transcription/capabilities', {
    headers: { Authorization: 'Bearer test-token' },
  })

describe('capabilities', () => {
  test('absent while the flag is off, on this route and on the mounted agent router', async () => {
    current = off
    expect(await (await capabilities()).json()).toEqual({})
    const mounted = await capabilities(real)

    expect(mounted.status).toBe(200)
    expect(await mounted.json()).toEqual({})
  })

  test('on with nothing to pay for a transcription: no offer at all', async () => {
    current = { ...off, enabled: true, overageUsdPerHour: 1 }
    expect(await (await capabilities()).json()).toEqual({})
  })

  test("a server that can keep a person's own key offers only that, never the managed service", () => {
    expect(
      transcriptionCapabilities(
        { enabled: true, managedKey: undefined, overageUsdPerHour: 1 },
        true,
      ),
    ).toEqual({
      transcription: {
        version: 1,
        media: ['audio', 'video'],
        contacts: ['marked', 'all'],
        defaults: DEFAULT_TRANSCRIPTION_SETTINGS,
        personalKey: true,
        botTools: 1,
      },
    })
  })

  test('the provider choice is a new optional key: Deepgram only with a personal key', () => {
    const both = ['mamute', 'deepgram'] as const
    const sources = ['whatsapp', 'files', 'meetings'] as const

    expect(
      transcriptionCapabilities(
        { enabled: true, managedKey: undefined, overageUsdPerHour: null },
        true,
        both,
      ).transcription?.choice,
    ).toEqual({ version: 1, providers: ['mamute', 'deepgram'], sources })
    expect(
      transcriptionCapabilities(
        { enabled: true, managedKey: 'operator-key', overageUsdPerHour: null },
        false,
        both,
      ).transcription?.choice,
    ).toEqual({ version: 1, providers: ['mamute'], sources })
    expect(
      transcriptionCapabilities(
        { enabled: true, managedKey: 'operator-key', overageUsdPerHour: null },
        false,
        ['deepgram'],
      ).transcription,
    ).not.toHaveProperty('choice')
    expect(
      transcriptionCapabilities(
        { enabled: true, managedKey: undefined, overageUsdPerHour: null },
        true,
      ).transcription,
    ).not.toHaveProperty('choice')
  })

  test('the managed service and buying more appear only where the operator set them', async () => {
    current = { ...off, enabled: true, managedKey: 'operator-key' }
    const response = await capabilities()

    expect(response.headers.get('Cache-Control')).toBe('no-store')
    const managedOnly = (await response.json()) as TranscriptionCapabilities

    expect(managedOnly.transcription).toMatchObject({ managed: true })
    expect(managedOnly.transcription?.overage).toBeUndefined()

    current = { ...off, enabled: true, managedKey: 'operator-key', overageUsdPerHour: 1 }
    const withOverage = (await (await capabilities()).json()) as TranscriptionCapabilities

    expect(withOverage.transcription).toMatchObject({ managed: true, overage: true })
  })

  test('never announces the key, the free minutes or the price', () => {
    const body = JSON.stringify(
      transcriptionCapabilities({
        enabled: true,
        managedKey: 'operator-key',
        overageUsdPerHour: 7,
      }),
    )

    expect(body).not.toContain('operator-key')
    expect(body).not.toContain('7')
  })

  test('need a signed-in caller', async () => {
    expect((await routes.request('/agent/mexerica-transcription/capabilities')).status).toBe(401)
  })
})

describe('bot settings', () => {
  test('both kinds are off and only marked contacts count by default', () => {
    expect(readTranscriptionSettings(undefined)).toEqual({
      audio: false,
      video: false,
      contacts: 'marked',
    })
  })

  test('audio and video are separate switches', () => {
    const audioOnly = readTranscriptionSettings({ audio: true })
    const videoOnly = readTranscriptionSettings({ video: true })

    expect([transcribes(audioOnly, 'audio'), transcribes(audioOnly, 'video')]).toEqual([
      true,
      false,
    ])
    expect([transcribes(videoOnly, 'audio'), transcribes(videoOnly, 'video')]).toEqual([
      false,
      true,
    ])
  })

  test('an invalid or unknown value falls back to its default, never to on', () => {
    expect(
      readTranscriptionSettings({ audio: 'yes', video: 1, contacts: 'everyone', extra: true }),
    ).toEqual(DEFAULT_TRANSCRIPTION_SETTINGS)
    expect(readTranscriptionSettings('garbage')).toEqual(DEFAULT_TRANSCRIPTION_SETTINGS)
  })
})

test('usage is counted per person per UTC month', () => {
  const at = new Date('2026-12-31T23:59:59Z')

  expect(usageMonth(at)).toBe('2026-12')
  expect(usageId('u1', at)).toBe('u1:2026-12')
  expect(usageId('u1', new Date('2027-01-01T00:00:00Z'))).toBe('u1:2027-01')
})
