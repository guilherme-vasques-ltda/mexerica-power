import { createHash } from 'node:crypto'

import { isBotAvatar } from '@/lib/agent/bot-avatars'
import { db } from '@/lib/db'

import type { ThreadActor } from '@/lib/agent/thread-bridge'

export const MAX_BOT_PROPOSALS_PER_TURN = 4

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

const turnLocks = new Map<string, Promise<void>>()

export async function withTurnLock<T>(key: string, fn: () => Promise<T>): Promise<T> {
  const prev = turnLocks.get(key) ?? Promise.resolve()
  let release!: () => void
  const next = new Promise<void>((resolve) => {
    release = resolve
  })
  const tail = prev.then(() => next)

  turnLocks.set(key, tail)
  await prev
  try {
    return await fn()
  } finally {
    release()
    if (turnLocks.get(key) === tail) turnLocks.delete(key)
  }
}

export function sanitizeAction(action: Action): Action {
  if (action.kind !== 'bot' || action.avatar === undefined || isBotAvatar(action.avatar))
    return action
  const { avatar: _ignored, ...rest } = action

  return rest
}

export function proposalIdFor(
  scope: Scope,
  sessionId: string,
  key: string | [string, string],
  action: Action,
  name: string,
): string {
  const parts =
    action.kind === 'bot'
      ? [scope.teamId, scope.userId, sessionId, key, action.kind, name.trim().toLowerCase()]
      : [scope.teamId, scope.userId, sessionId, key, action.kind]

  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
