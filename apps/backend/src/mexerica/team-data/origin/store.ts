// The durable work of erasing inherited data (MEP-183): one job per (kind, identity, generation),
// its lease, the manifest each domain saves before destroying, and the effects acknowledged by
// compare-and-set. Every write a job makes checks it still holds the lease.
import { randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'

import type { Kind, Manifest } from './types'
import type { ClientSession } from 'mongodb'

export const JOB_STATES = [
  'discover',
  'block',
  'external',
  'children',
  'parents',
  'verify',
  'done',
] as const
export type JobState = (typeof JOB_STATES)[number] | 'superseded'

/** The states after `block`: the account is disabled and its sessions are gone. */
export const BLOCKED: readonly JobState[] = ['external', 'children', 'parents', 'verify']

/** Why a job waits instead of moving on. */
export type HoldReason =
  | 'waiting_transfer'
  | 'waiting_provider'
  | 'waiting_children'
  | 'pending_domains'
  | 'residue'
  | 'parent_missing'
  | 'retry'

export type Job = {
  _id: string
  kind: Kind
  identity: string
  generation: Date
  state: JobState
  hold?: { reason: HoldReason; detail?: string; until: Date; attempts: number }
  lease?: { token: string; until: Date }
  /** Child team jobs an account waits for, linked in the transaction that marked the team. */
  children?: string[]
  parentsDone?: boolean
  /** Written by each destructive transaction, so a lease taken meanwhile conflicts with it. */
  touchedAt?: Date
  /** The domains the receipt covers; a domain added later reopens the job. */
  covered?: string[]
  receipt?: { at: Date; counts: Record<string, Record<string, number>> }
  /** The account made anonymous at its due date, before its receipt (MEP-1272). */
  anonymized?: {
    at: Date
    fields: string[]
    copies?: Record<string, number>
    copiesAt?: Date
    /** The scrub that ran; an older one runs again for the copies it did not know. */
    copiesVersion?: number
  }
  createdAt: Date
  updatedAt: Date
}

export type SavedManifest = Manifest & {
  _id: string
  jobId: string
  domain: string
  /** Effect keys the other side confirmed. */
  acked: Record<string, Date>
  savedAt: Date
}

const LEASE_MS = 10 * 60 * 1000

export const jobs = () => db().collection<Job>('mexerica_origin_erasure_jobs')
export const manifests = () => db().collection<SavedManifest>('mexerica_origin_erasure_manifests')

export const jobId = (kind: Kind, identity: string, generation: Date) =>
  `${kind}:${identity}:${String(generation.getTime())}`

/** Effect keys become field names: no dots or dollar signs. */
export const fieldKey = (key: string) =>
  key.replace(/[%.$]/g, (char) => `%${char.charCodeAt(0).toString(16)}`)

export async function ensureJob(kind: Kind, identity: string, generation: Date, now: Date) {
  await jobs().updateOne(
    { _id: jobId(kind, identity, generation) },
    {
      $setOnInsert: {
        kind,
        identity,
        generation,
        state: 'discover',
        createdAt: now,
        updatedAt: now,
      },
    },
    { upsert: true },
  )
}

/** Takes the job for this run, unless another replica holds a lease that has not expired. */
export async function claimJob(id: string, now: Date): Promise<string | null> {
  const token = randomUUID()
  const claimed = await jobs().findOneAndUpdate(
    {
      _id: id,
      state: { $nin: ['done', 'superseded'] },
      $or: [{ lease: { $exists: false } }, { 'lease.until': { $lte: now } }],
    },
    { $set: { lease: { token, until: new Date(now.getTime() + LEASE_MS) } } },
  )

  return claimed ? token : null
}

export async function releaseJob(id: string, token: string) {
  await jobs().updateOne({ _id: id, 'lease.token': token }, { $unset: { lease: '' } })
}

const held = (id: string, token: string) => ({ _id: id, 'lease.token': token })

/** Moves the job one step, only from the step it was in and only while this run holds it. */
export async function advance(id: string, token: string, from: JobState, to: JobState) {
  const { modifiedCount } = await jobs().updateOne(
    { ...held(id, token), state: from },
    { $set: { state: to, updatedAt: new Date() }, $unset: { hold: '' } },
  )

  if (!modifiedCount) throw new LostLease(id)
}

export async function holdJob(
  job: Job,
  token: string,
  reason: HoldReason,
  now: Date,
  detail?: string,
) {
  const attempts = (job.hold?.attempts ?? 0) + 1
  const wait = Math.min(60 * 60 * 1000 * 2 ** (attempts - 1), 7 * 24 * 60 * 60 * 1000)

  await jobs().updateOne(held(job._id, token), {
    $set: {
      hold: {
        reason,
        ...(detail ? { detail } : {}),
        until: new Date(now.getTime() + wait),
        attempts,
      },
      updatedAt: now,
    },
  })
}

/** The job's generation no longer holds: a restore, a cancellation or a new request came first. */
export class Superseded extends Error {}

export class LostLease extends Error {
  constructor(id: string) {
    super(`Lost the lease on erasure job ${id}`)
  }
}

/** Runs `body` in a transaction that first checks this run still holds the job. */
export async function whileHeld(
  id: string,
  token: string,
  body: (session: ClientSession) => Promise<void>,
) {
  await withTransaction(async (session) => {
    // A write, not a read: a run that takes the lease meanwhile makes this transaction conflict.
    const { matchedCount } = await jobs().updateOne(
      held(id, token),
      { $set: { touchedAt: new Date() } },
      { session },
    )

    if (!matchedCount) throw new LostLease(id)
    await body(session)
  })
}

/** The manifest saved on an earlier run, or this one, saved before anything is destroyed. */
export async function saveManifest(id: string, token: string, domain: string, found: Manifest) {
  const _id = `${id}/${domain}`

  await whileHeld(id, token, async (session) => {
    await manifests().updateOne(
      { _id },
      { $setOnInsert: { ...found, jobId: id, domain, acked: {}, savedAt: new Date() } },
      { upsert: true, session },
    )
  })

  return (await manifests().findOne({ _id }))!
}

/** Drops a domain's manifest, so the job finds that domain again from discover. */
export async function forgetManifest(id: string, token: string, domain: string) {
  await whileHeld(id, token, async (session) => {
    await manifests().deleteOne({ _id: `${id}/${domain}` }, { session })
  })
}

export const savedManifest = (id: string, domain: string) =>
  manifests().findOne({ _id: `${id}/${domain}` })

/** Records that the other side confirmed an effect: once, and only while this run holds the job. */
export async function ackEffect(id: string, token: string, domain: string, key: string) {
  const field = `acked.${fieldKey(key)}`

  await whileHeld(id, token, async (session) => {
    await manifests().updateOne(
      { _id: `${id}/${domain}`, [field]: { $exists: false } },
      { $set: { [field]: new Date() } },
      { session },
    )
  })
}

/** Links a child team job to an account job, in the caller's transaction. */
export async function linkChild(id: string, child: string, session: ClientSession) {
  await jobs().updateOne({ _id: id }, { $addToSet: { children: child } }, { session })
}
