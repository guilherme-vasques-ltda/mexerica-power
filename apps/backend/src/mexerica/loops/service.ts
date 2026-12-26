// Loops (MEP-994): schedule, list and settle the checks a Bot scheduled on itself, as the Bot (its
// own conversation only) or as the person who owns it.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { withoutHiddenSessions } from '@/lib/identity/token-team-scope'
import { logEvent } from '@/lib/observability'
import { parseScheduledGate } from '@/mexerica/scheduled-gate'

import { insertCheck, followUpKey } from './create'
import { mergeTarget } from './merge'
import { endLoop, scheduleCheck, withdrawCheck } from './checks'
import {
  LoopRequestError,
  MAX_LOOPS_PER_BOT,
  MAX_LOOPS_PER_PERSON,
  MIN_INTERVAL_MS,
  nextCheckAt,
  OPEN_STATUSES,
  planLoop,
} from './policy'
import { loops } from './store'
import { parseVerdictRecord } from './verdict'
import { recordLoopVerdictWith } from './verdict-write'

import type { LoopRequest, LoopStatus } from './policy'
import type { Loop } from './store'

const BATCH = 200

export type LoopOwner = { userId: string; teamId: string }
/** A Bot acts only on its own conversation's loops. */
export type LoopScope = LoopOwner & { sessionId?: string }

export type Outcome = 'done' | 'gave_up' | 'cancelled'

const END_STATUS: Record<Outcome, LoopStatus> = {
  done: 'resolved',
  gave_up: 'exhausted',
  cancelled: 'cancelled',
}

export async function scheduleLoop(
  input: LoopOwner & {
    sessionId: string
    requestedBy: string
    agentCaller?: boolean
    locale?: string
    request: LoopRequest
  },
  now = new Date(),
): Promise<Loop> {
  const plan = (() => {
    try {
      return planLoop(input.request, now)
    } catch (error) {
      if (error instanceof LoopRequestError)
        throw new AppError(400, 'invalid_request', error.message)
      throw error
    }
  })()
  const open = { status: { $in: [...OPEN_STATUSES] } }
  const [forBot, forPerson] = await Promise.all([
    loops().countDocuments({ sessionId: input.sessionId, ...open }),
    loops().countDocuments({ userId: input.userId, ...open }),
  ])

  if (forBot >= MAX_LOOPS_PER_BOT)
    throw new AppError(
      409,
      'loop_limit',
      `This conversation already has ${String(MAX_LOOPS_PER_BOT)} open loops; settle one first`,
    )
  if (forPerson >= MAX_LOOPS_PER_PERSON)
    throw new AppError(
      409,
      'loop_limit',
      `This person already has ${String(MAX_LOOPS_PER_PERSON)} open loops; settle one first`,
    )
  const scheduledGate =
    input.request.scheduledGate !== undefined
      ? parseScheduledGate(
          input.request.scheduledGate,
          { userId: input.requestedBy, ...(input.agentCaller ? { agentCaller: true } : {}) },
          input.userId,
        )
      : undefined
  const loop: Loop = {
    _id: new ObjectId(),
    userId: input.userId,
    teamId: input.teamId,
    sessionId: input.sessionId,
    requestedBy: input.requestedBy,
    ...(input.agentCaller ? { followUpKey: followUpKey(input.request) } : {}),
    ...(input.request.mergeUrl ? { merge: await mergeTarget(input, input.request.mergeUrl) } : {}),
    reason: plan.reason,
    check: plan.check,
    status: 'active',
    maxChecks: plan.maxChecks,
    checks: 0,
    ...(scheduledGate ? { scheduledGate } : {}),
    deadlineAt: plan.deadlineAt,
    nextCheckAt: plan.firstCheckAt,
    wakes: [],
    tokens: 0,
    createdAt: now,
    updatedAt: now,
  }

  const prior = await insertCheck(loop, now)

  if (prior) return prior
  logEvent('info', 'mexerica.loop.scheduled', {
    loop_id: loop._id.toHexString(),
    team_id: loop.teamId,
  })

  return (await loops().findOne({ _id: loop._id })) ?? loop
}

function scopeFilter(scope: LoopScope) {
  return {
    userId: scope.userId,
    teamId: scope.teamId,
    ...withoutHiddenSessions(),
    ...(scope.sessionId ? { sessionId: scope.sessionId } : {}),
  }
}

export async function getLoop(scope: LoopScope, id: string): Promise<Loop> {
  const found = ObjectId.isValid(id)
    ? await loops().findOne({ _id: new ObjectId(id), ...scopeFilter(scope) })
    : null

  if (!found) throw new AppError(404, 'not_found', 'Loop not found')

  return found
}

/** Open loops, then those that ended in the last week, newest first. */
export async function listLoops(scope: LoopScope, now = new Date()): Promise<Loop[]> {
  return loops()
    .find({
      ...scopeFilter(scope),
      $or: [
        { status: { $in: [...OPEN_STATUSES] } },
        { endedAt: { $gte: new Date(now.getTime() - 7 * 86_400_000) } },
      ],
    })
    .sort({ createdAt: -1 })
    .limit(BATCH)
    .toArray()
}

/** Records an intermediate structured `## Verdict` / `## Veredito` snapshot on an open loop. */
export const recordLoopVerdict = (
  scope: LoopScope,
  id: string,
  report: string,
  now = new Date(),
): Promise<Loop> => recordLoopVerdictWith(() => getLoop(scope, id), report, now)

/** Ends a loop for good. Settling one that already ended with the same outcome changes nothing. */
export async function settleLoop(
  scope: LoopScope,
  id: string,
  outcome: Outcome,
  note: string | undefined,
  now = new Date(),
  expectedUpdatedAt?: Date,
): Promise<Loop> {
  const status = END_STATUS[outcome]

  for (let attempt = 0; attempt < 2; attempt++) {
    const existing = await getLoop(scope, id)

    if (!OPEN_STATUSES.includes(existing.status)) {
      if (existing.status === status && !expectedUpdatedAt) return existing
      throw new AppError(409, 'loop_ended', `The loop already ended: ${existing.status}`)
    }
    if (expectedUpdatedAt && existing.updatedAt.getTime() !== expectedUpdatedAt.getTime()) {
      throw new AppError(409, 'loop_conflict', 'The loop changed. Retry.')
    }
    const verdict = note
      ? (parseVerdictRecord(note, existing.verdict, now) ?? undefined)
      : undefined
    const ended = await endLoop(
      existing,
      status,
      note?.trim() || outcome,
      now,
      undefined,
      verdict,
      existing.updatedAt,
    )

    if (ended) {
      await withdrawCheck(ended, now)
      logEvent('info', 'mexerica.loop.ended', { loop_id: id, status })

      return ended
    }
    if (expectedUpdatedAt) throw loopConflict()
  }

  throw loopConflict()
}

const loopConflict = () => new AppError(409, 'loop_conflict', 'The loop changed. Retry.')
const updatedFilter = (expected?: Date) => (expected ? { updatedAt: expected } : {})

function checkExpected(existing: Loop, expected?: Date): void {
  if (expected && existing.updatedAt.getTime() !== expected.getTime()) throw loopConflict()
}

export async function pauseLoop(
  owner: LoopOwner,
  id: string,
  now = new Date(),
  expectedUpdatedAt?: Date,
): Promise<Loop> {
  const existing = await getLoop(owner, id)

  if (existing.status === 'paused') return existing
  if (existing.status !== 'active')
    throw new AppError(409, 'loop_ended', `The loop already ended: ${existing.status}`)
  checkExpected(existing, expectedUpdatedAt)
  const paused = await loops().findOneAndUpdate(
    { _id: existing._id, status: 'active', ...updatedFilter(expectedUpdatedAt) },
    { $set: { status: 'paused', updatedAt: now } },
    { returnDocument: 'after' },
  )

  if (!paused && expectedUpdatedAt) throw loopConflict()
  if (paused) await withdrawCheck(paused, now)

  return getLoop(owner, id)
}

/** Picks up where it stopped: the next check after the wait the loop had reached. */
export async function resumeLoop(
  owner: LoopOwner,
  id: string,
  now = new Date(),
  expectedUpdatedAt?: Date,
): Promise<Loop> {
  const existing = await getLoop(owner, id)

  if (existing.status === 'active') return existing
  if (existing.status !== 'paused')
    throw new AppError(409, 'loop_ended', `The loop already ended: ${existing.status}`)
  checkExpected(existing, expectedUpdatedAt)
  const next = nextCheckAt(existing, now)

  if (!next) {
    const ended = await endLoop(
      existing,
      'exhausted',
      'deadline reached while paused',
      now,
      ['paused'],
      undefined,
      expectedUpdatedAt,
    )

    if (!ended && expectedUpdatedAt) throw loopConflict()

    return getLoop(owner, id)
  }
  const resumed = await loops().findOneAndUpdate(
    { _id: existing._id, status: 'paused', ...updatedFilter(expectedUpdatedAt) },
    {
      $set: {
        status: 'active',
        updatedAt: now,
        ...(existing.reminderId
          ? {}
          : { nextCheckAt: new Date(Math.max(next.getTime(), now.getTime() + MIN_INTERVAL_MS)) }),
      },
    },
    { returnDocument: 'after' },
  )

  if (!resumed && expectedUpdatedAt) throw loopConflict()
  if (resumed && !resumed.reminderId) await scheduleCheck(resumed, now)

  return getLoop(owner, id)
}

export const removeLoop = (
  owner: LoopOwner,
  id: string,
  now = new Date(),
  expectedUpdatedAt?: Date,
) => settleLoop(owner, id, 'cancelled', 'removed by its owner', now, expectedUpdatedAt)
