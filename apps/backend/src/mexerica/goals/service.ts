import { ObjectId } from 'mongodb'

import { config } from '@/config'
import { agentConversations } from '@/lib/agent/db/shared'
import { AppError } from '@/lib/errors'
import { getTeamMembership } from '@/lib/identity'

import { personalTasksEnabled } from '../personal-tasks/availability'
import { createPersonalTasksService, mongoPersonalTasks } from '../personal-tasks/store'

import {
  GOAL_CAPACITY,
  GOAL_DAYS,
  GOAL_HISTORY,
  MIN_CHECK_GAP,
  overdueCount,
  remaining,
} from './policy'
import { goals } from './store'

import type { Goal, GoalOwner, GoalReading } from './store'

const DAY_MS = 86_400_000
const MAX_SCHEDULE_DELAY = 2 * MIN_CHECK_GAP
const personalTasks = () =>
  createPersonalTasksService(mongoPersonalTasks, config.auth.jwtSecret ?? '')
const ownerOf = ({ teamId, userId }: GoalOwner) => ({ teamId, userId })
const missing = () => new AppError(404, 'not_found', 'Goal not found')

export function goalView(goal: Goal) {
  const { _id, userId: _userId, teamId: _teamId, ...data } = goal
  const distance =
    goal.lastGood?.value == null
      ? null
      : remaining(goal.target, goal.direction, goal.lastGood.value)
  const recent = goal.history.slice(-3)
  const stagnant =
    goal.status === 'active' &&
    distance !== null &&
    distance > 0 &&
    recent.length === 3 &&
    recent.every(
      (reading) =>
        reading.target === goal.target &&
        reading.direction === goal.direction &&
        reading.value === goal.lastGood?.value,
    )

  return {
    ...data,
    id: _id.toHexString(),
    remaining: distance,
    stagnant,
  }
}

export async function goalAccess(owner: GoalOwner) {
  return Boolean(await getTeamMembership(owner.userId, owner.teamId))
}

async function ownRoom(owner: GoalOwner, sessionId: string) {
  return Boolean(
    await agentConversations().findOne(
      { ...ownerOf(owner), sessionId, kind: { $ne: 'channel' }, archivedAt: { $exists: false } },
      { projection: { _id: 1 } },
    ),
  )
}

async function snapshot(owner: GoalOwner) {
  if (!personalTasksEnabled(owner) || !(await goalAccess(owner))) return null

  return personalTasks().snapshot({ ...owner, server: config.auth.publicBaseUrl })
}

export async function sourcesForGoal(owner: GoalOwner) {
  const data = await snapshot(owner)

  return data ? [{ id: 'inbox' }, ...data.lists.map(({ id, name }) => ({ id, name }))] : []
}

function nextCheck(goal: Pick<Goal, 'source' | 'cadenceMinutes' | 'deadlineAt'>, now: Date) {
  if (goal.source.kind === 'manual') return goal.deadlineAt

  return new Date(
    Math.min(goal.deadlineAt.getTime(), now.getTime() + goal.cadenceMinutes * MIN_CHECK_GAP),
  )
}

async function readAutomatic(goal: Goal, now: Date) {
  if (goal.source.kind === 'manual') return null
  const data = await snapshot(ownerOf(goal)).catch(() => null)

  return data ? overdueCount(data, goal.source.listId, now, goal.timeZone) : null
}

export type NewGoal = Pick<
  Goal,
  | 'sessionId'
  | 'title'
  | 'source'
  | 'direction'
  | 'target'
  | 'cadenceMinutes'
  | 'timeZone'
  | 'deadlineAt'
>

export async function createGoal(owner: GoalOwner, data: NewGoal, now: Date) {
  const ms = data.deadlineAt.getTime() - now.getTime()

  if (ms < MIN_CHECK_GAP || ms > GOAL_DAYS * DAY_MS)
    throw new AppError(400, 'goal_deadline', 'Choose a deadline within the next 30 days')
  if (!(await ownRoom(owner, data.sessionId))) throw missing()
  if ((await goals().countDocuments(ownerOf(owner))) >= GOAL_CAPACITY)
    throw new AppError(409, 'goals_limit', 'Keep up to 20 goals at a time')

  const draft: Goal = {
    ...ownerOf(owner),
    ...data,
    _id: new ObjectId(),
    revision: 1,
    status: 'active',
    createdAt: now,
    nextCheckAt: nextCheck(data, now),
    history: [],
    lastGood: null,
  }

  if (data.source.kind === 'overdue') {
    const value = await readAutomatic(draft, now)

    if (value === null)
      throw new AppError(
        400,
        'goal_source',
        'This list cannot be read. Choose an available source.',
      )
    const first = { value, at: now, target: draft.target, direction: draft.direction }

    draft.lastGood = first
    draft.history.push(first)
  }
  await goals().insertOne(draft)

  return draft
}

export async function findGoal(owner: GoalOwner, id: string) {
  if (!ObjectId.isValid(id)) throw missing()
  const goal = await goals().findOne({ ...ownerOf(owner), _id: new ObjectId(id) })

  if (!goal) throw missing()

  return goal
}

async function observe(goal: Goal, reading: GoalReading, expired: boolean) {
  const failed = reading.value === null
  const now = reading.at
  const update = await goals().findOneAndUpdate(
    { ...ownerOf(goal), _id: goal._id, status: 'active', revision: goal.revision },
    {
      $set: {
        ...(failed ? {} : { lastGood: reading }),
        nextCheckAt: expired || failed ? null : nextCheck(goal, now),
        ...(expired
          ? { status: 'expired' as const, deadlineVerified: !failed }
          : failed
            ? { status: 'paused' as const }
            : {}),
      },
      $push: { history: { $each: [reading], $slice: -GOAL_HISTORY } },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (update) return update
  const saved = await findGoal(goal, goal._id.toHexString())

  if (
    reading.by &&
    (saved.revision !== goal.revision + 1 ||
      saved.history.at(-1)?.value !== reading.value ||
      saved.history.at(-1)?.by !== reading.by)
  )
    throw new AppError(409, 'conflict', 'This goal changed. Reload and try again.')

  return saved
}

/** One compare-and-swap per observed revision, even when a sweep and a manual check coincide. */
export async function checkGoal(goal: Goal, now: Date, manual?: number) {
  if (goal.status !== 'active') return goal
  const expired = now >= goal.deadlineAt
  const last = goal.history.at(-1)

  if (
    !expired &&
    last &&
    now.getTime() - last.at.getTime() < MIN_CHECK_GAP &&
    (goal.source.kind !== 'manual' || manual === undefined || Object.is(last.value, manual))
  )
    return goal
  if (!(await goalAccess(goal)) || !(await ownRoom(goal, goal.sessionId))) {
    return observe(
      goal,
      { at: now, target: goal.target, direction: goal.direction, value: null },
      expired,
    )
  }
  if (!expired && goal.source.kind === 'manual' && manual === undefined) return goal
  const value =
    expired &&
    (goal.source.kind === 'manual' ||
      now.getTime() - goal.deadlineAt.getTime() > MAX_SCHEDULE_DELAY)
      ? null
      : goal.source.kind === 'manual'
        ? (manual ?? null)
        : await readAutomatic(goal, now)

  return observe(
    goal,
    {
      at: now,
      value,
      target: goal.target,
      direction: goal.direction,
      ...(value !== null && goal.source.kind === 'manual' ? { by: goal.userId } : {}),
    },
    expired,
  )
}

export async function changeGoal(
  goal: Goal,
  revision: number,
  change: { target?: number; status?: 'paused' | 'active' | 'closed' },
  now: Date,
) {
  if (goal.status === 'closed' || goal.status === 'expired' || now >= goal.deadlineAt)
    throw new AppError(409, 'goal_ended', 'This goal already ended')
  const status = change.status ?? goal.status
  const result = await goals().findOneAndUpdate(
    { ...ownerOf(goal), _id: goal._id, revision },
    {
      $set: {
        ...(change.target === undefined ? {} : { target: change.target }),
        status,
        nextCheckAt: status === 'active' ? nextCheck(goal, now) : null,
      },
      $inc: { revision: 1 },
    },
    { returnDocument: 'after' },
  )

  if (!result) throw new AppError(409, 'conflict', 'This goal changed. Reload and try again.')

  return result
}

export async function sweepGoals(now: Date) {
  const due = await goals()
    .find({
      status: 'active',
      nextCheckAt: { $ne: null, $lte: now },
    })
    .sort({ nextCheckAt: 1 })
    .limit(30)
    .toArray()

  for (const goal of due) await checkGoal(goal, now)
  await goals().updateMany(
    { status: 'paused', deadlineAt: { $lte: now } },
    {
      $set: { status: 'expired', deadlineVerified: false, nextCheckAt: null },
      $inc: { revision: 1 },
    },
  )
}
