import { db } from '@/lib/db'

import type { ConnectionEffect } from './connection-policy'
import type { ObjectId } from 'mongodb'

export type ActionLog = {
  teamId: string
  connectionId: ObjectId
  ownerUserId: string
  botId: string
  toolkit: string
  action: string
  effects: ConnectionEffect[] | null
  outcome: 'started' | 'denied' | 'succeeded' | 'failed'
  at: Date
}

export const actionLog = () => db().collection<ActionLog>('mexerica_composio_action_log')
export const actionRate = () =>
  db().collection<{ _id: string; count: number; expiresAt: Date }>('mexerica_composio_action_rate')

let logIndexes: Promise<unknown> | undefined

export function logReady() {
  logIndexes ??= Promise.all([
    actionLog().createIndex({ teamId: 1, connectionId: 1, at: -1 }),
    actionRate().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 }),
    actionLog().createIndex({ at: 1 }, { expireAfterSeconds: 180 * 24 * 60 * 60 }),
  ]).catch((error: unknown) => {
    logIndexes = undefined
    throw error
  })

  return logIndexes
}
