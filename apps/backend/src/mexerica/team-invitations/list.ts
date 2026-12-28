// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { ObjectId } from 'mongodb'

import { AppError } from '@/lib/errors'
import { teamInvitations } from '@/models'

import type { TeamInvitation } from '@/models'
import type { Filter } from 'mongodb'

const PAGE = 200

export const pending = { acceptedAt: { $exists: false }, rejectedAt: { $exists: false } }

// The default query keeps the history contract for older clients.
export async function invitationPage(
  scope: { inviteeEmail: string } | { teamId: ObjectId },
  query: Record<string, string>,
) {
  const onlyPending = query.pending === 'true'
  const filter: Filter<TeamInvitation> = { ...scope, ...(onlyPending ? pending : {}) }

  if (onlyPending && query.cursor) {
    const [time, id, extra] = query.cursor.split('.')
    const date = new Date(Number(time))

    if (
      !time ||
      !id ||
      extra !== undefined ||
      !ObjectId.isValid(id) ||
      !Number.isFinite(date.getTime())
    )
      throw new AppError(400, 'invalid_cursor', 'Invalid invitation cursor')
    filter.$or = [{ invitedAt: { $lt: date } }, { invitedAt: date, _id: { $lt: new ObjectId(id) } }]
  }
  const rows = await teamInvitations()
    .find(filter)
    .sort({ invitedAt: -1, _id: -1 })
    .limit(onlyPending ? PAGE + 1 : PAGE)
    .toArray()
  const invitations = rows.slice(0, PAGE)
  const last = invitations.at(-1)
  const nextCursor =
    onlyPending && rows.length > PAGE && last
      ? `${last.invitedAt.getTime()}.${last._id.toHexString()}`
      : undefined

  return { invitations, nextCursor }
}
