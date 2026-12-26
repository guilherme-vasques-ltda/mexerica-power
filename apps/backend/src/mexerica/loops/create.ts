import { createHash } from 'node:crypto'
import { MongoServerError } from 'mongodb'

import { scheduleCheck } from './checks'
import { OPEN_STATUSES } from './policy'
import { loops } from './store'

import type { LoopRequest } from './policy'
import type { Loop } from './store'

export function followUpKey(request: LoopRequest) {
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
          ...(request.mergeUrl ? [request.mergeUrl] : []),
        ])

  return createHash('sha256').update(key).digest('hex')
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
