import { createHash } from 'node:crypto'

import { agentConversations } from '@/lib/agent/db/shared'
import { db } from '@/lib/db'

import { day } from './contract'

import type { Scope } from './contract'

type ReadRow = Scope & {
  _id: string
  expiresAt: Date
  at?: Date
  planOffer?: { proposalId: string; targets: { id: string; project: string }[] }
  negotiations?: number
  planRuntime?: string
}
type ConversationRead = { pluginReadAt?: Date }

export const pluginReads = () => db().collection<ReadRow>('mexerica_coding_reads')

const digest = ({ teamId, userId }: Scope, ...keys: string[]) =>
  createHash('sha256')
    .update(JSON.stringify([teamId, userId, ...keys]))
    .digest('hex')

const conversationsIn = ({ teamId, userId }: Scope) => ({
  userId,
  ...(teamId ? { teamId } : { $or: [{ teamId }, { teamId: { $exists: false } }] }),
})

export const rememberConversationRead = (scope: Scope, sessionId: string, at: Date) =>
  agentConversations().updateOne(
    { ...conversationsIn(scope), sessionId, ownerTypedAt: { $not: { $gt: at } } },
    { $max: { pluginReadAt: at } },
  )

export async function markRead({ teamId, userId }: Scope, turnKey: string, sessions: string[]) {
  const scope = { teamId, userId }
  const at = new Date()
  const ids = [digest(scope, turnKey), ...sessions.map((id) => digest(scope, 'session', id))]

  await Promise.all([
    // The conversation may outlive the turn, including when a workflow waits for approval.
    agentConversations().updateMany(
      {
        ...conversationsIn(scope),
        sessionId: { $in: sessions },
        ownerTypedAt: { $not: { $gt: at } },
      },
      { $max: { pluginReadAt: at } },
    ),
    // Older backends can still read the temporary session marks during a rolling update.
    ...ids.map((_id) =>
      pluginReads().updateOne(
        { _id },
        { $set: scope, $max: { at, expiresAt: new Date(at.getTime() + 7 * day) } },
        { upsert: true },
      ),
    ),
  ])
}

export async function sessionReadAt({ teamId, userId }: Scope, sessionId: string) {
  const scope = { teamId, userId }
  const [conversation, legacy] = await Promise.all([
    agentConversations().findOne<ConversationRead>(
      { ...conversationsIn(scope), sessionId },
      { projection: { pluginReadAt: 1 } },
    ),
    pluginReads().findOne(
      { ...scope, _id: digest(scope, 'session', sessionId) },
      { projection: { at: 1 } },
    ),
  ])
  const saved = conversation?.pluginReadAt
  const last = legacy?.at

  if (last && (!saved || saved < last)) {
    await rememberConversationRead(scope, sessionId, last)

    return last
  }

  return saved
}

export async function readInTurn({ teamId, userId }: Scope, turnKey: string) {
  return Boolean(
    await pluginReads().findOne(
      { teamId, userId, _id: digest({ teamId, userId }, turnKey) },
      { projection: { _id: 1 } },
    ),
  )
}
