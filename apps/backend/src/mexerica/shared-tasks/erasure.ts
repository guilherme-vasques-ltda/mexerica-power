import { ObjectId } from 'mongodb'

import { db, withTransaction } from '@/lib/db'

import { expiredSharedTasks, sharedTasks } from './collection'
import { SHARED_TASKS_COLLECTION } from './privacy'

import type { TeamDataEntry } from '../team-data/registry'

export const SHARED_TASK_DATA: TeamDataEntry = {
  collection: SHARED_TASKS_COLLECTION,
  holds: 'Human shared tasks with participant read marks, history and operation receipts',
  exported: false,
  why: 'Only the two participants can read a shared task',
  sweep: () => sharedTasks().deleteMany(expiredSharedTasks),
  eraseTeam: (id) => sharedTasks().deleteMany({ teamId: new ObjectId(id) }),
  eraseAccount: async (id) => {
    const userId = new ObjectId(id)

    await withTransaction(async (session) => {
      await db()
        .collection<{ _id: ObjectId; sharedTaskFence?: ObjectId }>('users')
        .updateOne({ _id: userId }, { $set: { sharedTaskFence: new ObjectId() } }, { session })
      await sharedTasks().deleteMany(
        { $or: [{ 'sender.userId': userId }, { 'assignee.userId': userId }] },
        { session },
      )
    })
  },
}
