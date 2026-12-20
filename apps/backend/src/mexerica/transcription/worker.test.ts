import { randomBytes } from 'node:crypto'

import { describe, expect, test } from 'bun:test'
import { ObjectId } from 'mongodb'

import { sealSessionValue, sessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

import { sealJobResult } from './job-result'
import { managedRevision } from './usage'
import { workJob } from './worker'

import type { TranscriptionJob } from './jobs'
import type { BotTranscriptionSettings } from './settings'
import type { OwnerKey, WorkerDeps } from './worker'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { ProviderUse } from '@/mexerica/metering/sources'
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
    choiceRev: 1,
    step: 'queued',
    attempts: 0,
    nextAt: now,
    leaseBy: 'lease-1',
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

/** What the owner and the server look like right now; a test may change it mid-step. */
type Live = {
  choice: BotTranscriptionSettings
  number: WhatsappNumber | null
  marked: boolean
  key: OwnerKey | null
  settings: MexericaTranscriptionSettings
  /** For each kind, the choice revision that last turned it off. */
  off: Partial<Record<'audio' | 'video', number>>
  /** The owner deleted the conversation. */
  gone?: boolean
}

type Options = {
  choice?: Partial<BotTranscriptionSettings>
  number?: WhatsappNumber | null
  marked?: boolean
  key?: OwnerKey | null
  settings?: Partial<MexericaTranscriptionSettings>
  answers?: Answer[]
  bytes?: unknown
  bridgeError?: string
  /** Runs while the provider is asked for the upload link, as if the owner acted meanwhile. */
  duringUpload?: (live: Live) => void
  /** False once another worker took the record over. */
  holds?: boolean
  /** The owner turns the kind off while the provider is asked to transcribe. */
  cancelOnCreate?: boolean
  /** Whether the managed minutes left this month fit the file. */
  fits?: boolean
  /** The minutes cannot be settled, as when the database is unreachable. */
  settleFails?: boolean
  /** Runs while the bridge downloads the media, before it is sent. */
  duringFetch?: (live: Live) => void
}

function harness(options: Options = {}) {
  const live: Live = {
    choice: { audio: true, video: false, contacts: 'marked', ...options.choice },
    number: options.number === undefined ? number() : options.number,
    marked: options.marked ?? true,
    key: options.key === undefined ? { key: 'mamute-key', revision: 'r1' } : options.key,
    settings: { ...SETTINGS, ...options.settings },
    off: {},
  }
  const holds = options.holds ?? true
  let cancelled = false
  const provider: string[] = []
  const bridgeCalls: string[] = []
  const writes: { state: string; text?: string; language?: string | null }[] = []
  const checkpoints: Partial<TranscriptionJob>[] = []
  const releases: Partial<TranscriptionJob>[] = []
  const finished: string[] = []
  const minutes: string[] = []
  const metered: ProviderUse[] = []
  const answers = [...(options.answers ?? [])]
  const deps: WorkerDeps = {
    settings: () => live.settings,
    keys: () => keys,
    numbers: { get: () => Promise.resolve(live.number) },
    choice: () => Promise.resolve({ settings: live.choice, rev: 9, synced: 9, off: live.off }),
    ownerKey: () => Promise.resolve(live.key),
    bridge: () => ({
      features: new Set(['media.revision', 'media.staged']),
      request: (method: string) => {
        bridgeCalls.push(method)
        if (options.bridgeError) {
          return Promise.reject(Object.assign(new Error('bridge'), { code: options.bridgeError }))
        }
        if (method === 'media.fetch') {
          options.duringFetch?.(live)

          return Promise.resolve({ token: 'held-1', bytes: 80_000 })
        }

        return Promise.resolve(method === 'media.drop' ? {} : { bytes: options.bytes ?? 80_000 })
      },
    }),
    target: () =>
      Promise.resolve(
        live.gone
          ? null
          : {
              botId: 'bot_1',
              inboxId: new ObjectId(),
              contactId,
              waId: 'WA1',
              marked: live.marked,
            },
      ),
    write: (_target, _media, transcript) => {
      writes.push(transcript)

      return Promise.resolve(true)
    },
    usage: {
      reserve: (held) => {
        minutes.push(`reserve:${held._id}`)

        return Promise.resolve(options.fits ?? true)
      },
      settle: (held, billed) => {
        minutes.push(`settle:${held._id}:${billed}`)

        return options.settleFails ? Promise.reject(new Error('db')) : Promise.resolve()
      },
      releaseStale: () => Promise.resolve(0),
    },
    meter: (use) => {
      metered.push(use)

      return Promise.resolve()
    },
    queue: {
      claim: () => Promise.resolve(null),
      checkpoint: (_job, change) => {
        checkpoints.push(change)

        return Promise.resolve(holds && !(cancelled && change.ending !== 'off'))
      },
      release: (_job, change) => {
        releases.push(change)

        return Promise.resolve(holds)
      },
      finish: (done, _now, state) => {
        const ok = holds && !(cancelled && state !== undefined && state !== 'off')

        if (ok) finished.push(done._id)

        return Promise.resolve(ok)
      },
    },
    upstream: (url) => {
      provider.push(url.replace(API, ''))
      if (url.endsWith('/upload')) options.duringUpload?.(live)
      if (url.endsWith('?wait=false') && options.cancelOnCreate) cancelled = true
      const [status, body] = answers.shift() ?? [500, null]

      return Promise.resolve(new Response(JSON.stringify(body), { status }))
    },
    now: () => now,
  }

  return {
    deps,
    live,
    provider,
    bridgeCalls,
    writes,
    checkpoints,
    releases,
    finished,
    minutes,
    metered,
  }
}

const UPLOAD: Answer = [200, { data: { uploadUrl: SIGNED, uploadKey: 'in/abc' } }]
const DONE = (text: string, language: string | null = 'pt'): Answer => [
  200,
  { data: { id: 't-1', status: 'done', text, language } },
]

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

  test('an unmarked contact, another attempt or owner, no hosts or no key sends nothing', async () => {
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

  test('a change made while the upload link is asked for stops the PUT', async () => {
    const changes: ((live: Live) => void)[] = [
      (live) => {
        live.marked = false
      },
      (live) => {
        live.number = number({ replyTo: [] })
      },
      (live) => {
        live.choice = { ...live.choice, audio: false }
      },
      (live) => {
        live.choice = { ...live.choice, contacts: 'marked' }
        live.marked = false
      },
      (live) => {
        live.key = null
      },
      (live) => {
        live.key = { key: 'new-key', revision: 'r2' }
      },
      (live) => {
        live.number = number({ generation: 4 })
      },
    ]

    for (const [index, duringUpload] of changes.entries()) {
      const h = harness({ answers: [UPLOAD, DONE('x')], duringUpload })

      await workJob(h.deps, job())
      expect({ index, calls: h.bridgeCalls }).toEqual({ index, calls: [] })
      expect(h.provider).toEqual(['/v1/transcripts/upload'])
      expect(h.checkpoints.map((change) => change.step)).toEqual(['writing'])
      expect(h.writes.at(-1)).toEqual({ state: 'off' })
    }
  })

  test('every contact is sent when the owner chose all of them', async () => {
    const h = harness({ marked: false, choice: { contacts: 'all' }, answers: [UPLOAD, DONE('oi')] })

    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual(['media.fetch', 'media.put'])
  })

  test('a revocation while the media downloads sends nothing: the bridge drops it', async () => {
    const revocations: ((live: Live) => void)[] = [
      (live) => {
        live.marked = false
      },
      (live) => {
        live.number = number({ replyTo: [] })
      },
      (live) => {
        live.choice = { ...live.choice, contacts: 'marked' }
        live.marked = false
      },
      (live) => {
        live.gone = true
      },
      (live) => {
        live.choice = { ...live.choice, audio: false }
      },
      (live) => {
        live.key = null
      },
      (live) => {
        live.key = { key: 'other', revision: 'r2' }
      },
    ]

    for (const [index, revoke] of revocations.entries()) {
      const h = harness({
        choice: { contacts: index === 2 ? 'all' : 'marked' },
        answers: [UPLOAD, DONE('x')],
        duringFetch: revoke,
      })

      await workJob(h.deps, job())
      expect({ index, calls: h.bridgeCalls }).toEqual({
        index,
        calls: ['media.fetch', 'media.drop'],
      })
      expect(h.provider).toEqual(['/v1/transcripts/upload'])
      expect(h.writes.at(-1)).toEqual({ state: 'off' })
    }
  })

  test('without a key of their own, the operator pays within the month’s minutes', async () => {
    const managed = { managedKey: 'operator-key' }
    const paid = harness({ key: null, settings: managed, answers: [UPLOAD, DONE('oi')] })

    await workJob(paid.deps, job())
    expect(paid.minutes).toEqual(['reserve:job-1', 'settle:job-1:42'])
    expect(paid.checkpoints[0]).toMatchObject({
      step: 'uploading',
      keyRevision: managedRevision('operator-key'),
    })
    expect(paid.writes.at(-1)).toMatchObject({ state: 'done', text: 'oi' })

    const billed: Answer = [
      200,
      { data: { id: 't-1', status: 'done', text: 'oi', durationSeconds: 125 } },
    ]
    const measured = harness({ key: null, settings: managed, answers: [UPLOAD, billed] })

    await workJob(measured.deps, job())
    expect(measured.minutes).toEqual(['reserve:job-1', 'settle:job-1:125'])

    const own = harness({ settings: managed, answers: [UPLOAD, DONE('oi')] })

    await workJob(own.deps, job())
    expect(own.minutes).toEqual(['settle:job-1:null'])
    expect(own.checkpoints[0]).toMatchObject({ keyRevision: 'r1' })

    const full = harness({ key: null, settings: managed, fits: false, answers: [UPLOAD] })

    await workJob(full.deps, job())
    expect(full.minutes).toEqual(['reserve:job-1', 'settle:job-1:null'])
    expect(full.provider).toEqual([])
    expect(full.bridgeCalls).toEqual([])
    expect(full.writes.at(-1)).toEqual({ state: 'quota' })

    const nobody = harness({ key: null, answers: [UPLOAD] })

    await workJob(nobody.deps, job())
    expect(nobody.provider).toEqual([])
    expect(nobody.writes.at(-1)).toEqual({ state: 'off' })
  })

  test('each file sent to the provider goes in the usage record once, with whose key paid', async () => {
    const managed = { managedKey: 'operator-key' }
    const billed: Answer = [
      200,
      { data: { id: 't-1', status: 'done', text: 'oi', durationSeconds: 125 } },
    ]
    const ours = harness({ key: null, settings: managed, answers: [UPLOAD, billed] })

    await workJob(ours.deps, job())
    expect(ours.metered).toEqual([
      {
        requestId: 'job-1',
        payerUserId: job().ownerId,
        keySource: 'ours',
        units: { seconds: 125 },
        ok: true,
        at: now,
        context: { teamId: job().teamId, botId: job().botId },
      },
    ])

    const own = harness({ settings: managed, answers: [UPLOAD, billed] })

    await workJob(own.deps, job())
    expect(own.metered).toMatchObject([{ keySource: 'own', units: { seconds: 125 }, ok: true }])

    const full = harness({ key: null, settings: managed, fits: false, answers: [UPLOAD] })

    await workJob(full.deps, job())
    expect(full.metered).toEqual([])
  })

  test('managed minutes are given back when the file ends without a text', async () => {
    const managed = { managedKey: 'operator-key' }
    const failed = harness({
      key: null,
      settings: managed,
      answers: [UPLOAD, [200, { data: { id: 't-1', status: 'failed' } }]],
    })

    await workJob(failed.deps, job())
    expect(failed.minutes).toEqual(['reserve:job-1', 'settle:job-1:null'])
    expect(failed.writes.at(-1)).toEqual({ state: 'failed' })

    const started = {
      step: 'transcribing',
      transcriptId: 't-1',
      keyRevision: managedRevision('operator-key'),
    } as const
    const removed = harness({ key: null, answers: [DONE('x')] })

    await workJob(removed.deps, job(started))
    expect(removed.provider).toEqual([])
    expect(removed.minutes).toEqual(['settle:job-1:null'])
    expect(removed.writes.at(-1)).toEqual({ state: 'off' })

    // A record the operator started keeps the operator's key, even once the owner saved one.
    const kept = harness({ settings: managed, answers: [DONE('pronto')] })

    await workJob(kept.deps, job(started))
    expect(kept.provider).toEqual(['/v1/transcripts/t-1'])
    expect(kept.minutes).toEqual(['settle:job-1:42'])

    // Once the operator's key changed, a record started with the old one goes no further.
    const rotated = harness({
      key: null,
      settings: { managedKey: 'new-key' },
      answers: [DONE('x')],
    })

    await workJob(rotated.deps, job(started))
    expect(rotated.provider).toEqual([])
    expect(rotated.writes.at(-1)).toEqual({ state: 'off' })
  })

  test('a file delivered is counted before its record goes, with what the provider billed', async () => {
    const managed = { managedKey: 'operator-key' }
    const billed: Answer = [
      200,
      { data: { id: 't-1', status: 'done', text: 'oi', durationSeconds: 125 } },
    ]
    const down = harness({
      key: null,
      settings: managed,
      settleFails: true,
      answers: [UPLOAD, billed],
    })

    await workJob(down.deps, job())
    expect(down.writes.at(-1)).toMatchObject({ state: 'done', text: 'oi' })
    expect(down.finished).toEqual([])
    expect(down.releases.length).toBeGreaterThan(0)
    const saved = down.checkpoints.find((change) => change.step === 'writing')
    const again = harness({ key: null, settings: managed })

    const writing = { step: 'writing', keyRevision: managedRevision('operator-key') } as const

    await workJob(again.deps, job({ ...writing, result: saved?.result }))
    expect(again.provider).toEqual([])
    expect(again.minutes).toEqual(['settle:job-1:125'])
    expect(again.writes.at(-1)).toMatchObject({ state: 'done', text: 'oi' })
    expect(again.finished).toEqual(['job-1'])

    // The message went away once the provider was done: the bill is still counted, once.
    const gone = harness({ key: null, settings: managed })

    gone.live.gone = true
    await workJob(gone.deps, job({ ...writing, result: saved?.result }))
    expect(gone.writes).toEqual([])
    expect(gone.minutes).toEqual(['settle:job-1:125'])
    expect(gone.finished).toEqual(['job-1'])
  })

  test('a message deleted while the provider was at it still settles what it billed', async () => {
    const managed = { managedKey: 'operator-key' }
    const running = {
      step: 'transcribing',
      transcriptId: 't-1',
      keyRevision: managedRevision('operator-key'),
    } as const
    const billed: Answer = [
      200,
      { data: { id: 't-1', status: 'done', text: 'oi', durationSeconds: 125 } },
    ]
    const busy = harness({
      key: null,
      settings: managed,
      answers: [[200, { data: { id: 't-1', status: 'processing' } }]],
    })

    busy.live.gone = true
    await workJob(busy.deps, job(running))
    expect(busy.minutes).toEqual([])
    expect(busy.finished).toEqual([])
    expect(busy.releases).toHaveLength(1)

    const done = harness({ key: null, settings: managed, answers: [billed] })

    done.live.gone = true
    await workJob(done.deps, job(running))
    expect(done.provider).toEqual(['/v1/transcripts/t-1'])
    expect(done.bridgeCalls).toEqual([])
    expect(done.writes).toEqual([])
    expect(done.minutes).toEqual(['settle:job-1:125'])
    expect(done.finished).toEqual(['job-1'])

    // Paid by the owner's own key: nothing to ask the provider, and no managed minutes.
    const own = harness({ settings: managed, answers: [billed] })

    own.live.gone = true
    await workJob(own.deps, job({ ...running, keyRevision: 'r1' }))
    expect(own.provider).toEqual([])
    expect(own.minutes).toEqual(['settle:job-1:null'])
  })

  test('a file paid by the operator that the owner later pays for is charged to one of them', async () => {
    const managed = { managedKey: 'operator-key' }
    const first = harness({ key: null, settings: managed, answers: [[503, null]] })

    await workJob(first.deps, job())
    expect(first.minutes).toEqual(['reserve:job-1'])
    expect(first.releases).toEqual([{ attempts: 1 }])

    // The owner saved a key of their own before the next try: it pays, and the hold goes back.
    const next = harness({ settings: managed, answers: [UPLOAD, DONE('oi')] })

    await workJob(next.deps, job({ attempts: 1 }))
    expect(next.checkpoints[0]).toMatchObject({ keyRevision: 'r1' })
    expect(next.minutes).toEqual(['settle:job-1:null'])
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

  test('each step is saved before it starts, and the text lands on the message', async () => {
    const h = harness({ answers: [UPLOAD, DONE('bom dia')] })

    await workJob(h.deps, job())
    expect(h.provider).toEqual(['/v1/transcripts/upload', '/v1/transcripts?wait=false'])
    expect(h.bridgeCalls).toEqual(['media.fetch', 'media.put'])
    expect(h.checkpoints.slice(0, 3)).toEqual([
      { step: 'uploading', uploadKey: 'in/abc', keyRevision: 'r1' },
      { step: 'uploaded' },
      { step: 'creating' },
    ])
    expect(h.checkpoints[3]).toMatchObject({ step: 'writing' })
    expect(h.writes).toEqual([
      { state: 'pending' },
      { state: 'done', language: 'pt', text: 'bom dia' },
    ])
    expect(h.finished).toEqual(['job-1'])
  })

  test('a running transcript is asked for later, without sending the media again', async () => {
    const first = harness({ answers: [UPLOAD, [202, { data: { id: 't-1', status: 'queued' } }]] })

    await workJob(first.deps, job())
    expect(first.releases).toEqual([
      { step: 'transcribing', transcriptId: 't-1', transcriptAt: now },
    ])
    expect(first.finished).toEqual([])

    const later = harness({ answers: [DONE('pronto', null)] })

    await workJob(later.deps, job({ step: 'transcribing', transcriptId: 't-1', keyRevision: 'r1' }))
    expect(later.provider).toEqual(['/v1/transcripts/t-1'])
    expect(later.bridgeCalls).toEqual([])
    expect(later.writes).toEqual([{ state: 'done', language: null, text: 'pronto' }])
  })

  test('the wait for the text counts from the transcript, not from a long queue', async () => {
    const queued = { data: { id: 't-1', status: 'queued' } }
    const longAgo = new Date(now.getTime() - 40 * 60_000)
    const slow = harness({ answers: [UPLOAD, [202, queued]] })

    await workJob(slow.deps, job({ createdAt: longAgo }))
    expect(slow.releases.at(-1)).toMatchObject({ step: 'transcribing', transcriptAt: now })
    expect(slow.writes.at(-1)).toEqual({ state: 'pending' })

    const late = harness({ answers: [[200, queued]] })
    const started = { step: 'transcribing', transcriptId: 't-1', keyRevision: 'r1' } as const

    await workJob(late.deps, job({ ...started, createdAt: longAgo, transcriptAt: longAgo }))
    expect(late.writes).toEqual([{ state: 'failed' }])
  })

  test('after a crash during the PUT or the create, nothing is repeated', async () => {
    for (const step of ['uploading', 'creating'] as const) {
      const h = harness({ answers: [UPLOAD, DONE('x')] })

      await workJob(h.deps, job({ step, uploadKey: 'in/abc', keyRevision: 'r1' }))
      expect(h.provider).toEqual([])
      expect(h.bridgeCalls).toEqual([])
      expect(h.writes).toEqual([{ state: 'failed' }])
    }
  })

  test('a create whose answer is lost is not repeated; a saved upload only creates', async () => {
    const lost = harness({ answers: [UPLOAD, [503, null]] })

    await workJob(lost.deps, job())
    expect(lost.writes.at(-1)).toEqual({ state: 'failed' })
    expect(lost.releases).toEqual([])

    const resumed = harness({ answers: [DONE('ok')] })

    await workJob(resumed.deps, job({ step: 'uploaded', uploadKey: 'in/abc', keyRevision: 'r1' }))
    expect(resumed.provider).toEqual(['/v1/transcripts?wait=false'])
    expect(resumed.bridgeCalls).toEqual([])
    expect(resumed.checkpoints[0]).toEqual({ step: 'creating' })
  })

  test('a bridge that did not start the PUT puts the record back; one that may have, ends it', async () => {
    const busy = harness({ answers: [UPLOAD], bridgeError: 'busy' })

    await workJob(busy.deps, job())
    expect(busy.releases).toEqual([{ step: 'queued', attempts: 1 }])
    expect(busy.finished).toEqual([])

    const timeout = harness({ answers: [UPLOAD], bridgeError: 'timeout' })

    await workJob(timeout.deps, job())
    expect(timeout.writes.at(-1)).toEqual({ state: 'failed' })
    expect(timeout.releases).toEqual([])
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
      expect(h.releases).toEqual([])
      expect(h.finished).toEqual(['job-1'])
    }
  })

  test('a provider that does not answer before the PUT is retried, then given up', async () => {
    const h = harness({ answers: [[503, null]] })

    await workJob(h.deps, job())
    expect(h.releases).toEqual([{ attempts: 1 }])
    expect(h.bridgeCalls).toEqual([])

    const last = harness({ answers: [[503, null]] })

    await workJob(last.deps, job({ attempts: 4 }))
    expect(last.writes.at(-1)).toEqual({ state: 'failed' })
  })

  test('a worker that lost its record writes nothing and sends nothing more', async () => {
    const h = harness({ answers: [UPLOAD, DONE('x')], holds: false })

    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual([])
    expect(h.writes).toEqual([{ state: 'pending' }])

    const late = harness({ answers: [DONE('late')], holds: false })

    await workJob(late.deps, job({ step: 'transcribing', transcriptId: 't-1', keyRevision: 'r1' }))
    expect(late.writes).toEqual([])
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
  test('a record let in before its kind was turned off never goes on, even once turned on again', async () => {
    for (const started of [job(), job({ choiceRev: undefined })]) {
      const h = harness({ answers: [UPLOAD, DONE('x')] })

      h.live.off = { audio: 2 }
      await workJob(h.deps, started)
      expect(h.provider).toEqual([])
      expect(h.bridgeCalls).toEqual([])
      expect(h.writes).toEqual([{ state: 'off' }])
    }
    const after = harness({ answers: [UPLOAD, DONE('x')] })

    after.live.off = { audio: 2 }
    await workJob(after.deps, job({ choiceRev: 3 }))
    expect(after.bridgeCalls).toEqual(['media.fetch', 'media.put'])
  })

  test('a cancelled record ends as off even with its kind on again, and sends nothing', async () => {
    for (const step of ['queued', 'uploaded', 'transcribing'] as const) {
      const h = harness({ answers: [UPLOAD, DONE('x')] })

      await workJob(
        h.deps,
        job({ step, cancelled: true, uploadKey: 'in/abc', transcriptId: 't-1', keyRevision: 'r1' }),
      )
      expect(h.provider).toEqual([])
      expect(h.bridgeCalls).toEqual([])
      expect(h.writes).toEqual([{ state: 'off' }])
      expect(h.finished).toEqual(['job-1'])
    }
  })

  test('turned off while the transcript is on its way: the message ends off, without text', async () => {
    const h = harness({ answers: [UPLOAD, DONE('segredo')], cancelOnCreate: true })

    await workJob(h.deps, job())
    expect(h.writes).toEqual([{ state: 'pending' }, { state: 'off' }])
    expect(JSON.stringify(h.writes)).not.toContain('segredo')
    expect(h.finished).toEqual(['job-1'])

    const saved = harness()

    await workJob(
      saved.deps,
      job({
        step: 'writing',
        cancelled: true,
        ending: 'done',
        result: sealJobResult(keys, 'job-1', { state: 'done', text: 'segredo' }),
      }),
    )
    expect(saved.writes).toEqual([{ state: 'off' }])
  })

  test('every message write carries the claim of the record, so a late worker cannot win', async () => {
    const h = harness({ answers: [UPLOAD, DONE('bom dia')] })
    const fences: unknown[] = []
    const deps: WorkerDeps = {
      ...h.deps,
      write: (target, media, transcript, options) => {
        fences.push(options?.fence)

        return h.deps.write(target, media, transcript, options)
      },
    }

    await workJob(deps, job({ claims: 3 }))
    expect(fences).toEqual([3, 3])
  })

  test('a result saved before a crash is written on the next run, without asking the provider', async () => {
    const result = { state: 'done' as const, language: 'pt', text: 'salvo' }
    const saved = job({ step: 'writing', result: sealJobResult(keys, 'job-1', result) })
    const h = harness({ answers: [DONE('outro')] })

    await workJob(h.deps, saved)
    expect(h.provider).toEqual([])
    expect(h.bridgeCalls).toEqual([])
    expect(h.writes).toEqual([result])
    expect(h.finished).toEqual(['job-1'])

    const down = harness()
    const failing = { ...down.deps, write: () => Promise.reject(new Error('db down')) }

    await workJob(failing, saved)
    expect(down.finished).toEqual([])
    expect(down.checkpoints).toEqual([])
    expect(down.releases).toEqual([{}])
  })

  test('a message write that fails after the result keeps the record, never ends it empty', async () => {
    const h = harness({ answers: [UPLOAD, DONE('bom dia')] })
    let calls = 0
    const deps = {
      ...h.deps,
      write: (...args: Parameters<WorkerDeps['write']>) => {
        calls++

        return calls === 1 ? h.deps.write(...args) : Promise.reject(new Error('db down'))
      },
    }

    await workJob(deps, job())
    expect(h.checkpoints.at(-1)).toMatchObject({ step: 'writing' })
    expect(h.finished).toEqual([])
    expect(h.releases).toEqual([{}])
  })

  test('an upload or transcript started with another key, or with none saved, goes no further', async () => {
    for (const started of [
      job({ step: 'transcribing', transcriptId: 't-1', keyRevision: 'r0' }),
      job({ step: 'uploaded', uploadKey: 'in/abc', keyRevision: 'r0' }),
      job({ step: 'uploaded', uploadKey: 'in/abc' }),
    ]) {
      const h = harness({ answers: [DONE('x'), DONE('x')] })

      await workJob(h.deps, started)
      expect(h.provider).toEqual([])
      expect(h.writes).toEqual([{ state: 'off' }])
    }
  })
})

describe('a media the bot storage keeps', () => {
  const PUT_OK: Answer = [200, {}]
  const saved = (text: string) => ({
    kind: 'file' as const,
    file: {
      size: text.length,
      contentType: 'audio/ogg',
      open: () => Promise.resolve(new Blob([text]).stream()),
    },
    still: () => Promise.resolve(true),
  })
  const watched = (onOpen: () => void, hang = false) => {
    const file = { closed: false, puts: 0, pulls: 0 }
    const source = {
      kind: 'file' as const,
      linked: true,
      still: () => Promise.resolve(source.linked),
      file: {
        size: 4,
        contentType: 'audio/ogg',
        open: () => {
          onOpen()

          return Promise.resolve(
            new ReadableStream<Uint8Array>({
              pull: (controller) =>
                hang && file.pulls++ > 0
                  ? new Promise<void>(() => undefined)
                  : controller.enqueue(new Uint8Array([1, 2])),
              cancel: () => {
                file.closed = true
              },
            }),
          )
        },
      },
    }

    return { file, source }
  }

  test('is read from the saved file and streamed to the provider, never fetched again', async () => {
    const h = harness({ answers: [UPLOAD, PUT_OK, DONE('oi')] })
    const sent: { url: string; body: string }[] = []
    const upstream = h.deps.upstream!
    const since: Date[] = []

    h.deps.stored = (_target, queued) => {
      since.push(queued)

      return Promise.resolve(saved('bytes do audio'))
    }
    h.deps.upstream = async (url, init) => {
      if (init.method === 'PUT') sent.push({ url, body: await new Response(init.body).text() })

      return upstream(url, init)
    }
    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual([])
    expect(sent).toEqual([{ url: SIGNED, body: 'bytes do audio' }])
    expect(since).toEqual([now])
    expect(h.writes.at(-1)).toEqual({ state: 'done', language: 'pt', text: 'oi' })
    expect(h.checkpoints.slice(0, 2)).toEqual([
      { step: 'uploading', uploadKey: 'in/abc', keyRevision: 'r1' },
      { step: 'uploaded' },
    ])
  })

  test('while it is being saved the record waits, without a try counted or anything sent', async () => {
    const h = harness({ answers: [UPLOAD] })

    h.deps.stored = () => Promise.resolve({ kind: 'wait' })
    await workJob(h.deps, job())
    expect(h.releases).toEqual([{}])
    expect(h.provider).toEqual([])
    expect(h.bridgeCalls).toEqual([])
    expect(h.writes).toEqual([{ state: 'pending' }])
  })

  test('not saved, with the bridge still holding the media, is sent by the bridge', async () => {
    const h = harness({ answers: [UPLOAD, DONE('oi')] })

    // No room in the storage: it never fetched the media, so the bridge still has it.
    h.deps.stored = () => Promise.resolve({ kind: 'not_saved' })
    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual(['media.fetch', 'media.put'])
    expect(h.writes.at(-1)).toEqual({ state: 'done', language: 'pt', text: 'oi' })
  })

  test('not saved, with the media already taken from the bridge, ends as failed', async () => {
    const h = harness({ answers: [UPLOAD], bridgeError: 'media_gone' })

    h.deps.stored = () => Promise.resolve({ kind: 'not_saved' })
    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual(['media.fetch'])
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
  })

  test('not saved and no bridge ends the transcript as failed, with its reason, and nothing sent', async () => {
    const h = harness({ answers: [UPLOAD] })
    const logged: string[] = []

    h.deps.bridge = () => null
    h.deps.stored = () => Promise.resolve({ kind: 'not_saved' })
    h.deps.log = (event) => logged.push(event)
    await workJob(h.deps, job())
    expect(h.provider).toEqual([])
    expect(h.bridgeCalls).toEqual([])
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
    expect(h.finished).toEqual(['job-1'])
    expect(logged).toContain('transcription.media_not_saved')
  })

  test('with the storage off the bridge sends the media, as before', async () => {
    const h = harness({ answers: [UPLOAD, DONE('oi')] })

    h.deps.stored = () => Promise.resolve(null)
    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual(['media.fetch', 'media.put'])
    expect(h.writes.at(-1)).toEqual({ state: 'done', language: 'pt', text: 'oi' })
  })

  test('a saved file gone before it is read fails the step and never falls back to the bridge', async () => {
    const h = harness({ answers: [UPLOAD] })

    h.deps.stored = () =>
      Promise.resolve({
        kind: 'file',
        file: {
          size: 1,
          contentType: null,
          open: () =>
            Promise.reject(
              Object.assign(new Error('gone'), { code: 'transcription_media_not_saved' }),
            ),
        },
        still: () => Promise.resolve(true),
      })
    await workJob(h.deps, job())
    expect(h.bridgeCalls).toEqual([])
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
  })

  const countPuts = (h: ReturnType<typeof harness>, file: { puts: number }) => {
    const upstream = h.deps.upstream!

    h.deps.upstream = (url, init) => {
      if (init.method === 'PUT') file.puts += 1

      return upstream(url, init)
    }
  }

  test('a choice taken back while the file opens sends nothing and closes it', async () => {
    const h = harness({ answers: [UPLOAD, PUT_OK, DONE('oi')] })
    const { file, source } = watched(() => {
      h.live.choice = { ...h.live.choice, audio: false }
    })

    h.deps.stored = () => Promise.resolve(source)
    countPuts(h, file)
    await workJob(h.deps, job())
    expect(file.puts).toBe(0)
    expect(file.closed).toBe(true)
    expect(h.writes.at(-1)).toEqual({ state: 'off' })
  })

  test('a link moved to removed while the file opens sends nothing and closes it', async () => {
    const h = harness({ answers: [UPLOAD, PUT_OK, DONE('oi')] })
    const { file, source } = watched(() => {
      source.linked = false
    })

    h.deps.stored = () => Promise.resolve(source)
    countPuts(h, file)
    await workJob(h.deps, job())
    expect(file.puts).toBe(0)
    expect(file.closed).toBe(true)
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
  })

  test('a check that throws sends nothing and closes the file', async () => {
    const h = harness({ answers: [UPLOAD, PUT_OK, DONE('oi')] })
    const { file, source } = watched(() => null)

    source.still = () => Promise.reject(new Error('db'))
    h.deps.stored = () => Promise.resolve(source)
    countPuts(h, file)
    await workJob(h.deps, job())
    expect(file.puts).toBe(0)
    expect(file.closed).toBe(true)
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
  })

  test('a choice taken back during the PUT aborts it and closes the file', async () => {
    const h = harness({ answers: [UPLOAD] })
    const { file, source } = watched(() => null, true)
    let aborted = false

    const upstream = h.deps.upstream!

    h.deps.stored = () => Promise.resolve(source)
    h.deps.upstream = async (url, init) => {
      if (init.method !== 'PUT') return upstream(url, init)
      file.puts += 1
      const reader = (init.body as ReadableStream<Uint8Array>).getReader()

      await reader.read()
      h.live.choice = { ...h.live.choice, audio: false }

      return new Promise<Response>((_resolve, reject) => {
        init.signal?.addEventListener('abort', () => {
          aborted = true
          reject(new DOMException('aborted', 'AbortError'))
        })
        void reader.read().catch(() => null)
      })
    }
    await workJob(h.deps, job())
    expect(file.puts).toBe(1)
    expect(aborted).toBe(true)
    expect(file.closed).toBe(true)
    expect(h.writes.at(-1)).toEqual({ state: 'off' })
  }, 10_000)
})

describe('an owner who picked Deepgram', () => {
  const DEEPGRAM = 'https://api.deepgram.com'
  const own = { key: 'deepgram-key-0123456789', revision: 'd1' }
  const saved = () => ({
    kind: 'file' as const,
    file: {
      size: 4,
      contentType: 'audio/ogg',
      open: () => Promise.resolve(new Blob(['oggs']).stream()),
    },
    still: () => Promise.resolve(true),
  })

  function deepgram(status = 200, key: OwnerKey | null = own, sources = {}) {
    const h = harness()
    const sent: { url: string; auth: string; body: string }[] = []

    h.deps.preference = () =>
      Promise.resolve({
        provider: 'deepgram',
        sources: { whatsapp: true, files: true, meetings: true, ...sources },
      })
    h.deps.ownerKey = (_userId, provider = 'mamute') =>
      Promise.resolve(provider === 'deepgram' ? key : h.live.key)
    h.deps.stored = () => Promise.resolve(saved())
    h.deps.upstream = async (url, init) => {
      const headers = init.headers as Record<string, string>

      sent.push({
        url,
        auth: headers.Authorization ?? '',
        body: await new Response(init.body).text(),
      })

      return new Response(
        JSON.stringify({
          metadata: { duration: 41 },
          results: {
            channels: [{ detected_language: 'pt', alternatives: [{ transcript: 'oi' }] }],
          },
        }),
        { status },
      )
    }

    return { h, sent }
  }

  test('the saved file goes to Deepgram alone, with the owner key, and the text is written', async () => {
    const { h, sent } = deepgram()

    await workJob(h.deps, job())
    expect(sent).toHaveLength(1)
    expect(new URL(sent[0]!.url).origin).toBe(DEEPGRAM)
    expect(sent[0]!.auth).toBe(`Token ${own.key}`)
    expect(sent[0]!.body).toBe('oggs')
    expect(h.bridgeCalls).toEqual([])
    expect(h.checkpoints).toContainEqual({ step: 'creating', keyRevision: 'd1' })
    expect(h.writes.at(-1)).toEqual({ state: 'done', language: 'pt', text: 'oi' })
  })

  test('without a saved file it fails clearly, never through the bridge or Mamute', async () => {
    const { h, sent } = deepgram()

    h.deps.stored = undefined
    await workJob(h.deps, job())
    expect(sent).toEqual([])
    expect(h.bridgeCalls).toEqual([])
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
  })

  test('without the Deepgram key it fails, even with a Mamute key saved', async () => {
    const { h, sent } = deepgram(200, null)

    await workJob(h.deps, job())
    expect(sent).toEqual([])
    expect(h.provider).toEqual([])
    expect(h.writes.at(-1)).toEqual({ state: 'failed' })
  })

  test('an invalid key or an empty account ends the record as failed', async () => {
    for (const status of [401, 402]) {
      const { h, sent } = deepgram(status)

      await workJob(h.deps, job())
      expect(sent).toHaveLength(1)
      expect(h.writes.at(-1)).toEqual({ state: 'failed' })
    }
  })

  test('WhatsApp turned off sends nothing, whatever the provider', async () => {
    const { h, sent } = deepgram(200, own, { whatsapp: false })

    await workJob(h.deps, job())
    expect(sent).toEqual([])
    expect(h.writes).toEqual([{ state: 'off' }])
    const mamute = harness({ answers: [UPLOAD] })

    mamute.deps.preference = () =>
      Promise.resolve({
        provider: 'mamute',
        sources: { whatsapp: false, files: true, meetings: true },
      })
    await workJob(mamute.deps, job())
    expect(mamute.provider).toEqual([])
    expect(mamute.writes).toEqual([{ state: 'off' }])
  })

  test('nothing saved keeps today: Mamute through its own host', async () => {
    const h = harness({ answers: [UPLOAD] })

    await workJob(h.deps, job())
    expect(h.provider[0]).toBe('/v1/transcripts/upload')
  })
})
