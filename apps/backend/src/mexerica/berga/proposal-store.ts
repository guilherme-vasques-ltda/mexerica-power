import { db } from '@/lib/db'

import type { ThreadActor } from '@/lib/agent/thread-bridge'

export type Scope = Pick<ThreadActor, 'teamId' | 'userId'>
export type Action =
  | { kind: 'bot'; name: string; role: string; avatar?: string; summary?: string }
  | { kind: 'handoff'; botId: string; title: string; prompt: string }
export type Receipt = { sessionId?: string; requestId?: string }
export type Proposal = Scope & {
  _id: string
  locale: string
  originSessionId: string
  originChannelId?: string
  turnKey?: string
  ownerEvent?: string
  automatic?: boolean
  action: Action
  name: string
  newBotId: string
  createdAt: Date
  expiresAt: Date
  decision?: 'accept' | 'decline'
  leaseUntil?: Date
  result?: Receipt
}

export const proposals = () => db().collection<Proposal>('mexerica_berga_proposals')

export async function setupBergaProposals() {
  await proposals().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
  await proposals().createIndex({ teamId: 1, userId: 1, createdAt: -1 })
}
