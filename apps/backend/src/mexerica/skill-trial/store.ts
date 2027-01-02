// Does it really help: the same three requests answered with a skill and without it. Each trial is
// the person's own. Which answer had the skill stays here until every answer is marked.
import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

import { INTERVIEW_STALE_MS } from '../bot-interview/store'

import type { InterviewFailure } from '../bot-interview/store'
import type { SpentWindow, UsageWindow } from './usage'

export const SKILL_TRIALS_COLLECTION = 'mexerica_skill_trials'
export const SIDES = ['a', 'b'] as const

export type Side = (typeof SIDES)[number]
export type TrialCase = {
  prompt: string
  withSide: Side
  answers: Partial<Record<Side, string>>
  right: Partial<Record<Side, boolean>>
}
export type TrialDoc = {
  /** The id the app gave the request, so the same request never runs twice. */
  _id: string
  userId: string
  teamId: string
  scope: string
  name: string
  /** The exact text that was tried. */
  digest: string
  runtimeId: string
  ai: string
  model?: string
  /** `marking`: every answer is in. `finished`: every answer is marked and the sides are told. */
  status: 'running' | 'stopped' | 'marking' | 'finished'
  failure?: InterviewFailure | 'limit'
  cases: TrialCase[]
  before: UsageWindow[]
  /** When the last answer came; the plan's use is read after it. */
  answeredAt?: Date
  spent?: SpentWindow[]
  /** Names the run that may write answers, so one already left behind cannot. */
  runId: string
  heartbeatAt: Date
  createdAt: Date
}
export type Owned = Pick<TrialDoc, 'userId' | 'scope' | 'name'>
type Run = Pick<TrialDoc, '_id' | 'runId'>

export const trials = () => db().collection<TrialDoc>(SKILL_TRIALS_COLLECTION)

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    trials().createIndex(
      { userId: 1 },
      {
        name: 'mexerica_skill_trials_one_running',
        unique: true,
        partialFilterExpression: { status: 'running' },
      },
    ),
    trials().createIndex({ userId: 1, scope: 1, name: 1 }, { name: 'mexerica_skill_trials_skill' }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const releaseStale = (userId: string) =>
  trials().updateMany(
    {
      userId,
      status: 'running',
      heartbeatAt: { $lt: new Date(Date.now() - INTERVIEW_STALE_MS) },
    },
    { $set: { status: 'stopped' } },
  )

const owned = ({ userId, scope, name }: Owned) => ({ userId, scope, name })

export async function readTrial(owner: Owned, id: string) {
  await releaseStale(owner.userId)

  return trials().findOne({ _id: id, ...owned(owner) })
}

/** Only the newest trial of a skill is kept. */
export async function newestTrial(owner: Owned) {
  await releaseStale(owner.userId)

  return trials().findOne(owned(owner), { sort: { createdAt: -1 } })
}

/** The new row, the one this same request already made, or nothing while another one runs. */
export async function insertTrial(row: TrialDoc) {
  await ready()
  await releaseStale(row.userId)
  try {
    await trials().insertOne(row)
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
    const before = await readTrial(row, row._id)

    return before && { row: before, created: false }
  }
  await trials().deleteMany({ ...owned(row), _id: { $ne: row._id } })

  return { row, created: true }
}

/** Takes a stopped trial for a new run; nothing when it is not stopped, or another one runs. */
export async function claimStopped(owner: Owned, id: string, runId: string) {
  try {
    return await trials().findOneAndUpdate(
      { _id: id, ...owned(owner), status: 'stopped' },
      { $set: { status: 'running', runId, heartbeatAt: new Date() }, $unset: { failure: '' } },
      { returnDocument: 'after' },
    )
  } catch (error) {
    if (isDuplicateKey(error)) return null
    throw error
  }
}

const ofRun = ({ _id, runId }: Run) => ({ _id, runId, status: 'running' as const })

/** Writes only while this run is still the one that may. */
async function write(run: Run, set: Partial<TrialDoc> | Record<string, unknown>) {
  const { matchedCount } = await trials().updateOne(ofRun(run), { $set: set })

  return matchedCount > 0
}

export const beatTrial = (run: Run) => write(run, { heartbeatAt: new Date() })
export const saveAnswer = (run: Run, index: number, side: Side, answer: string) =>
  write(run, { [`cases.${String(index)}.answers.${side}`]: answer, heartbeatAt: new Date() })
export const endRun = (
  run: Run,
  end: Pick<TrialDoc, 'status' | 'failure' | 'answeredAt' | 'spent'>,
) => write(run, end)

export const stopTrial = (owner: Owned, id: string) =>
  trials().updateOne(
    { _id: id, ...owned(owner), status: 'running' },
    { $set: { status: 'stopped' } },
  )

export const saveSpent = (id: string, spent: SpentWindow[]) =>
  trials().updateOne({ _id: id }, { $set: { spent } })

/** A case with an answer still to be marked. */
const UNMARKED = {
  $elemMatch: { $or: SIDES.map((side) => ({ [`right.${side}`]: { $exists: false } })) },
}

/** Keeps whether an answer is right while the sides are hidden; the last one tells them. */
export async function markAnswer(
  owner: Owned,
  id: string,
  { index, side, right }: { index: number; side: Side; right: boolean },
) {
  const path = `cases.${String(index)}`
  const { matchedCount } = await trials().updateOne(
    { _id: id, ...owned(owner), status: 'marking', [`${path}.answers.${side}`]: { $exists: true } },
    { $set: { [`${path}.right.${side}`]: right } },
  )

  if (matchedCount === 0) return false
  await trials().updateOne(
    { _id: id, status: 'marking', cases: { $not: UNMARKED } },
    { $set: { status: 'finished' } },
  )

  return true
}
