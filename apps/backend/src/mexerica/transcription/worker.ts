// Works the transcription queue. Right before the media leaves and right before the provider is
// asked to transcribe, it checks again that the owner still wants this message sent. Each step is
// saved before it starts, so one with an unknown outcome is never repeated, and only the worker
// that still holds a record may write its result.
import { uploadThroughBridge } from './bridge-media'
import { checkpointJob, claimJob, finishJob, openJob, releaseJob } from './jobs'
import { createTranscript, readTranscript, requestUpload } from './mamute'
import { transcribes } from './settings'

import type { TranscriptionJob } from './jobs'
import type { TranscriptState as ProviderState } from './mamute'
import type { BotTranscriptionSettings } from './settings'
import type { MexericaTranscriptionSettings } from '@/config/mexerica-transcription'
import type { Upstream } from '@/mexerica/voice/keys'
import type { BridgeClient } from '@/mexerica/whatsapp/bridge-client'
import type {
  MessageMedia,
  TranscriptState,
  TranscriptTarget,
} from '@/mexerica/whatsapp/inbox-transcript'
import type { WhatsappNumber } from '@/mexerica/whatsapp/numbers'
import type { SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

/** A transcript not ready by then is given up. */
const MAX_WAIT_MS = 30 * 60_000
/** Above the bridge's own upload deadline, so a lease never ends during an upload. */
const LEASE_MS = 8 * 60_000
const MAX_ATTEMPTS = 5
/** The bridge sends at most two media at once. */
const PARALLEL = 2
const TICK_MS = 2_000
/** Before the PUT: nothing reached the provider, so another try is safe. */
const TRANSIENT = new Set([
  'transcription_provider_unreachable',
  'bridge_unavailable',
  'not_connected',
  'not_ready',
  'busy',
])
/** Bridge answers that say the PUT never began. */
const NOT_STARTED = new Set(['bridge_unavailable', 'not_connected', 'not_ready', 'busy'])

export type JobQueue = {
  claim(now: Date, leaseMs: number): Promise<TranscriptionJob | null>
  checkpoint: typeof checkpointJob
  release: typeof releaseJob
  finish: typeof finishJob
}

export const mongoJobQueue: JobQueue = {
  claim: claimJob,
  checkpoint: checkpointJob,
  release: releaseJob,
  finish: finishJob,
}

export type OwnerKey = { key: string; revision: string }

export type WorkerDeps = {
  settings: () => MexericaTranscriptionSettings
  keys: () => SessionSealKeys
  numbers: { get(botId: string): Promise<WhatsappNumber | null> }
  botSettings(botId: string): Promise<BotTranscriptionSettings>
  /** The owner's own provider key, opened, with its revision; null when they saved none. */
  ownerKey(userId: string): Promise<OwnerKey | null>
  /** The bridge while it is linked; null otherwise. */
  bridge(): Pick<BridgeClient, 'request' | 'features'> | null
  target(botId: string, chat: string, waId: string): Promise<TranscriptTarget | null>
  write(
    target: TranscriptTarget,
    media: MessageMedia,
    transcript: { state: TranscriptState; language?: string | null; text?: string },
    options?: { onlyIfAbsent?: boolean },
  ): Promise<boolean>
  queue: JobQueue
  upstream?: Upstream
  now?: () => Date
  log?: (event: string) => void
}

const codeOf = (error: unknown) =>
  typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : ''

type Allowed = { ok: true; key: OwnerKey } | { ok: false; state: TranscriptState }

/**
 * Whether the owner still wants this message sent right now: transcription on, the message still
 * there, the same number attempt and owner, the kind on, the contact allowed, the file within
 * limits and the same key.
 */
async function allowed(
  deps: WorkerDeps,
  job: TranscriptionJob,
  message: { chat: string; waId: string },
  sameKey?: OwnerKey,
): Promise<Allowed> {
  const settings = deps.settings()
  // Read again each time: the owner may have unmarked the contact or deleted the message.
  const target = await deps.target(job.botId, message.chat, message.waId)

  if (!target) return { ok: false, state: 'off' }
  const number = await deps.numbers.get(job.botId)
  const choice = await deps.botSettings(job.botId)
  const linked = number?.state === 'connected' || number?.state === 'reconnecting'
  const contact =
    choice.contacts === 'all' ||
    (target.marked && (number?.replyTo ?? []).includes(target.contactId.toHexString()))

  if (
    !settings.enabled ||
    settings.uploadHosts.length === 0 ||
    !linked ||
    number.generation !== job.generation ||
    number.ownerId !== job.ownerId ||
    !transcribes(choice, job.type) ||
    !contact
  ) {
    return { ok: false, state: 'off' }
  }
  if (job.seconds > settings.maxFileMinutes * 60 || job.bytes > settings.maxFileBytes) {
    return { ok: false, state: 'too_long' }
  }
  const key = await deps.ownerKey(job.ownerId)

  if (!key || (sameKey && key.revision !== sameKey.revision)) return { ok: false, state: 'off' }

  return { ok: true, key }
}

/** Runs one step of one record; it never throws. */
export async function workJob(deps: WorkerDeps, job: TranscriptionJob): Promise<void> {
  const now = deps.now ?? (() => new Date())
  const settings = deps.settings()
  const media: MessageMedia = { type: job.type, seconds: job.seconds }
  const opened = openJob(deps.keys(), job)
  const target = opened ? await deps.target(job.botId, opened.chat, opened.waId) : null

  if (!opened || !target) {
    await deps.queue.finish(job, now())

    return
  }
  // The record goes first; only the worker that removed it writes, so a late one never overwrites.
  const end = async (state: TranscriptState, done?: Extract<ProviderState, { status: 'done' }>) => {
    if (!(await deps.queue.finish(job, now()))) return
    await deps.write(target, media, {
      state,
      ...(done ? { language: done.language, text: done.text } : {}),
    })
  }
  const retry = async (change: Parameters<JobQueue['release']>[1] = {}) => {
    if (job.attempts + 1 >= MAX_ATTEMPTS) return end('failed')
    await deps.queue.release(
      job,
      { ...change, attempts: job.attempts + 1 },
      new Date(now().getTime() + 5_000 * (job.attempts + 1)),
      now(),
    )
  }
  const settle = async (state: ProviderState) => {
    if (state.status === 'done') return end('done', state)
    if (state.status === 'failed') return end('failed')
    const waited = now().getTime() - job.createdAt.getTime()

    if (waited > MAX_WAIT_MS) return end('failed')
    const wait = waited < 60_000 ? 3_000 : waited < 5 * 60_000 ? 10_000 : 30_000

    await deps.queue.release(
      job,
      { step: 'transcribing', transcriptId: state.id },
      new Date(now().getTime() + wait),
      now(),
    )
  }
  let phase: 'before' | 'put' | 'create' | 'poll' = 'before'

  try {
    const first = await allowed(deps, job, opened)

    if (!first.ok) return await end(first.state)
    // Saved before the work began and never finished: its outcome is unknown, so not repeated.
    if (job.step === 'uploading' || job.step === 'creating') return await end('failed')
    if (job.step === 'transcribing' && job.transcriptId) {
      phase = 'poll'

      return await settle(
        await readTranscript(settings.apiUrl, first.key.key, job.transcriptId, deps.upstream),
      )
    }
    let uploadKey = job.step === 'uploaded' ? job.uploadKey : undefined

    if (!uploadKey) {
      if (job.attempts === 0) {
        await deps.write(target, media, { state: 'pending' }, { onlyIfAbsent: true })
      }
      const bridge = deps.bridge()

      if (!bridge) return await retry()
      const upload = await requestUpload(
        settings.apiUrl,
        first.key.key,
        settings.uploadHosts,
        deps.upstream,
      )
      const before = await allowed(deps, job, opened, first.key)

      if (!before.ok) return await end(before.state)
      if (
        !(await deps.queue.checkpoint(
          job,
          { step: 'uploading', uploadKey: upload.uploadKey },
          now(),
        ))
      ) {
        return
      }
      phase = 'put'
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
      if (!(await deps.queue.checkpoint(job, { step: 'uploaded' }, now()))) return
      uploadKey = upload.uploadKey
    }
    phase = 'before'
    const ready = await allowed(deps, job, opened, first.key)

    if (!ready.ok) return await end(ready.state)
    if (!(await deps.queue.checkpoint(job, { step: 'creating' }, now()))) return
    phase = 'create'
    await settle(await createTranscript(settings.apiUrl, first.key.key, uploadKey, deps.upstream))
  } catch (error) {
    const code = codeOf(error)

    deps.log?.(`transcription.step_failed ${phase} ${code || 'error'}`)
    try {
      // Nothing irreversible began in this run: another try is safe. Otherwise it ends here.
      if (phase === 'put' && NOT_STARTED.has(code)) await retry({ step: 'queued' })
      else if ((phase === 'before' || phase === 'poll') && TRANSIENT.has(code)) await retry()
      else await end('failed')
    } catch {
      deps.log?.('transcription.step_not_saved')
    }
  }
}

/** Polls the queue every few seconds, at most two records at once; returns its stop. */
export function startTranscriptionWorker(deps: WorkerDeps): () => void {
  const state = { running: 0, stopped: false }
  const tick = async () => {
    while (!state.stopped && state.running < PARALLEL) {
      const job = await deps.queue
        .claim((deps.now ?? (() => new Date()))(), LEASE_MS)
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
