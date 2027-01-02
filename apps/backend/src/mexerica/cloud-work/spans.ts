// mexerica_cloud_work_spans: each time a cloud computer was on, from before it was started until it
// was seen stopped. An open one has a deadline the provider enforces too, and counts up to it, so
// hours and spending are taken before they are used and a limit holds with this server away.
// Every start and renewal passes one gate document first, so two at once never both fit.
import { randomUUID } from 'node:crypto'

import { db, withTransaction } from '@/lib/db'

import type { ClientSession, Collection } from 'mongodb'

export const CLOUD_WORK_SPANS = 'mexerica_cloud_work_spans'

export type CloudWorkSpan = {
  _id: string
  cloudMachineId: string
  teamId: string
  userId: string
  microsPerHour: number
  from: Date
  /** The provider stops the machine by then. */
  until: Date
  /** The provider has not been told of `until` yet, so it may stop the machine earlier. */
  untold?: true
  /** Set once the computer joined; before that it may still be starting. */
  readyAt?: Date
  /** When it was seen stopped; none while it may be on. */
  to?: Date
  /** Only while there is no `to`, for the index that keeps one open span per computer. */
  open?: true
}

export type SpanLimits = {
  /** Seconds the team may use this month. */
  teamSeconds: number
  maxRunning: number
  microsPerHour: number
  /** What every team together may spend in a day, in millionths of a dollar. */
  dailyMicros: number
}

export type SpanRefusal = 'no_hours' | 'busy' | 'server_limit'
export type SpanAnswer = { until: Date } | { refused: SpanRefusal }

/** How long a computer is granted at a time, and the least worth starting for. */
export const LEASE_SEC = 30 * 60
export const LEAST_LEASE_SEC = 10 * 60

const GATE = 'gate'

export const cloudWorkSpans = (): Collection<CloudWorkSpan> =>
  db().collection<CloudWorkSpan>(CLOUD_WORK_SPANS)

let indexed: Promise<unknown> | undefined

export function ensureSpanIndexes(): Promise<unknown> {
  indexed ??= Promise.all([
    cloudWorkSpans().createIndex({ teamId: 1, from: 1 }),
    cloudWorkSpans().createIndex({ from: 1 }),
    cloudWorkSpans().createIndex(
      { cloudMachineId: 1 },
      { unique: true, partialFilterExpression: { open: true } },
    ),
  ]).catch((error: unknown) => {
    indexed = undefined
    throw error
  })

  return indexed
}

export const monthStart = (now: Date) => new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth()))
export const dayStart = (now: Date) => new Date(now.toISOString().slice(0, 10))

/** Seconds of the span after `start`; an open one counts to its deadline. */
export const secondsSince = ({ from, until, to }: CloudWorkSpan, start: Date) =>
  Math.max(0, ((to ?? until).getTime() - Math.max(from.getTime(), start.getTime())) / 1_000)

export const totalSeconds = (rows: CloudWorkSpan[], start: Date) =>
  rows.reduce((sum, row) => sum + secondsSince(row, start), 0)

export const totalMicros = (rows: CloudWorkSpan[], start: Date) =>
  rows.reduce((sum, row) => sum + (secondsSince(row, start) * row.microsPerHour) / 3_600, 0)

/** Every span that ran after `start`, for one team or for all. */
export const spansSince = (start: Date, teamId?: string, session?: ClientSession) =>
  cloudWorkSpans()
    .find(
      {
        ...(teamId ? { teamId } : {}),
        $or: [{ to: { $gt: start } }, { to: { $exists: false }, from: { $exists: true } }],
      },
      session ? { session } : {},
    )
    .toArray()

/** Every span of one machine that ran after `start`. */
export const spansOf = (cloudMachineId: string, start: Date) =>
  cloudWorkSpans()
    .find({ cloudMachineId, $or: [{ to: { $gt: start } }, { to: { $exists: false } }] })
    .toArray()

/** Seconds that still fit both limits, with this machine's own open span counted only to now. */
async function room(
  machineId: string,
  teamId: string,
  limits: SpanLimits,
  now: Date,
  session?: ClientSession,
) {
  const month = monthStart(now)
  const day = dayStart(now)
  const all = await spansSince(month < day ? month : day, undefined, session)
  const rows = all.map((row) =>
    row.cloudMachineId === machineId && !row.to ? { ...row, until: now } : row,
  )
  const team = rows.filter((row) => row.teamId === teamId)
  const dailyLeft = limits.dailyMicros - totalMicros(rows, day)

  return {
    running: team.filter((row) => !row.to && row.cloudMachineId !== machineId).length,
    teamLeft: limits.teamSeconds - totalSeconds(team, month),
    serverLeft: (dailyLeft * 3_600) / limits.microsPerHour,
  }
}

/** What the team could start with now, read without taking anything. */
export async function startRoom(
  teamId: string,
  limits: SpanLimits,
  now: Date,
): Promise<{ secondsLeft: number; refused?: SpanRefusal }> {
  const left = await room('', teamId, limits, now)
  const refused = refusal(left, limits)

  return { secondsLeft: Math.max(0, left.teamLeft), ...(refused ? { refused } : {}) }
}

function refusal(
  { running, teamLeft, serverLeft }: Awaited<ReturnType<typeof room>>,
  { maxRunning }: SpanLimits,
): SpanRefusal | undefined {
  if (teamLeft < LEAST_LEASE_SEC) return 'no_hours'
  if (serverLeft < LEAST_LEASE_SEC) return 'server_limit'

  return running >= maxRunning ? 'busy' : undefined
}

async function grant(
  machineId: string,
  teamId: string,
  limits: SpanLimits,
  now: Date,
  session: ClientSession,
): Promise<SpanAnswer> {
  await db()
    .collection<{ _id: string; rev: number }>(CLOUD_WORK_SPANS)
    .updateOne({ _id: GATE }, { $inc: { rev: 1 } }, { upsert: true, session })
  const left = await room(machineId, teamId, limits, now, session)
  const refused = refusal(left, limits)

  if (refused) return { refused }
  const seconds = Math.floor(Math.min(LEASE_SEC, left.teamLeft, left.serverLeft))

  return { until: new Date(now.getTime() + seconds * 1_000) }
}

export type SpanOwner = { cloudMachineId: string; teamId: string; userId: string }

async function decided(body: (session: ClientSession) => Promise<SpanAnswer>): Promise<SpanAnswer> {
  await ensureSpanIndexes()
  let answer: SpanAnswer = { refused: 'busy' }

  await withTransaction(async (session) => {
    answer = await body(session)
  })

  return answer
}

/** Takes the time before the computer starts; `null` when it is already on or starting. */
export async function openSpan(
  owner: SpanOwner,
  limits: SpanLimits,
  now: Date,
): Promise<CloudWorkSpan | { refused: SpanRefusal } | null> {
  let taken = false
  let span: CloudWorkSpan | undefined
  const answer = await decided(async (session) => {
    const { cloudMachineId, teamId } = owner
    const granted = await grant(cloudMachineId, teamId, limits, now, session)

    taken = Boolean(
      await cloudWorkSpans().findOne({ cloudMachineId, to: { $exists: false } }, { session }),
    )
    span = undefined
    if (!taken && 'until' in granted) {
      span = {
        _id: randomUUID(),
        ...owner,
        microsPerHour: limits.microsPerHour,
        from: now,
        until: granted.until,
        open: true,
      }
      await cloudWorkSpans().insertOne(span, { session })
    }

    return granted
  })

  if (taken) return null

  return span ?? ('refused' in answer ? answer : null)
}

/** Moves the deadline of a computer still at work; a refusal leaves the one it has. */
export const renewSpan = (
  span: CloudWorkSpan,
  limits: SpanLimits,
  now: Date,
): Promise<SpanAnswer> =>
  decided(async (session) => {
    const granted = await grant(span.cloudMachineId, span.teamId, limits, now, session)

    if (!('refused' in granted))
      await cloudWorkSpans().updateOne(
        { _id: span._id, to: { $exists: false } },
        { $max: { until: granted.until }, $set: { untold: true } },
        { session },
      )

    return granted
  })

/** The provider keeps the machine on until `until` now. */
export async function markSpanTold(spanId: string, until: Date): Promise<void> {
  await cloudWorkSpans().updateOne({ _id: spanId, until }, { $unset: { untold: '' } })
}

export const openSpans = () =>
  cloudWorkSpans()
    .find({ cloudMachineId: { $exists: true }, to: { $exists: false } })
    .toArray()

export const openSpanOf = (cloudMachineId: string) =>
  cloudWorkSpans().findOne({ cloudMachineId, to: { $exists: false } })

/** The last time the machine was on and, later or the same, the last start, which may have failed. */
export async function lastSpans(cloudMachineId: string) {
  const last = (ready: object) =>
    cloudWorkSpans().findOne(
      { cloudMachineId, to: { $exists: true }, ...ready },
      { sort: { to: -1, from: -1 } },
    )
  const [on, tried] = await Promise.all([last({ readyAt: { $exists: true } }), last({})])

  return { on, tried }
}

export async function markSpanReady(spanId: string, now: Date): Promise<void> {
  await cloudWorkSpans().updateOne(
    { _id: spanId, to: { $exists: false }, readyAt: { $exists: false } },
    { $set: { readyAt: now } },
  )
}

/** Ends the count once the machine is seen stopped; never later than its deadline. */
export async function closeSpan(spanId: string, now: Date): Promise<void> {
  await close({ _id: spanId }, now)
}

/** Ends whatever a machine that is gone for good still counts. */
export async function closeSpansOf(cloudMachineId: string, now: Date): Promise<void> {
  await close({ cloudMachineId }, now)
}

async function close(which: { _id: string } | { cloudMachineId: string }, now: Date) {
  await cloudWorkSpans().updateOne({ ...which, to: { $exists: false } }, [
    { $set: { to: { $min: [now, '$until'] } } },
    { $unset: 'open' },
  ])
}
