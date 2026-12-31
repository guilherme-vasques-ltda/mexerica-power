// Slack counts its limits by method, workspace and app, whatever the token: the waits it asks for
// are kept that way, in the database, so every process and every account of a workspace honours them.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

/** The sweep reads one page a minute of each method, for each workspace. */
export const INTERVAL_MS = 60_000
const KEPT_MS = 24 * 60 * 60_000
/** A sweep kept from reading this long gets the next turn, ahead of the people. */
const STARVED_MS = 5 * 60_000
/** How long a person is asked to wait then: the sweep takes the turn within it. */
const YIELD_MS = 15_000
/** What a person reads too: the sweep gives way. */
const SHARED = new Set(['conversations.history', 'conversations.replies'])

type PaceRow = {
  /** Workspace and method. */
  _id: string
  /** Slack asked everyone to wait until then. */
  waitUntil?: Date
  /** When the sweep may take its next turn. */
  sweepAt?: Date
  /** Someone with a screen open was refused: the sweep leaves the next turn to them. */
  personUntil?: Date
  /** Since when the sweep has been asking for a turn without getting one, and its last try. */
  waitingSince?: Date
  askedAt?: Date
  expiresAt: Date
}

export const slackPace = (): Collection<PaceRow> =>
  db().collection<PaceRow>('mexerica_inbox_slack_pace')

let index: Promise<unknown> | null = null

export function paceReady(): Promise<unknown> {
  index ??= slackPace()
    .createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
    .catch((error: unknown) => {
      index = null
      throw error
    })

  return index
}

const keyOf = (workspaceId: string, method: string) => `${workspaceId}:${method}`
const expiry = (now: number) => new Date(now + KEPT_MS)

const starved = (now: number) => ({
  waitingSince: new Date(now - STARVED_MS),
  // A sweep that stopped asking is not waiting any more.
  askedAt: new Date(now - INTERVAL_MS),
})

/** Until when this workspace must leave the method alone; undefined when it may be called. */
export async function waitOf(workspaceId: string, method: string, person: boolean, now: number) {
  const row = await slackPace().findOne({ _id: keyOf(workspaceId, method) })
  const until = row?.waitUntil?.getTime()

  if (until !== undefined && until > now) return until
  const { waitingSince, askedAt } = starved(now)
  const sweepFirst =
    person && row?.waitingSince && row.waitingSince <= waitingSince && row.askedAt! > askedAt

  return sweepFirst ? now + YIELD_MS : undefined
}

type Times = Partial<Pick<PaceRow, 'waitUntil' | 'sweepAt' | 'personUntil'>>

async function raise(id: string, fields: Times, now: number) {
  const write = () =>
    slackPace().updateOne(
      { _id: id },
      { $max: { ...fields, expiresAt: expiry(now) } },
      { upsert: true },
    )

  await write().catch((error: unknown) => {
    if (!(error instanceof MongoServerError && error.code === 11_000)) throw error

    return write()
  })
}

/** A person is about to read: the sweep's turn is taken. */
export async function personReads(workspaceId: string, method: string, now: number) {
  if (!SHARED.has(method)) return
  await raise(keyOf(workspaceId, method), { sweepAt: new Date(now + INTERVAL_MS) }, now)
}

export async function slackAskedToWait(
  workspaceId: string,
  method: string,
  until: number,
  person: boolean,
  now: number,
) {
  await raise(
    keyOf(workspaceId, method),
    {
      waitUntil: new Date(until),
      ...(person && SHARED.has(method) && { personUntil: new Date(until + INTERVAL_MS) }),
    },
    now,
  )
}

/** Takes the sweep's turn for one workspace and method, if it is free or long overdue. */
export async function claimTurn(workspaceId: string, method: string, now: number) {
  const id = keyOf(workspaceId, method)
  const free = { $not: { $gt: new Date(now) } }
  const { waitingSince, askedAt } = starved(now)

  try {
    await slackPace().updateOne(
      {
        _id: id,
        waitUntil: free,
        $or: [
          { sweepAt: free, personUntil: free },
          { waitingSince: { $lte: waitingSince }, askedAt: { $gt: askedAt } },
        ],
      },
      {
        $set: { sweepAt: new Date(now + INTERVAL_MS), expiresAt: expiry(now) },
        $unset: { waitingSince: '', askedAt: '' },
      },
      { upsert: true },
    )

    return true
  } catch (error) {
    // The row is there and not free.
    if (!(error instanceof MongoServerError && error.code === 11_000)) throw error
    await slackPace().updateOne({ _id: id }, [
      {
        $set: {
          waitingSince: {
            $cond: [{ $gt: ['$askedAt', askedAt] }, '$waitingSince', new Date(now)],
          },
          askedAt: new Date(now),
        },
      },
    ])

    return false
  }
}
