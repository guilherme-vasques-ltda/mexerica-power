// Works the transcription queue: every step checks again that the owner still wants it, then the
// provider gets the media through the bridge and the text goes, sealed, onto the message.
import { randomUUID } from 'node:crypto'

import { uploadThroughBridge } from './bridge-media'
import { advanceJob, claimJob, finishJob, openJob } from './jobs'
import { createTranscript, readTranscript, requestUpload } from './mamute'
import { transcribes } from './settings'

import type { TranscriptionJob } from './jobs'
import type { TranscriptState as ProviderState } from './mamute'
import type { BotTranscriptionSettings } from './settings'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { Upstream } from '@/mexerica/voice/keys'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'
import type {
  MessageMedia,
  TranscriptState,
  TranscriptTarget,
} from '@/mexerica/whatsapp/inbox-transcript'

/** A transcript not ready by then is given up. */
const MAX_WAIT_MS = 30 * 60_000
/** Above the bridge's own upload deadline, so a lease never ends during an upload. */
const LEASE_MS = 8 * 60_000
const MAX_ATTEMPTS = 5
/** The bridge sends at most two media at once. */
const PARALLEL = 2
const TICK_MS = 2_000
/** Errors worth another try: nothing reached the provider, or the provider did not answer. */
const TRANSIENT = new Set([
  'transcription_provider_unreachable',
  'bridge_unavailable',
  'not_connected',
  'not_ready',
  'busy',
  'timeout',
])

export type JobQueue = {
  claim(now: Date, leaseBy: string, leaseMs: number): Promise<TranscriptionJob | null>
  advance: typeof advanceJob
  finish(job: TranscriptionJob): Promise<void>
}

export const mongoJobQueue: JobQueue = { claim: claimJob, advance: advanceJob, finish: finishJob }

export type WorkerDeps = {
  settings: () => MexericaTranscriptionSettings
  keys: () => SessionSealKeys
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  botSettings(botId: string): Promise<BotTranscriptionSettings>
  /** The owner's own provider key, opened; null when they saved none. */
  ownerKey(userId: string): Promise<string | null>
  /** The bridge while it is linked; null otherwise. */
  bridge(): Pick<BridgeClient, 'request' | 'features'> | null
  target(botId: string, chat: string, waId: string): Promise<TranscriptTarget | null>
  write(
    target: TranscriptTarget,
    media: MessageMedia,
    transcript: { state: TranscriptState; language?: string | null; text?: string },
  ): Promise<boolean>
  queue: JobQueue
  upstream?: Upstream
  now?: () => Date
  log?: (event: string) => void
}

const codeOf = (error: unknown) =>
  typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : ''

/** Whether the owner still wants this message sent, and its number still holds this attempt. */
function stillWanted(
  job: TranscriptionJob,
  number: WhatsappNumber | null,
  choice: BotTranscriptionSettings,
  target: TranscriptTarget,
): boolean {
  if (number?.state !== 'connected' && number?.state !== 'reconnecting') return false
  if (number.generation !== job.generation || number.ownerId !== job.ownerId) return false
  if (!transcribes(choice, job.type)) return false

  return (
    choice.contacts === 'all' ||
    (target.marked && (number.replyTo ?? []).includes(target.contactId.toHexString()))
  )
}

/** Runs one step of one record; it never throws. */
export async function workJob(deps: WorkerDeps, job: TranscriptionJob): Promise<void> {
  const now = deps.now ?? (() => new Date())
  const settings = deps.settings()
  const keys = deps.keys()
  const media: MessageMedia = { type: job.type, seconds: job.seconds }
  const opened = openJob(keys, job)
  const target = opened ? await deps.target(job.botId, opened.chat, opened.waId) : null

  if (!opened || !target) return deps.queue.finish(job)
  const end = async (state: TranscriptState, done?: Extract<ProviderState, { status: 'done' }>) => {
    await deps.write(target, media, {
      state,
      ...(done ? { language: done.language, text: done.text } : {}),
    })
    await deps.queue.finish(job)
  }

  let uploadKey = job.uploadKey

  try {
    const choice = await deps.botSettings(job.botId)

    if (
      !settings.enabled ||
      settings.uploadHosts.length === 0 ||
      !stillWanted(job, await deps.numbers.get(job.botId), choice, target)
    ) {
      return await end('off')
    }
    if (job.seconds > settings.maxFileMinutes * 60 || job.bytes > settings.maxFileBytes) {
      return await end('too_long')
    }
    const key = await deps.ownerKey(job.ownerId)

    if (!key) return await end('off')
    const settle = async (state: ProviderState, change: Partial<TranscriptionJob>) => {
      if (state.status === 'done') return end('done', state)
      if (state.status === 'failed') return end('failed')
      const waited = now().getTime() - job.createdAt.getTime()

      if (waited > MAX_WAIT_MS) return end('failed')
      const wait = waited < 60_000 ? 3_000 : waited < 5 * 60_000 ? 10_000 : 30_000

      await deps.queue.advance(
        job,
        { ...change, step: 'transcribing', transcriptId: state.id },
        new Date(now().getTime() + wait),
      )
    }

    if (job.step === 'transcribing' && job.transcriptId) {
      return await settle(
        await readTranscript(settings.apiUrl, key, job.transcriptId, deps.upstream),
        {},
      )
    }
    if (job.step === 'queued' || !uploadKey) {
      if (job.attempts === 0) await deps.write(target, media, { state: 'pending' })
      const bridge = deps.bridge()

      if (!bridge) throw Object.assign(new Error('bridge'), { code: 'bridge_unavailable' })
      const upload = await requestUpload(settings.apiUrl, key, settings.uploadHosts, deps.upstream)

      await uploadThroughBridge(
        bridge,
        {
          account: job.botId,
          generation: job.generation,
          chat: opened.chat,
          id: opened.waId,
          maxBytes: settings.maxFileBytes,
        },
        upload,
        settings.uploadHosts,
      )
      uploadKey = upload.uploadKey
    }
    await settle(await createTranscript(settings.apiUrl, key, uploadKey, deps.upstream), {
      uploadKey,
    })
  } catch (error) {
    const code = codeOf(error)

    deps.log?.(`transcription.step_failed ${code || 'error'}`)
    if (!TRANSIENT.has(code) || job.attempts + 1 >= MAX_ATTEMPTS) {
      await end('failed').catch(() => undefined)

      return
    }
    // Media that reached the provider never goes again: the next try only asks for its transcript.
    await deps.queue
      .advance(
        job,
        {
          attempts: job.attempts + 1,
          ...(uploadKey && job.step === 'queued' ? { step: 'uploaded' as const, uploadKey } : {}),
        },
        new Date(now().getTime() + 5_000 * (job.attempts + 1)),
      )
      .catch(() => undefined)
  }
}

/** Polls the queue every few seconds, at most two records at once; returns its stop. */
export function startTranscriptionWorker(deps: WorkerDeps): () => void {
  const worker = randomUUID()
  const state = { running: 0, stopped: false }
  const tick = async () => {
    while (!state.stopped && state.running < PARALLEL) {
      const job = await deps.queue
        .claim((deps.now ?? (() => new Date()))(), worker, LEASE_MS)
        .catch(() => null)

      if (!job) return
      state.running++
      void workJob(deps, job)
        .catch(() => undefined)
        .finally(() => {
          state.running--
        })
    }
  }
  const timer = setInterval(() => {
    if (deps.settings().enabled) void tick()
  }, TICK_MS)

  timer.unref?.()

  return () => {
    state.stopped = true
    clearInterval(timer)
  }
}
