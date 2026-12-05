import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { sealSessionValue, sessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

import { workJob } from './worker'

import type { TranscriptionJob } from './jobs'
import type { BotTranscriptionSettings } from './settings'
import type { WorkerDeps } from './worker'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'

const keys = sessionSealKeys(randomBytes(32).toString('hex'))
const API = 'https://api.example.test'
const HOSTS = ['uploads.example.test']
const SIGNED = `https://uploads.example.test/in/abc?X-Amz-Algorithm=AWS4-HMAC-SHA256&X-Amz-Credential=AKIDEXAMPLE000000%2F20261205%2Fauto%2Fs3%2Faws4_request&X-Amz-Date=20261205T000000Z&X-Amz-Expires=3600&X-Amz-SignedHeaders=host&X-Amz-Signature=${'a'.repeat(64)}`
const CHAT = '5511987654321@s.whatsapp.net'
const contactId = new ObjectId()
const now = new Date('2026-12-05T12:00:00Z')

const SETTINGS: MexericaTranscriptionSettings = {
  enabled: true,
  managedKey: undefined,
  freeMinutes: 0,
  overageUsdPerHour: null,
  maxFileMinutes: 60,
  maxFileBytes: 50 * 1024 * 1024,
  alertMinutes: null,
  apiUrl: API,
  uploadHosts: HOSTS,
}

function job(over: Partial<TranscriptionJob> = {}): TranscriptionJob {
  const _id = over._id ?? 'job-1'

  return {
    _id,
    botId: 'bot_1',
    teamId: 'team_1',
    ownerId: 'owner_1',
    generation: 3,
    type: 'audio',
    seconds: 42,
    bytes: 80_000,
    sealed: sealSessionValue(
      keys,
      `transcription-job:${_id}`,
      JSON.stringify({ chat: CHAT, waId: 'WA1' }),
    ),
    step: 'queued',
    attempts: 0,
    nextAt: now,
    leaseBy: 'w1',
    leaseUntil: new Date(now.getTime() + 60_000),
    createdAt: now,
    expiresAt: new Date(now.getTime() + 7_200_000),
    ...over,
  }
}

const number = (over: Partial<WhatsappNumber> = {}): WhatsappNumber => ({
  botId: 'bot_1',
  teamId: 'team_1',
  ownerId: 'owner_1',
  state: 'connected',
  maskedNumber: null,
  pairedAt: null,
  pairingUntil: null,
  settings: {},
  risk: null,
  generation: 3,
  replyTo: [contactId.toHexString()],
  updatedAt: now,
  ...over,
})

type Answer = [number, unknown]

function harness(
  options: {
    choice?: Partial<BotTranscriptionSettings>
    number?: WhatsappNumber | null
    marked?: boolean
    key?: string | null
    answers?: Answer[]
    bytes?: unknown
    settings?: Partial<MexericaTranscriptionSettings>
  } = {},
) {
  const provider: string[] = []
  const bridgeCalls: string[] = []
  const writes: { state: string; text?: string; language?: string | null }[] = []
  const advances: { change: Partial<TranscriptionJob>; nextAt: Date }[] = []
  const finished: string[] = []
  const answers = [...(options.answers ?? [])]
  const deps: WorkerDeps = {
    settings: () => ({ ...SETTINGS, ...options.settings }),
    keys: () => keys,
    numbers: {
      get: () => Promise.resolve(options.number === undefined ? number() : options.number),
    },
    botSettings: () =>
      Promise.resolve({ audio: true, video: false, contacts: 'marked', ...options.choice }),
    ownerKey: () => Promise.resolve(options.key === undefined ? 'mamute-key' : options.key),
    bridge: () => ({
      features: new Set(['media.upload']),
      request: (method: string) => {
        bridgeCalls.push(method)

        return Promise.resolve({ bytes: options.bytes ?? 80_000 })
      },
    }),
    target: () =>
      Promise.resolve({
        botId: 'bot_1',
        inboxId: new ObjectId(),
        contactId,
        waId: 'WA1',
        marked: options.marked ?? true,
      }),
    write: (_target, _media, transcript) => {
      writes.push(transcript)

      return Promise.resolve(true)
    },
    queue: {
      claim: () => Promise.resolve(null),
      advance: (_job, change, nextAt) => {
        advances.push({ change, nextAt })

        return Promise.resolve(true)
      },
      finish: (done) => {
        finished.push(done._id)

        return Promise.resolve()
      },
    },
    upstream: (url) => {
      provider.push(url.replace(API, ''))
      const [status, body] = answers.shift() ?? [500, null]

      return Promise.resolve(new Response(JSON.stringify(body), { status }))
    },
    now: () => now,
  }

  return { deps, provider, bridgeCalls, writes, advances, finished }
}

const UPLOAD: Answer = [200, { data: { uploadUrl: SIGNED, uploadKey: 'in/abc' } }]

describe('the transcription worker', () => {
  test('media of a kind the owner did not turn on never leaves', async () => {
    for (const choice of [{ audio: false }, { audio: false, video: true }]) {
      const h = harness({ choice, answers: [UPLOAD] })

      await workJob(h.deps, job())
      expect(h.provider).toEqual([])
      expect(h.bridgeCalls).toEqual([])
      expect(h.writes).toEqual([{ state: 'off' }])
      expect(h.finished).toEqual(['job-1'])
    }
    const video = harness({ answers: [UPLOAD] })

    await workJob(video.deps, job({ type: 'video' }))
    expect(video.provider).toEqual([])
    expect(video.bridgeCalls).toEqual([])
  })

  test('an unmarked contact, another attempt, another owner or no server hosts sends nothing', async () => {
    for (const h of [
      harness({ marked: false }),
      harness({ number: number({ replyTo: [] }) }),
      harness({ number: number({ generation: 4 }) }),
      harness({ number: number({ ownerId: 'someone_else' }) }),
      harness({ number: number({ state: 'needs-reconnect' }) }),
      harness({ number: null }),
      harness({ settings: { uploadHosts: [] } }),
      harness({ settings: { enabled: false } }),
      harness({ key: null }),
    ]) {
      await workJob(h.deps, job())
      expect(h.provider).toEqual([])
      expect(h.bridgeCalls).toEqual([])
      expect(h.writes).toEqual([{ state: 'off' }])
    }
  })

  test('every contact is sent when the owner chose all of them', async () => {
    const h = harness({
      marked: false,
      choice: { contacts: 'all' },
      answers: [UPLOAD, [200, { data: { id: 't-1', status: 'done', text: 'oi', language: 'pt' } }]],
    })

    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual(['media.upload'])
  })

  test('a file over the limits is never downloaded', async () => {
    for (const over of [{ seconds: 3601 }, { bytes: 50 * 1024 * 1024 + 1 }]) {
      const h = harness({ answers: [UPLOAD] })

      await workJob(h.deps, job(over))
      expect(h.provider).toEqual([])
      expect(h.bridgeCalls).toEqual([])
      expect(h.writes).toEqual([{ state: 'too_long' }])
    }
  })

  test('a short file goes up through the bridge and its text lands on the message', async () => {
    const h = harness({
      answers: [
        UPLOAD,
        [200, { data: { id: 't-1', status: 'done', text: 'bom dia', language: 'pt' } }],
      ],
    })

    await workJob(h.deps, job())
    expect(h.provider).toEqual(['/v1/transcripts/upload', '/v1/transcripts?wait=false'])
    expect(h.bridgeCalls).toEqual(['media.upload'])
    expect(h.writes).toEqual([
      { state: 'pending' },
      { state: 'done', language: 'pt', text: 'bom dia' },
    ])
    expect(h.finished).toEqual(['job-1'])
  })

  test('a running transcript is asked for later, without sending the media again', async () => {
    const first = harness({ answers: [UPLOAD, [202, { data: { id: 't-1', status: 'queued' } }]] })

    await workJob(first.deps, job())
    expect(first.advances).toHaveLength(1)
    expect(first.advances[0]!.change).toMatchObject({ step: 'transcribing', transcriptId: 't-1' })
    expect(first.finished).toEqual([])

    const later = harness({
      answers: [[200, { data: { id: 't-1', status: 'done', text: 'pronto', language: null } }]],
    })

    await workJob(later.deps, job({ step: 'transcribing', transcriptId: 't-1', attempts: 0 }))
    expect(later.provider).toEqual(['/v1/transcripts/t-1'])
    expect(later.bridgeCalls).toEqual([])
    expect(later.writes).toEqual([{ state: 'done', language: null, text: 'pronto' }])
  })

  test('when the provider fails after the upload, the next try only creates the transcript', async () => {
    const h = harness({ answers: [UPLOAD, [503, null]] })

    await workJob(h.deps, job())
    expect(h.advances[0]!.change).toEqual({ attempts: 1, step: 'uploaded', uploadKey: 'in/abc' })

    const retry = harness({
      answers: [[200, { data: { id: 't-1', status: 'done', text: 'ok', language: 'pt' } }]],
    })

    await workJob(retry.deps, job({ step: 'uploaded', uploadKey: 'in/abc', attempts: 1 }))
    expect(retry.provider).toEqual(['/v1/transcripts?wait=false'])
    expect(retry.bridgeCalls).toEqual([])
  })

  test('a refused key, no balance or a failed upload ends it as failed, without retrying', async () => {
    for (const h of [
      harness({ answers: [[401, null]] }),
      harness({ answers: [[402, null]] }),
      harness({ answers: [UPLOAD], bytes: 0 }),
      harness({
        answers: [
          UPLOAD,
          [200, { data: { id: 't-1', status: 'error', error: 'insufficient_balance: x' } }],
        ],
      }),
    ]) {
      await workJob(h.deps, job())
      expect(h.writes.at(-1)).toEqual({ state: 'failed' })
      expect(h.advances).toEqual([])
      expect(h.finished).toEqual(['job-1'])
    }
  })

  test('a provider that keeps failing is given up after a few tries', async () => {
    const h = harness({ answers: [[503, null]] })

    await workJob(h.deps, job({ attempts: 4 }))
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
    expect(h.finished).toEqual(['job-1'])
  })

  test('a record that does not open, or whose message is gone, just ends', async () => {
    const h = harness()

    await workJob(h.deps, job({ sealed: sealSessionValue(keys, 'other', '{}') }))
    expect(h.finished).toEqual(['job-1'])
    expect(h.writes).toEqual([])

    const gone = harness()

    await workJob({ ...gone.deps, target: () => Promise.resolve(null) }, job())
    expect(gone.finished).toEqual(['job-1'])
    expect(gone.provider).toEqual([])
  })
})
