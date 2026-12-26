import { createHash } from 'node:crypto'
import { MongoServerError } from 'mongodb'

import { AppError } from '@/lib/errors'

import { scheduleCheck } from './checks'
import { LoopRequestError, OPEN_STATUSES, planLoop } from './policy'
import { loops } from './store'

import type { LoopRequest } from './policy'
import type { Loop } from './store'

export function requestedPlan(request: LoopRequest, now: Date) {
  try {
    return planLoop(request, now)
  } catch (error) {
    if (error instanceof LoopRequestError) throw new AppError(400, 'invalid_request', error.message)
    throw error
  }
}

export function followUpKey(request: LoopRequest, requestId?: string) {
  const key =
    request.mergeUrl && request.at === undefined && request.inMinutes === undefined
      ? request.mergeUrl
      : JSON.stringify([
          request.reason.trim(),
          request.check.trim(),
          request.at,
          request.inMinutes,
          request.deadlineHours,
          request.maxChecks,
          ...(requestId && !request.at && request.inMinutes !== undefined ? [requestId] : []),
          ...(request.mergeUrl ? [request.mergeUrl] : []),
        ])

  return createHash('sha256').update(key).digest('hex')
}

export async function existingDelay(
  input: Pick<Loop, 'sessionId' | 'teamId' | 'userId' | 'requestedBy'> & {
    request: LoopRequest
    requestId?: string
    agentCaller?: boolean
  },
) {
  const { sessionId, teamId, userId, requestedBy, request, requestId } = input

  if (!input.agentCaller || !requestId || request.at || request.inMinutes === undefined) return
  const prior = await loops().findOne({
    sessionId,
    teamId,
    userId,
    requestedBy,
    followUpKey: followUpKey(request, requestId),
  })

  if (prior && !OPEN_STATUSES.includes(prior.status))
    throw new AppError(409, 'loop_ended', 'This follow-up already ended.')

  return prior
}

export async function insertCheck(loop: Loop, now: Date) {
  try {
    await loops().insertOne(loop)
  } catch (error) {
    if (loop.followUpKey && error instanceof MongoServerError && error.code === 11000) {
      const { sessionId, teamId, userId, requestedBy, followUpKey } = loop
      const prior = await loops().findOne({
        sessionId,
        teamId,
        userId,
        requestedBy,
        followUpKey,
        status: { $in: [...OPEN_STATUSES] },
      })

      if (prior) return prior
    }
    throw error
  }
  try {
    await scheduleCheck(loop, now)
  } catch (error) {
    await loops().deleteOne({ _id: loop._id })
    throw error
  }
}
