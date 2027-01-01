// What is left to read back, shared by a whole workspace: one cursor for each channel and followed
// thread, and the accounts waiting for it. Ids and times only.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { Collection, ObjectId } from 'mongodb'

export type SweepRow = {
  _id: ObjectId
  workspaceId: string
  channelId: string
  /** Empty for the channel's history. */
  threadTs: string
  /** What is left to read, as Slack timestamps. */
  oldest: string
  latest: string
  /** Once reading began, a later interval gets a target of its own: the cursor is not moved back. */
  started: boolean
  pages: number
  failures: number
  /** The accounts whose interval this is part of. */
  need: string[]
  /** Accounts whose token could not read it. */
  skip?: string[]
  sweptAt: Date
  /** A page to try again is left alone until then. */
  after?: Date
}

export const slackSweeps = (): Collection<SweepRow> =>
  db().collection<SweepRow>('mexerica_inbox_slack_sweeps')

let indexes: Promise<unknown> | null = null

export function sweepsReady(): Promise<unknown> {
  indexes ??= Promise.all([
    slackSweeps().createIndex(
      { workspaceId: 1, channelId: 1, threadTs: 1 },
      { unique: true, partialFilterExpression: { started: false } },
    ),
    slackSweeps().createIndex({ workspaceId: 1, threadTs: 1, sweptAt: 1 }),
    slackSweeps().createIndex({ need: 1 }),
  ]).catch((error: unknown) => {
    indexes = null
    throw error
  })

  return indexes
}

export type Wanted = Pick<SweepRow, 'channelId' | 'threadTs' | 'oldest' | 'latest'>

export async function want(workspaceId: string, accountId: string, wanted: Wanted[]) {
  const write = ({ channelId, threadTs, oldest, latest }: Wanted) =>
    slackSweeps().updateOne(
      { workspaceId, channelId, threadTs, started: false },
      {
        $min: { oldest },
        $max: { latest },
        $addToSet: { need: accountId },
        $setOnInsert: { pages: 0, failures: 0, sweptAt: new Date(0) },
      },
      { upsert: true },
    )

  for (const each of wanted) {
    await write(each).catch((error: unknown) => {
      // Another account of the workspace made it first.
      if (!(error instanceof MongoServerError && error.code === 11_000)) throw error

      return write(each)
    })
  }
}

/** These accounts no longer wait for anything; a target nobody waits for goes. */
export async function unwant(accountIds: string[]) {
  if (accountIds.length === 0) return
  await slackSweeps().updateMany(
    { need: { $in: accountIds } },
    { $pull: { need: { $in: accountIds } } },
  )
  await slackSweeps().deleteMany({ need: { $size: 0 } })
}
