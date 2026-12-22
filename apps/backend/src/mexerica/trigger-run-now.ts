// Mexerica (MEP-1780): the owner's "Run now". One press is one run: the press carries an id, and the
// first request to claim it on the Trigger runs it, whichever replica each one reached.
import { agentTriggers } from '@/lib/agent/trigger-db'
import { AppError } from '@/lib/errors'

import type { AgentTrigger } from '@/lib/agent/trigger-db'

/** Presses remembered per Trigger: enough for a retry after a lost answer, and never a growing row. */
const REMEMBERED = 20
const REQUEST_ID = /^[\w-]{8,64}$/

/** The press a request belongs to; absent from callers that predate it, which run as before. */
export function parseRunRequestId(value: unknown): string | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'string' || !REQUEST_ID.test(value))
    throw new AppError(
      400,
      'invalid_request',
      'requestId must be 8 to 64 letters, digits, "-" or "_"',
    )

  return value
}

/** Whether this request is the first of its press. */
export async function claimRunNow(_id: AgentTrigger['_id'], requestId: string): Promise<boolean> {
  const { modifiedCount } = await agentTriggers().updateOne(
    { _id, runNowRequests: { $ne: requestId } },
    { $push: { runNowRequests: { $each: [requestId], $slice: -REMEMBERED } } },
  )

  return modifiedCount > 0
}

/** The run was refused before it started: the same press may be tried again. */
export async function releaseRunNow(_id: AgentTrigger['_id'], requestId: string): Promise<void> {
  await agentTriggers().updateOne({ _id }, { $pull: { runNowRequests: requestId } })
}
