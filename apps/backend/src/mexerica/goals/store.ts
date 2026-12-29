import { db } from '@/lib/db'

import type { GoalDirection, GoalSource } from './policy'
import type { ObjectId } from 'mongodb'

export type GoalOwner = { userId: string; teamId: string }
export type GoalStatus = 'active' | 'paused' | 'closed' | 'expired'
export type GoalReading = {
  at: Date
  value: number | null
  target: number
  direction: GoalDirection
  by?: string
}
export type Goal = GoalOwner & {
  _id: ObjectId
  sessionId: string
  title: string
  source: GoalSource
  direction: GoalDirection
  target: number
  timeZone: string
  deadlineAt: Date
  cadenceMinutes: 60 | 1440
  status: GoalStatus
  revision: number
  createdAt: Date
  nextCheckAt: Date | null
  history: GoalReading[]
  lastGood: GoalReading | null
  deadlineVerified?: boolean
}

export const goals = () => db().collection<Goal>('mexerica_goals')

export async function setupGoalIndexes() {
  await goals().createIndex({ userId: 1, teamId: 1, createdAt: -1 })
  await goals().createIndex({ status: 1, nextCheckAt: 1 })
}
