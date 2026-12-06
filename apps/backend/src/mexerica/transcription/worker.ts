// Works the transcription queue. Right before the media leaves and right before the provider is
// asked to transcribe, it checks again that the owner still wants this message sent. Each step is
// saved before it starts, so one with an unknown outcome is never repeated, and only the worker
// that still holds a record may write its result.
import { openJobResult, sealJobResult } from './job-result'
import { openJob } from './jobs'
import { createTranscript, readTranscript, requestUpload } from './mamute'
import { senderFor } from './media-upload'
import { isManaged } from './usage'
import { allowed } from './worker-deps'
import { MAX_WAIT_MS, orphanBill } from './worker-orphan'

import type { JobResult } from './job-result'
import type { TranscriptionJob } from './jobs'
import type { TranscriptState as ProviderState } from './mamute'
import type { JobQueue, WorkerDeps } from './worker-deps'
import type { MessageMedia, TranscriptState } from '@/mexerica/whatsapp/inbox-transcript'

export { mongoJobQueue, mongoMinuteBook } from './worker-deps'
export type { JobQueue, OwnerKey, WorkerDeps } from './worker-deps'

/** Above the bridge's own upload deadline, so a lease never ends during an upload. */
const LEASE_MS = 8 * 60_000
const MAX_ATTEMPTS = 5
/** The bridge sends at most two media at once. */
const PARALLEL = 2
const TICK_MS = 2_000
/** How often holds left by a stopped server are looked for, in ticks. */
const SWEEP_TICKS = 150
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

const soon = (at: Date) => new Date(at.getTime() + 10_000)
const codeOf = (error: unknown) =>
  typeof (error as { code?: unknown })?.code === 'string' ? (error as { code: string }).code : ''

/** Runs one step of one record; it never throws. */
export async function workJob(deps: WorkerDeps, job: TranscriptionJob): Promise<void> {
  const now = deps.now ?? (() => new Date())
  const settings = deps.settings()
  const media: MessageMedia = { type: job.type, seconds: job.seconds }
  const opened = openJob(deps.keys(), job)
  const target = opened ? await deps.target(job.botId, opened.chat, opened.waId) : null
  // Who pays: saved with the upload, so a run after it charges the key that started the file.
  let payer = job.keyRevision
  // The provider's bill saved with a result, so it is settled even if the result is not shown.
  const savedBill =
    job.step === 'writing' ? openJobResult(deps.keys(), job)?.billedSeconds : undefined
  // Minutes are used only for a file the operator paid the provider for; else any hold goes back.
  const charge = (billedSeconds: number | undefined) =>
    deps.usage.settle(
      job,
      isManaged(payer) && billedSeconds !== undefined ? billedSeconds : null,
      settings,
      now(),
    )

  if (!opened || !target) {
    try {
      const bill = savedBill ?? (await orphanBill(deps, job, settings, now()))

      if (bill === 'later') {
        await deps.queue.release(job, {}, new Date(now().getTime() + 30_000), now())

        return
      }
      await charge(bill)
      await deps.queue.finish(job, now())
    } catch {
      deps.log?.('transcription.usage_not_settled')
    }

    return
  }
  const fence = job.claims ?? 0
  // The result is saved on the record first, under the lease, so a worker that lost the record
  // writes nothing and a crash before the message write is repaired by the next run. Managed
  // minutes are settled before the record goes, so a delivered file is always counted, once.
  const write = async ({ billedSeconds, ...result }: JobResult) => {
    try {
      await deps.write(target, media, result, { fence })
      await charge(billedSeconds)
      // A text whose kind was turned off meanwhile stays only until the next run writes off.
      if (!(await deps.queue.finish(job, now(), result.state))) {
        await deps.queue.release(job, {}, now(), now())
      }
    } catch {
      deps.log?.('transcription.result_not_written')
      await deps.queue
        .release(job, {}, new Date(now().getTime() + 5_000), now())
        .catch(() => undefined)
    }
  }
  let ending = false
  const end = async (
    state: TranscriptState,
    done?: Extract<ProviderState, { status: 'done' }>,
    billed = done ? (done.seconds ?? job.seconds) : savedBill,
  ): Promise<void> => {
    ending = true
    const result: JobResult = {
      state,
      ...(done ? { language: done.language, text: done.text } : {}),
      ...(billed === undefined ? {} : { billedSeconds: billed }),
    }
    const sealed = sealJobResult(deps.keys(), job._id, result)
    const saved = await deps.queue.checkpoint(
      job,
      { step: 'writing', result: sealed, ending: state },
      now(),
    )

    // Refused while still held only when cancelled meanwhile: then it ends as off instead.
    if (!saved) {
      if (state !== 'off') await end('off', undefined, billed)

      return
    }
    await write(result)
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
    const since = job.transcriptAt ?? (job.transcriptId ? job.createdAt : now())
    const waited = now().getTime() - since.getTime()

    if (waited > MAX_WAIT_MS) return end('failed')
    const wait = waited < 60_000 ? 3_000 : waited < 5 * 60_000 ? 10_000 : 30_000

    await deps.queue.release(
      job,
      { step: 'transcribing', transcriptId: state.id, transcriptAt: since },
      new Date(now().getTime() + wait),
      now(),
    )
  }
  let phase: 'before' | 'put' | 'create' | 'poll' = 'before'

  try {
    // Cancelled wins over a saved result: the message ends as off, without text.
    if (job.cancelled && job.ending !== 'off') return await end('off')
    if (job.step === 'writing') {
      ending = true

      return await write(openJobResult(deps.keys(), job) ?? { state: 'failed' })
    }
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
        await deps.write(target, media, { state: 'pending' }, { onlyIfAbsent: true, fence })
      }
      const send = await senderFor(deps, job, opened, target)

      // The bot storage is still saving the media: looked at again soon, never past its limit.
      if (send === 'wait') {
        await deps.queue.release(job, {}, soon(now()), now())

        return
      }
      if (send === 'not_saved') {
        deps.log?.('transcription.media_not_saved')

        return await end('failed')
      }
      if (!send) return await retry()
      if (isManaged(first.key.revision) && !(await deps.usage.reserve(job, settings, now()))) {
        return await end('quota')
      }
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
          { step: 'uploading', uploadKey: upload.uploadKey, keyRevision: first.key.revision },
          now(),
        ))
      ) {
        return
      }
      payer = first.key.revision
      phase = 'put'
      let revoked: TranscriptState = 'off'
      const sent = await send(
        upload,
        // After the download, right before the PUT: the contact, the chat and the choice again.
        async () => {
          const still = await allowed(deps, job, opened, first.key)

          if (!still.ok) revoked = still.state

          return still.ok
        },
      )

      if (sent === null) return await end(revoked)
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
    // Once ending began, whether its result was saved is unknown: the next run sees the record.
    if (ending) return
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
  const state = { running: 0, stopped: false, ticks: 0 }
  const tick = async (onlyCancelled: boolean) => {
    while (!state.stopped && state.running < PARALLEL) {
      const job = await deps.queue
        .claim((deps.now ?? (() => new Date()))(), LEASE_MS, { onlyCancelled })
        .catch(() => {
          deps.log?.('transcription.claim_failed')

          return null
        })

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
    const settings = deps.settings()

    // Without upload hosts nothing can be sent: records wait, and only cancelled ones end.
    if (settings.enabled) void tick(settings.uploadHosts.length === 0)
    if (settings.enabled && state.ticks++ % SWEEP_TICKS === 0) {
      void deps.usage
        .releaseStale((deps.now ?? (() => new Date()))())
        .catch(() => deps.log?.('transcription.usage_sweep_failed'))
    }
  }, TICK_MS)

  timer.unref?.()

  return () => {
    state.stopped = true
    clearInterval(timer)
  }
}
