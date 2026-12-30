import { db } from '@/lib/db'

import type { PersonQuestion } from './person-question'
import type { TaskAction, TaskStatus } from './rules'
import type { Filter, ObjectId } from 'mongodb'

export type Binding = { userId: ObjectId; joinedAt: Date }
export type Participant = Binding & { revokedAt?: Date; seenVersion: number }
export type Event = {
  type: 'create' | TaskAction | 'participant_unavailable'
  at: Date
  by: 'sender' | 'assignee' | 'system'
}
export type Receipt = {
  by: 'sender' | 'assignee'
  key: string
  digest: string
  revision: number
}
export type SharedTask = {
  _id: ObjectId
  teamId: ObjectId
  sender: Participant
  assignee: Participant
  title: string
  description: string
  status: TaskStatus
  revision: number
  updatedAt: Date
  closedAt?: Date
  history: Event[]
  receipts: Receipt[]
  question?: PersonQuestion
}

export const sharedTasks = () => db().collection<SharedTask>('mexerica_shared_human_tasks')

const closedBeforeRetention = {
  $lte: [
    { $ifNull: ['$closedAt', '$updatedAt'] },
    { $dateSubtract: { startDate: '$$NOW', unit: 'day', amount: 90 } },
  ],
}

export const expiredSharedTasks: Filter<SharedTask> = {
  status: { $in: ['done', 'cancelled'] },
  $expr: closedBeforeRetention,
}

export const retainedSharedTasks: Filter<SharedTask> = { $nor: [expiredSharedTasks] }

export async function ensureSharedTaskIndexes() {
  await sharedTasks().createIndexes([
    { key: { teamId: 1, 'sender.userId': 1, updatedAt: -1 } },
    { key: { teamId: 1, 'assignee.userId': 1, updatedAt: -1 } },
    { key: { 'sender.userId': 1 } },
    { key: { 'assignee.userId': 1 } },
    { key: { status: 1 } },
  ])
}
