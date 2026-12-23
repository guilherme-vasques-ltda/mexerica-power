// A person's confirmed deletions of their own archived Bots (MEP-1606). The row is written in the
// same transaction that takes the Bot's conversation away, so what is left to erase is always
// known, and it stays as the mark that keeps a late turn from bringing the Bot back.
import { db } from '@/lib/db'

import type { AgentConversation } from '@/lib/agent/db/shared'

/** Why a deletion is still open: something it needs did not answer. */
export type BotDeletionWait = 'computer' | 'storage' | 'whatsapp' | 'retry'

export type BotDeletionHome = NonNullable<AgentConversation['archiveHomePendingEpochs']>[number] & {
  sessionId: string
}

export type BotDeletion = {
  /** The Bot's sessionId: a Bot is deleted once. */
  _id: string
  teamId: string
  userId: string
  /** Shown while the person may still look at the result; removed with the last recheck. */
  name?: string
  /** The Bot, its owner's 1:1 chats with it and its topics. */
  sessionIds: string[]
  state: 'running' | 'done'
  waiting?: BotDeletionWait
  /** What was really deleted, added in the transaction that removes each file's record. */
  freedBytes: number
  freedFiles: number
  /** Agent folders kept by the runtimes these conversations ran on. */
  homes: BotDeletionHome[]
  leaseId?: string
  leaseUntil?: Date
  createdAt: Date
  updatedAt: Date
  finishedAt?: Date
  /** Set once everything was erased a second time, after any late write had landed. */
  recheckedAt?: Date
  /** When a finished deletion is looked at again. */
  recheckAt?: Date
}

export const botDeletions = () => db().collection<BotDeletion>('mexerica_bot_deletions')

let indexes: Promise<unknown> | undefined

export function ensureBotDeletionIndexes(): Promise<unknown> {
  indexes ??= Promise.all([
    botDeletions().createIndex({ sessionIds: 1 }),
    botDeletions().createIndex({ teamId: 1, userId: 1, createdAt: -1 }),
    botDeletions().createIndex({ state: 1, updatedAt: 1 }),
    botDeletions().createIndex(
      { recheckAt: 1 },
      { partialFilterExpression: { recheckAt: { $exists: true } } },
    ),
  ]).catch((error: unknown) => {
    indexes = undefined
    throw error
  })

  return indexes
}

/** Whether this conversation went with a deleted Bot, so nothing may start it again. */
export const wasDeletedWithBot = async (sessionId: string) =>
  Boolean(await botDeletions().findOne({ sessionIds: sessionId }, { projection: { _id: 1 } }))
