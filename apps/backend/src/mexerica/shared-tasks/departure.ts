import { sharedTasks } from './collection'
import { openStatuses } from './rules'

import type { Binding } from './collection'
import type { ClientSession, ObjectId } from 'mongodb'

export async function revokeSharedTaskMembership(
  teamId: ObjectId,
  binding: Binding,
  at: Date,
  session: ClientSession,
) {
  for (const side of ['sender', 'assignee'] as const) {
    const scope = {
      teamId,
      [`${side}.userId`]: binding.userId,
      [`${side}.joinedAt`]: binding.joinedAt,
      [`${side}.revokedAt`]: { $exists: false },
    }

    await sharedTasks().updateMany(
      { ...scope, status: { $in: [...openStatuses] } },
      {
        $set: { [`${side}.revokedAt`]: at, status: 'cancelled', updatedAt: at },
        $currentDate: { closedAt: true },
        $inc: { revision: 1 },
        $push: { history: { type: 'participant_unavailable', by: 'system', at } },
      },
      { session },
    )
    await sharedTasks().updateMany(
      { ...scope, status: { $nin: [...openStatuses] } },
      { $set: { [`${side}.revokedAt`]: at } },
      { session },
    )
  }
}
