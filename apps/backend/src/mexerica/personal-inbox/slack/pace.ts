// Slack counts its limits by method, workspace and app, whatever the token: the waits it asks for
// are kept that way, in the database, so every process and every account of a workspace honours them.
import { MongoServerError } from 'mongodb'

import { db } from '@/lib/db'

import type { Collection } from 'mongodb'

/** The sweep reads one page a minute of each method, for each workspace. */
export const INTERVAL_MS = 60_000
const KEPT_MS = 24 * 60 * 60_000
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

/** Until when this workspace must leave the method alone; undefined when it may be called. */
export async function waitOf(workspaceId: string, method: string, now: number) {
  const row = await slackPace().findOne({ _id: keyOf(workspaceId, method) })
  const until = row?.waitUntil?.getTime()

  return until !== undefined && until > now ? until : undefined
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

/** Takes the sweep's turn for one workspace and method, if it is free. */
export async function claimTurn(workspaceId: string, method: string, now: number) {
  const free = { $not: { $gt: new Date(now) } }

  try {
    await slackPace().updateOne(
      { _id: keyOf(workspaceId, method), waitUntil: free, sweepAt: free, personUntil: free },
      { $set: { sweepAt: new Date(now + INTERVAL_MS), expiresAt: expiry(now) } },
      { upsert: true },
    )

    return true
  } catch (error) {
    // The row is there and not free.
    if (error instanceof MongoServerError && error.code === 11_000) return false
    throw error
  }
}
