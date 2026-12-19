// A chat file transcribed by Mamute or Deepgram (MEP-944), with stand-ins for both providers.
import { describe, expect, test } from 'bun:test'

import { transcribeMedia } from './transcribe-media'

import type { MediaFile } from './media-source'
import type { TranscriptionPreference } from './preferences'
import type { TranscribeDeps } from './transcribe-media'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'

const API = 'https://api.example.test'
const SIGNED = `https://uploads.example.test/in/abc?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE000000%2F20261205%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261205T000000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=${'a'.repeat(64)}`
const SETTINGS: MexericaTranscriptionSettings = {
  enabled: true,
  managedKey: undefined,
  freeMinutes: 0,
  overageUsdPerHour: null,
  maxFileMinutes: 60,
  maxFileBytes: 50 * 1024 * 1024,
  alertMinutes: null,
  apiUrl: API,
  uploadHosts: ['uploads.example.test'],
}
const KEYS = { mamute: 'mamute-key-0123456789abcdef', deepgram: 'deepgram-key-0123456789abcdef' }

const file = (): MediaFile => ({
  size: 4,
  contentType: 'audio/ogg',
  open: () =>
    Promise.resolve(
      new ReadableStream<Uint8Array>({
        start(controller) {
          controller.enqueue(new Uint8Array([1, 2, 3, 4]))
          controller.close()
        },
      }),
    ),
})

function harness(
  preference: Partial<TranscriptionPreference> | null,
  saved: Partial<typeof KEYS> = KEYS,
  deepgramStatus = 200,
) {
  const hosts: string[] = []
  const deps: TranscribeDeps = {
    settings: () => SETTINGS,
    ownerKey: (_userId, provider = 'mamute') => Promise.resolve(saved[provider] ?? null),
    deletionPending: () => Promise.resolve(false),
    ...(preference && {
      preference: () =>
        Promise.resolve({
          provider: 'mamute',
          sources: { whatsapp: true, files: true, meetings: true },
          ...preference,
        }),
    }),
    sleep: () => Promise.resolve(),
    upstream: (url) => {
      const { origin, pathname } = new URL(url)

      hosts.push(origin)
      if (origin === 'https://api.deepgram.com') {
        return Promise.resolve(
          new Response(
            JSON.stringify({
              metadata: { duration: 3 },
              results: {
                channels: [{ detected_language: 'pt', alternatives: [{ transcript: 'oi gente' }] }],
              },
            }),
            { status: deepgramStatus },
          ),
        )
      }
      if (pathname.endsWith('/upload')) {
        return Promise.resolve(
          Response.json({ data: { uploadUrl: SIGNED, uploadKey: 'in/abc' } }, { status: 200 }),
        )
      }
      if (origin === 'https://uploads.example.test') return Promise.resolve(new Response(null))

      return Promise.resolve(
        Response.json({
          data: { id: 't-1', status: 'done', text: 'oi gente', language: 'pt', durationSeconds: 3 },
        }),
      )
    },
  }

  return { deps, hosts }
}

describe('a chat file and the two providers', () => {
  test('the same file reads the same with Mamute and with Deepgram, each on its own host', async () => {
    const mamute = harness({ provider: 'mamute' })
    const deepgram = harness({ provider: 'deepgram' })
    const a = await transcribeMedia('u1', file(), mamute.deps)
    const b = await transcribeMedia('u1', file(), deepgram.deps)

    expect(a).toEqual({
      ok: true,
      payment: 'personal',
      text: 'oi gente',
      language: 'pt',
      seconds: 3,
    })
    expect(b).toEqual(a)
    expect(mamute.hosts).not.toContain('https://api.deepgram.com')
    expect(new Set(deepgram.hosts)).toEqual(new Set(['https://api.deepgram.com']))
  })

  test('nothing saved keeps today: Mamute', async () => {
    const h = harness(null)

    expect((await transcribeMedia('u1', file(), h.deps)).ok).toBe(true)
    expect(h.hosts).not.toContain('https://api.deepgram.com')
    expect(h.hosts).toContain(API)
  })

  test('files turned off send nothing, whatever the provider', async () => {
    for (const provider of ['mamute', 'deepgram']) {
      const h = harness({ provider, sources: { whatsapp: true, files: false, meetings: true } })

      expect(await transcribeMedia('u1', file(), h.deps)).toEqual({
        ok: false,
        code: 'transcription_source_off',
      })
      expect(h.hosts).toEqual([])
    }
  })

  test('Deepgram without its key is a clear error, never Mamute', async () => {
    const h = harness({ provider: 'deepgram' }, { mamute: KEYS.mamute })

    expect(await transcribeMedia('u1', file(), h.deps)).toEqual({
      ok: false,
      code: 'transcription_key_missing',
    })
    expect(h.hosts).toEqual([])
  })

  test('an invalid key and an empty account each have their own code', async () => {
    for (const [status, code] of [
      [401, 'transcription_key_invalid'],
      [402, 'transcription_no_balance'],
    ] as const) {
      const h = harness({ provider: 'deepgram' }, KEYS, status)

      expect(await transcribeMedia('u1', file(), h.deps)).toEqual({ ok: false, code })
      expect(h.hosts).toEqual(['https://api.deepgram.com'])
    }
  })

  test('a provider the operator does not list is refused, and nothing goes out', async () => {
    const h = harness({ provider: 'acme' })

    expect(await transcribeMedia('u1', file(), h.deps)).toEqual({
      ok: false,
      code: 'transcription_provider_unavailable',
    })
    expect(h.hosts).toEqual([])
  })
})
