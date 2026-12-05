// The transcription queue: one record per received audio or video a bot will send to be
// transcribed. It survives a restart; a record no worker finishes expires on its own.
import { createHash, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { TRANSCRIPT_STATES } from '@/mexerica/whatsapp/inbox-transcript'
import { openSessionValue, sealSessionValue } from '@/mexerica/whatsapp/session-crypto'

import type { TranscriptionMedia } from './settings'
import type { TranscriptState } from '@/mexerica/whatsapp/inbox-transcript'
import type { SealedValue, SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

/**
 * `queued`: nothing sent yet. `uploading` and `creating` are saved before the bridge's PUT and the
 * provider's create start: a record found there after a crash has an unknown outcome and is never
 * repeated. `uploaded`: the media reached the provider. `transcribing`: running at the provider.
 * `writing`: the result is saved, sealed, on the record; it is written to the message before the
 * record goes, so a crash in between writes it again instead of losing it.
 */
export type JobStep = 'queued' | 'uploading' | 'uploaded' | 'creating' | 'transcribing' | 'writing'

/** What the message gets once the record ends. */
export type JobResult = { state: TranscriptState; language?: string | null; text?: string }

export type TranscriptionJob = {
  /** A hash of the bot, the chat and the message, so one message is queued once. */
  _id: string
  botId: string
  teamId: string
  /** Who pays: the number's owner, with their own key. */
  ownerId: string
  generation: number
  /** The choice revision that let it in; one turned off at a later revision never goes on. */
  choiceRev?: number
  type: TranscriptionMedia
  seconds: number
  bytes: number
  /** The chat and the message id, sealed to this record. */
  sealed: SealedValue
  step: JobStep
  uploadKey?: string
  transcriptId?: string
  /** When the provider was asked to transcribe; the wait for the text is measured from it. */
  transcriptAt?: Date
  /** The revision of the owner's key that started the upload; the record goes on only with it. */
  keyRevision?: string
  /** Set when its kind was turned off: the record only ends, as `off`, and sends nothing more. */
  cancelled?: true
  result?: SealedValue
  /** The state of the saved result, in the clear, so a cancelled record keeps only `off`. */
  ending?: TranscriptState
  attempts: number
  nextAt: Date
  leaseBy?: string
  leaseUntil?: Date
  /** Raised on every claim: the message keeps the highest one that wrote it, so a late one loses. */
  claims?: number
  createdAt: Date
  expiresAt: Date
}

/** Past this, a record is gone even if no worker ever finished it. */
export const JOB_TTL_MS = 2 * 60 * 60_000

export const transcriptionJobs = () =>
  db().collection<TranscriptionJob>('mexerica_transcription_jobs')

let indexes: Promise<unknown> | undefined

/** Built on first use, so nothing changes at boot while the feature is off. */
export function ensureJobIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    transcriptionJobs().createIndex({ nextAt: 1 }),
    transcriptionJobs().createIndex({ botId: 1 }),
    transcriptionJobs().createIndex({ ownerId: 1 }),
    transcriptionJobs().createIndex({ teamId: 1 }),
    transcriptionJobs().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const jobContext = (id: string) => `transcription-job:${id}`

export function jobId(botId: string, chat: string, waId: string): string {
  return createHash('sha256').update(`${botId}\0${chat}\0${waId}`).digest('hex')
}

export type NewJob = Pick<
  TranscriptionJob,
  'botId' | 'teamId' | 'ownerId' | 'generation' | 'type' | 'seconds' | 'bytes' | 'choiceRev'
> & { chat: string; waId: string }

/** Queues one message; a second copy of the same message changes nothing. */
export async function enqueueJob(keys: SessionSealKeys, job: NewJob, now: Date): Promise<boolean> {
  await ensureJobIndexes()
  const { chat, waId, ...rest } = job
  const _id = jobId(job.botId, chat, waId)

  try {
    await transcriptionJobs().insertOne({
      ...rest,
      _id,
      sealed: sealSessionValue(keys, jobContext(_id), JSON.stringify({ chat, waId })),
      step: 'queued',
      attempts: 0,
      nextAt: now,
      createdAt: now,
      expiresAt: new Date(now.getTime() + JOB_TTL_MS),
    })

    return true
  } catch (error) {
    if ((error as { code?: unknown })?.code === 11000) return false
    throw error
  }
}

/** The chat and message of a record, or null when it does not open with these keys. */
export function openJob(
  keys: SessionSealKeys,
  job: TranscriptionJob,
): { chat: string; waId: string } | null {
  try {
    const value = JSON.parse(openSessionValue(keys, jobContext(job._id), job.sealed).plaintext) as {
      chat?: unknown
      waId?: unknown
    }

    return typeof value.chat === 'string' && typeof value.waId === 'string'
      ? { chat: value.chat, waId: value.waId }
      : null
  } catch {
    return null
  }
}

/**
 * Takes the next due record for `leaseMs` under a lease id of its own, so a worker that comes
 * back late after another took the record over can no longer touch it.
 */
export async function claimJob(
  now: Date,
  leaseMs: number,
  options: { onlyCancelled?: boolean } = {},
): Promise<TranscriptionJob | null> {
  await ensureJobIndexes()

  return transcriptionJobs().findOneAndUpdate(
    {
      ...(options.onlyCancelled ? { cancelled: true as const } : {}),
      nextAt: { $lte: now },
      expiresAt: { $gt: now },
      $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }],
    },
    {
      $set: { leaseBy: randomUUID(), leaseUntil: new Date(now.getTime() + leaseMs) },
      $inc: { claims: 1 },
    },
    { sort: { nextAt: 1 }, returnDocument: 'after' },
  )
}

type JobChange = Partial<
  Pick<
    TranscriptionJob,
    | 'step'
    | 'uploadKey'
    | 'transcriptId'
    | 'transcriptAt'
    | 'keyRevision'
    | 'result'
    | 'ending'
    | 'attempts'
  >
>

const resultContext = (id: string) => `${jobContext(id)}:result`

/** The result, sealed to this record, to save with the `writing` step. */
export function sealJobResult(keys: SessionSealKeys, id: string, result: JobResult): SealedValue {
  return sealSessionValue(keys, resultContext(id), JSON.stringify(result))
}

/** The saved result of a record, or null when it has none or it does not open with these keys. */
export function openJobResult(keys: SessionSealKeys, job: TranscriptionJob): JobResult | null {
  if (!job.result) return null
  try {
    const value = JSON.parse(
      openSessionValue(keys, resultContext(job._id), job.result).plaintext,
    ) as Partial<JobResult> | undefined
    const states: readonly string[] = TRANSCRIPT_STATES

    if (typeof value?.state !== 'string' || !states.includes(value.state)) return null

    return {
      state: value.state,
      ...(typeof value.language === 'string' ? { language: value.language } : {}),
      ...(typeof value.text === 'string' ? { text: value.text } : {}),
    }
  } catch {
    return null
  }
}

/** Only the holder of the lease, before it ends. */
/**
 * Only the holder of the lease, before it ends. Once a record is cancelled, it may only end as
 * `off` or give the lease back: no step that sends anything, and no text, can be saved.
 */
const held = (job: TranscriptionJob, now: Date, change: JobChange = {}) => ({
  _id: job._id,
  leaseBy: job.leaseBy,
  leaseUntil: { $gt: now },
  ...(change.ending === 'off' || Object.keys(change).length === 0
    ? {}
    : { cancelled: { $ne: true as const } }),
})

/** Saves a step before the work it names begins, keeping the lease; false once it is lost. */
export async function checkpointJob(
  job: TranscriptionJob,
  change: JobChange,
  now: Date,
): Promise<boolean> {
  const { matchedCount } = await transcriptionJobs().updateOne(held(job, now, change), {
    $set: change,
  })

  return matchedCount > 0
}

/** Saves progress and releases the lease until `nextAt`; false once the lease is lost. */
export async function releaseJob(
  job: TranscriptionJob,
  change: JobChange,
  nextAt: Date,
  now: Date,
): Promise<boolean> {
  const { matchedCount } = await transcriptionJobs().updateOne(held(job, now, change), {
    $set: { ...change, nextAt },
    $unset: { leaseBy: '', leaseUntil: '' },
  })

  return matchedCount > 0
}

/**
 * Removes the record while the lease still holds; true only for the worker that removed it, the
 * one that may then write the result.
 */
export async function finishJob(
  job: TranscriptionJob,
  now: Date,
  ending?: TranscriptState,
): Promise<boolean> {
  const { deletedCount } = await transcriptionJobs().deleteOne(
    held(job, now, ending && ending !== 'off' ? { ending } : {}),
  )

  return deletedCount > 0
}

/**
 * Cancels a bot's records of the kinds turned off, let in under an earlier choice revision, and
 * makes them due now; one let in after the kind was turned on again is kept. Turning the kind
 * back on does not revive the cancelled ones: the worker ends each as `off`, even with no upload
 * host, and a record mid-step can no longer save a step that sends anything.
 */
export async function endBotJobs(
  botId: string,
  types: readonly TranscriptionMedia[],
  offRev: number,
) {
  await transcriptionJobs().updateMany(
    {
      botId,
      type: { $in: [...types] },
      $or: [{ choiceRev: { $exists: false } }, { choiceRev: { $lt: offRev } }],
    },
    { $set: { cancelled: true, nextAt: new Date(0) } },
  )
}

/** The longest a wake of the bot waits for a transcript just asked for. */
export const WAKE_WAIT_MS = 60_000

/** Whether a transcript of this bot was asked for under a minute ago and is not finished. */
export async function transcriptJustAsked(botId: string, now: Date): Promise<boolean> {
  const since = new Date(now.getTime() - WAKE_WAIT_MS)
  const job = await transcriptionJobs().findOne(
    { botId, cancelled: { $exists: false }, createdAt: { $gt: since } },
    { projection: { _id: 1 } },
  )

  return job !== null
}
