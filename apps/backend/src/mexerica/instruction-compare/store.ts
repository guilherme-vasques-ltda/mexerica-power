// The same cases answered with the previous and with the new instructions, kept apart from every
// chat as interviews are. Which side is new stays here until the person has chosen on every case.
import { db } from '@/lib/db'

import { INTERVIEW_STALE_MS } from '../bot-interview/store'

import type { InterviewCase, InterviewFailure } from '../bot-interview/store'

export const MAX_COMPARISONS = 20

export type Side = 'a' | 'b'
export type Choice = Side | 'tie'
export type ComparisonCase = InterviewCase & {
  /** The interview the case was copied from. */
  id: string
  newSide: Side
  answers: Partial<Record<Side, string>>
  /** Both answers read the same, so there is nothing to choose. */
  same?: boolean
  choice?: Choice
}
export type ComparisonDoc = {
  /** The id the app gave the request, so the same request never runs twice. */
  _id: string
  sessionId: string
  /** The Bot's owner. */
  userId: string
  teamId: string
  beforeRevision: number
  afterRevision: number
  /** `choosing`: every answer is in. `finished`: every choice is made and the sides are told. */
  status: 'running' | 'stopped' | 'choosing' | 'finished'
  failure?: InterviewFailure | 'limit'
  cases: ComparisonCase[]
  /** Names the run that may write answers, so one already left behind cannot. */
  runId: string
  heartbeatAt: Date
  createdAt: Date
}

export const comparisons = () => db().collection<ComparisonDoc>('mexerica_bot_comparisons')

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    comparisons().createIndex(
      { sessionId: 1 },
      {
        name: 'mexerica_bot_comparisons_one_running',
        unique: true,
        partialFilterExpression: { status: 'running' },
      },
    ),
    comparisons().createIndex(
      { sessionId: 1, createdAt: -1 },
      { name: 'mexerica_bot_comparisons_bot' },
    ),
    comparisons().createIndex({ userId: 1 }, { name: 'mexerica_bot_comparisons_owner' }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

type Owned = { sessionId: string; userId: string }

const owned = ({ sessionId, userId }: Owned) => ({ sessionId, userId })
const duplicate = (error: unknown) => (error as { code?: unknown }).code === 11000

export const releaseStaleComparisons = (sessionId: string) =>
  comparisons().updateMany(
    {
      sessionId,
      status: 'running',
      heartbeatAt: { $lt: new Date(Date.now() - INTERVIEW_STALE_MS) },
    },
    { $set: { status: 'stopped' } },
  )

export async function readComparison(bot: Owned, id: string) {
  await releaseStaleComparisons(bot.sessionId)

  return comparisons().findOne({ _id: id, ...owned(bot) })
}

/** The newest comparison still to be run or chosen. */
export async function openComparisonOf(bot: Owned) {
  await releaseStaleComparisons(bot.sessionId)

  return comparisons().findOne(
    { ...owned(bot), status: { $ne: 'finished' } },
    { sort: { createdAt: -1 } },
  )
}

/** The new row, the one this same request already made, or nothing while another one runs. */
export async function insertComparison(
  row: ComparisonDoc,
): Promise<{ row: ComparisonDoc; created: boolean } | null> {
  await ready()
  await releaseStaleComparisons(row.sessionId)
  try {
    await comparisons().insertOne(row)
  } catch (error) {
    if (!duplicate(error)) throw error
    const before = await readComparison(row, row._id)

    return before && { row: before, created: false }
  }
  const old = await comparisons()
    .find({ sessionId: row.sessionId, status: { $ne: 'running' } }, { projection: { _id: 1 } })
    .sort({ createdAt: -1 })
    .skip(MAX_COMPARISONS - 1)
    .toArray()

  if (old.length > 0) await comparisons().deleteMany({ _id: { $in: old.map(({ _id }) => _id) } })

  return { row, created: true }
}

/** Takes a stopped comparison for a new run; nothing when it is not stopped, or another runs. */
export async function claimStopped(bot: Owned, id: string, runId: string) {
  try {
    return await comparisons().findOneAndUpdate(
      { _id: id, ...owned(bot), status: 'stopped' },
      { $set: { status: 'running', runId, heartbeatAt: new Date() }, $unset: { failure: '' } },
      { returnDocument: 'after' },
    )
  } catch (error) {
    if (duplicate(error)) return null
    throw error
  }
}

/** Every comparison that used an erased version; a run still going finds no row to write to. */
export const forgetComparisonsOfVersion = (bot: Owned, revision: number) =>
  comparisons().deleteMany({
    ...owned(bot),
    $or: [{ beforeRevision: revision }, { afterRevision: revision }],
  })

type Run = Pick<ComparisonDoc, '_id' | 'runId'>

const ofRun = ({ _id, runId }: Run) => ({ _id, runId, status: 'running' as const })

/** Whether this run is still the one that may write. */
export async function beatComparison(run: Run): Promise<boolean> {
  const { matchedCount } = await comparisons().updateOne(ofRun(run), {
    $set: { heartbeatAt: new Date() },
  })

  return matchedCount > 0
}

/** One write for the answer and whether it repeats the other, so neither is left without the other. */
export async function saveAnswer(
  run: Run,
  caseId: string,
  { side, answer, same }: { side: Side; answer: string; same: boolean },
): Promise<boolean> {
  const { matchedCount } = await comparisons().updateOne(
    { ...ofRun(run), 'cases.id': caseId },
    {
      $set: {
        [`cases.$.answers.${side}`]: answer,
        ...(same ? { 'cases.$.same': true } : {}),
        heartbeatAt: new Date(),
      },
    },
  )

  return matchedCount > 0
}

export const endRun = (run: Run, end: Pick<ComparisonDoc, 'status' | 'failure'>) =>
  comparisons().updateOne(ofRun(run), { $set: end })

export const stopComparison = (bot: Owned, id: string) =>
  comparisons().updateOne(
    { _id: id, ...owned(bot), status: 'running' },
    { $set: { status: 'stopped' } },
  )

/** Keeps a choice while the sides are still hidden; only a case with two different answers. */
export async function chooseSide(bot: Owned, id: string, caseId: string, choice: Choice) {
  const { matchedCount } = await comparisons().updateOne(
    {
      _id: id,
      ...owned(bot),
      status: { $ne: 'finished' },
      cases: {
        $elemMatch: {
          id: caseId,
          same: { $ne: true },
          'answers.a': { $exists: true },
          'answers.b': { $exists: true },
        },
      },
    },
    { $set: { 'cases.$.choice': choice } },
  )

  return matchedCount > 0
}

const NOTHING_TO_CHOOSE = {
  cases: { $not: { $elemMatch: { same: { $ne: true }, choice: { $exists: false } } } },
}

/** Tells the sides once every answer is in and no case is left to choose. */
export const finishIfChosen = (id: string) =>
  comparisons().updateOne(
    { _id: id, status: 'choosing', ...NOTHING_TO_CHOOSE },
    { $set: { status: 'finished' } },
  )

/** Every answer is in. With nothing to choose it finishes in the same write. */
export async function completeRun(run: Run) {
  const { matchedCount } = await comparisons().updateOne(
    { ...ofRun(run), ...NOTHING_TO_CHOOSE },
    { $set: { status: 'finished' } },
  )

  if (matchedCount > 0) return
  await endRun(run, { status: 'choosing' })
  // A last choice made while the run was ending.
  await finishIfChosen(run._id)
}
