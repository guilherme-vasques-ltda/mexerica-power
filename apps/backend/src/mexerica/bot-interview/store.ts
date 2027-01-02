// A person tries a Bot with sample cases before trusting it (MEP-1793). Kept apart from every chat,
// memory and search: only the Bot's owner reads a case or its answer.
import { createHash } from 'node:crypto'

import { db } from '@/lib/db'
import { isDuplicateKey } from '@/mexerica/duplicate-key'

export const MAX_INTERVIEWS = 50
/** Past this, a case still marked as running was left behind by a server that stopped. */
export const INTERVIEW_STALE_MS = 150_000

export type InterviewCase = { title: string; prompt: string; watch: string }
export type InterviewFailure = 'unsupported' | 'offline' | 'sign_in' | 'timeout' | 'no_answer'
export type InterviewDoc = InterviewCase & {
  /** The id the app gave the request, so the same request never runs twice. */
  _id: string
  sessionId: string
  /** The Bot's owner. */
  userId: string
  teamId: string
  status: 'running' | 'answered' | 'failed' | 'cancelled'
  /** Which instructions answered; a change to them leaves the verdict behind. */
  instructionsHash: string
  answer?: string
  failure?: InterviewFailure
  verdict?: 'passed' | 'improve'
  note?: string
  createdAt: Date
}

export const interviews = () => db().collection<InterviewDoc>('mexerica_bot_interviews')

export const instructionsHash = (instructions: string | undefined) =>
  createHash('sha256')
    .update(instructions ?? '')
    .digest('hex')

let indexes: Promise<unknown> | undefined

function ready() {
  indexes ??= Promise.all([
    interviews().createIndex(
      { sessionId: 1 },
      {
        name: 'mexerica_bot_interviews_one_running',
        unique: true,
        partialFilterExpression: { status: 'running' },
      },
    ),
    interviews().createIndex(
      { sessionId: 1, createdAt: -1 },
      { name: 'mexerica_bot_interviews_bot' },
    ),
    interviews().createIndex({ userId: 1 }, { name: 'mexerica_bot_interviews_owner' }),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

const releaseStale = (sessionId: string) =>
  interviews().updateMany(
    {
      sessionId,
      status: 'running',
      createdAt: { $lt: new Date(Date.now() - INTERVIEW_STALE_MS) },
    },
    { $set: { status: 'failed', failure: 'timeout' } },
  )

/** The new row, the one this same request already made, or nothing while another case runs. */
export async function openInterview(
  row: Omit<InterviewDoc, 'status' | 'createdAt'>,
): Promise<{ row: InterviewDoc; created: boolean } | null> {
  await ready()
  await releaseStale(row.sessionId)
  const opened: InterviewDoc = { ...row, status: 'running', createdAt: new Date() }

  try {
    await interviews().insertOne(opened)
  } catch (error) {
    if (!isDuplicateKey(error)) throw error
    const before = await readInterview(row, row._id)

    return before && { row: before, created: false }
  }
  const old = await interviews()
    .find({ sessionId: row.sessionId }, { projection: { _id: 1 } })
    .sort({ createdAt: -1 })
    .skip(MAX_INTERVIEWS)
    .toArray()

  if (old.length > 0) await interviews().deleteMany({ _id: { $in: old.map(({ _id }) => _id) } })

  return { row: opened, created: true }
}

type Owned = { sessionId: string; userId: string }

const owned = ({ sessionId, userId }: Owned) => ({ sessionId, userId })

export async function listInterviews(bot: Owned): Promise<InterviewDoc[]> {
  await releaseStale(bot.sessionId)

  return interviews().find(owned(bot)).sort({ createdAt: -1 }).toArray()
}

export const readInterview = (bot: Owned, id: string) =>
  interviews().findOne({ _id: id, ...owned(bot) })

/** Ends a case that still runs. One already ended, cancelled or deleted stays as it is. */
export const endInterview = (
  bot: Owned,
  id: string,
  end: Pick<InterviewDoc, 'status' | 'answer' | 'failure'>,
) =>
  interviews().findOneAndUpdate(
    { _id: id, ...owned(bot), status: 'running' },
    { $set: end },
    { returnDocument: 'after' },
  )

/** Only a whole answer can be judged. */
export const judgeInterview = (
  bot: Owned,
  id: string,
  { verdict, note }: { verdict: 'passed' | 'improve'; note?: string },
) =>
  interviews().findOneAndUpdate(
    { _id: id, ...owned(bot), status: 'answered' },
    note ? { $set: { verdict, note } } : { $set: { verdict }, $unset: { note: '' } },
    { returnDocument: 'after' },
  )
