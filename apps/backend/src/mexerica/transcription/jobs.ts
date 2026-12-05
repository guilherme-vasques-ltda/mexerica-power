// The transcription queue: one record per received audio or video a bot will send to be
// transcribed. It survives a restart; a record no worker finishes expires on its own.
import { createHash } from 'node:crypto'

import { db } from '@/lib/db'
import { openSessionValue, sealSessionValue } from '@/mexerica/whatsapp/session-crypto'

import type { TranscriptionMedia } from './settings'
import type { SealedValue, SessionSealKeys } from '@/mexerica/whatsapp/session-crypto'

/** `queued`: nothing sent yet; `uploaded`: the media reached the provider; `transcribing`: running. */
export type JobStep = 'queued' | 'uploaded' | 'transcribing'

export type TranscriptionJob = {
  /** A hash of the bot, the chat and the message, so one message is queued once. */
  _id: string
  botId: string
  teamId: string
  /** Who pays: the number's owner, with their own key. */
  ownerId: string
  generation: number
  type: TranscriptionMedia
  seconds: number
  bytes: number
  /** The chat and the message id, sealed to this record. */
  sealed: SealedValue
  step: JobStep
  uploadKey?: string
  transcriptId?: string
  attempts: number
  nextAt: Date
  leaseBy?: string
  leaseUntil?: Date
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
  'botId' | 'teamId' | 'ownerId' | 'generation' | 'type' | 'seconds' | 'bytes'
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

/** Takes the next due record for `leaseMs`; another worker gets it only once the lease ends. */
export async function claimJob(
  now: Date,
  leaseBy: string,
  leaseMs: number,
): Promise<TranscriptionJob | null> {
  await ensureJobIndexes()

  return transcriptionJobs().findOneAndUpdate(
    {
      nextAt: { $lte: now },
      expiresAt: { $gt: now },
      $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }],
    },
    { $set: { leaseBy, leaseUntil: new Date(now.getTime() + leaseMs) } },
    { sort: { nextAt: 1 }, returnDocument: 'after' },
  )
}

/** Saves progress and releases the lease, only while this worker still holds it. */
export async function advanceJob(
  job: TranscriptionJob,
  change: Partial<Pick<TranscriptionJob, 'step' | 'uploadKey' | 'transcriptId' | 'attempts'>>,
  nextAt: Date,
): Promise<boolean> {
  const { matchedCount } = await transcriptionJobs().updateOne(
    { _id: job._id, leaseBy: job.leaseBy },
    { $set: { ...change, nextAt }, $unset: { leaseBy: '', leaseUntil: '' } },
  )

  return matchedCount > 0
}

/** Removes a finished record, only while this worker still holds it. */
export async function finishJob(job: TranscriptionJob): Promise<void> {
  await transcriptionJobs().deleteOne({ _id: job._id, leaseBy: job.leaseBy })
}

/** Drops what a bot still has queued, of every kind or only of the kinds turned off. */
export async function dropBotJobs(botId: string, types?: readonly TranscriptionMedia[]) {
  await transcriptionJobs().deleteMany(types ? { botId, type: { $in: [...types] } } : { botId })
}
