import { randomUUID } from 'node:crypto'

import { sealers } from '@/lib/byos/secrets'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { sha256Hex } from '@/mexerica/webhook-inbound/crypto'

import { HOUR, MAX_COST_MICROS_PER_ITEM, RETENTION_MS } from './contract'

import type { Outcome, ResultItem, Submission } from './contract'
import type { EncryptedSecret } from '@/lib/byos/secrets'
import type { Filter, UpdateFilter } from 'mongodb'

export type Scope = { userId: string; teamId: string; membership: number }
export type Job = Scope & {
  _id: string
  id: string
  kind: Submission['kind']
  phase: 'queued' | 'sending' | 'running' | 'finished' | 'deleted'
  count: number
  costUpperBoundMicros: number
  createdAt: Date
  expiresAt: Date
  deadline: Date
  nextAt?: Date
  lease?: string
  leaseUntil?: Date
  cancelRequested?: true
  deleteRequested?: true
  key?: EncryptedSecret
  input?: EncryptedSecret
  output?: EncryptedSecret
  remoteId?: string
  files?: string[]
  outcome?: Outcome
  seen?: true
}

export const jobs = () =>
  db().collection<Job>('mexerica_openai_async_jobs', { writeConcern: { w: 'majority' } })
const keyOf = (scope: Scope, id: string) =>
  sha256Hex(JSON.stringify([scope.userId, scope.teamId, id]))
const visible = { deleteRequested: { $exists: false } }

export async function setupOpenAIAsyncIndexes() {
  await jobs().createIndexes([
    { key: { expiresAt: 1 }, expireAfterSeconds: 0 },
    { key: { nextAt: 1, leaseUntil: 1 }, sparse: true },
    { key: { remoteId: 1 }, sparse: true },
    { key: { teamId: 1 } },
    { key: { userId: 1, teamId: 1, membership: 1, createdAt: -1 } },
  ])
}

type Field = 'key' | 'input' | 'output'
type FieldData = { key: string; input: string[]; output: ResultItem[] }

export function sealField<K extends Field>(id: string, field: K, value: FieldData[K]) {
  return sealers.linode.seal(JSON.stringify({ id, field, value }))
}

export function openField<K extends Field>(job: Job, field: K): FieldData[K] {
  const envelope = job[field]

  if (!envelope) throw new Error('Missing asynchronous task data')
  const parsed = JSON.parse(sealers.linode.open(envelope)) as {
    id: string
    field: string
    value: FieldData[K]
  }

  if (parsed.id !== job._id || parsed.field !== field)
    throw new Error('Asynchronous task data did not match')

  return parsed.value
}

export async function submit(scope: Scope, request: Submission, now = new Date()) {
  const id = keyOf(scope, request.id)
  const existing = await jobs().findOne({ _id: id })

  if (existing) return existing
  const costUpperBoundMicros = request.input.length * MAX_COST_MICROS_PER_ITEM

  if (request.maxCostMicros < costUpperBoundMicros)
    throw new AppError(422, 'openai_async_budget_exceeded', 'The task exceeds the approved limit')
  const job: Job = {
    ...scope,
    _id: id,
    id: request.id,
    kind: request.kind,
    count: request.input.length,
    phase: 'queued',
    costUpperBoundMicros,
    key: sealField(id, 'key', request.apiKey),
    input: sealField(id, 'input', request.input),
    createdAt: now,
    deadline: new Date(now.getTime() + (request.kind === 'batch' ? 26 : 2) * HOUR),
    expiresAt: new Date(now.getTime() + RETENTION_MS),
    nextAt: now,
  }
  const saved = await jobs().findOneAndUpdate(
    { _id: id },
    { $setOnInsert: job },
    { upsert: true, returnDocument: 'after' },
  )

  if (!saved) throw new Error('Could not record the task')

  return saved
}

export function find(scope: Scope, id: string) {
  return jobs().findOne({
    ...scope,
    _id: keyOf(scope, id),
    ...visible,
    expiresAt: { $gt: new Date() },
  })
}

export function listNotices(scope: Scope) {
  return jobs()
    .find({
      ...scope,
      ...visible,
      expiresAt: { $gt: new Date() },
      outcome: { $exists: true },
      seen: { $exists: false },
    })
    .project<Pick<Job, 'id' | 'kind' | 'outcome'>>({ _id: 0, id: 1, kind: 1, outcome: 1 })
    .sort({ createdAt: 1 })
    .limit(50)
    .toArray()
}

export async function markSeen(scope: Scope, id: string) {
  await jobs().updateOne(
    { ...scope, _id: keyOf(scope, id), ...visible, outcome: { $exists: true } },
    { $set: { seen: true } },
  )
}

export async function requestAction(scope: Scope, id: string, action: 'cancel' | 'delete') {
  const filter = { ...scope, _id: keyOf(scope, id) }

  if (action === 'delete') {
    await jobs().updateOne(
      { ...filter, phase: { $ne: 'deleted' } },
      {
        $set: { deleteRequested: true, nextAt: new Date() },
        $unset: { input: '', output: '' },
      },
    )

    return
  }
  await jobs().updateOne(
    { ...filter, ...visible, outcome: { $exists: false } },
    { $set: { cancelRequested: true, nextAt: new Date() } },
  )
}

export function claim(now: Date) {
  return jobs().findOneAndUpdate(
    {
      nextAt: { $lte: now },
      expiresAt: { $gt: now },
      $or: [{ leaseUntil: { $exists: false } }, { leaseUntil: { $lte: now } }],
    },
    { $set: { lease: randomUUID(), leaseUntil: new Date(now.getTime() + 120_000) } },
    { sort: { nextAt: 1 }, returnDocument: 'after' },
  )
}

export async function change(job: Job, update: UpdateFilter<Job>, condition: Filter<Job> = {}) {
  const res = await jobs().updateOne({ _id: job._id, lease: job.lease, ...condition }, update)

  return res.matchedCount === 1
}

export async function wake(remote: string) {
  await jobs().updateMany(
    { remoteId: remote, phase: 'running', expiresAt: { $gt: new Date() } },
    { $min: { nextAt: new Date() } },
  )
}

export async function erase(filter: { userId: string } | { teamId: string }) {
  await jobs().updateMany(
    { ...filter, key: { $exists: true } },
    {
      $set: { deleteRequested: true, nextAt: new Date() },
      $unset: { input: '', output: '' },
    },
  )
  await jobs().deleteMany({ ...filter, key: { $exists: false } })
  if (await jobs().findOne(filter, { projection: { _id: 1 } }))
    throw new Error('Asynchronous task cleanup is still pending')
}
