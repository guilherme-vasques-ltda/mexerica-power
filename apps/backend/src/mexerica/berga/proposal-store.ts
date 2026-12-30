import { createHash } from 'node:crypto'

import { isBotAvatar } from '@/lib/agent/bot-avatars'
import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'

import type { ThreadActor } from '@/lib/agent/thread-bridge'
import type { LoopStatus } from '@/mexerica/loops/policy'
import type { Loop } from '@/mexerica/loops/store'

export const MAX_BOT_PROPOSALS_PER_TURN = 4

export type LoopControlOperation = 'pause' | 'resume' | 'cancel'

export type LoopControlSummary = {
  reason: string
  status: LoopStatus
  checks: number
  maxChecks: number
  nextCheckAt: string | null
  deadlineAt: string
}

export type Scope = Pick<ThreadActor, 'teamId' | 'userId'>
import type { RequestSource } from './request-source'

export type Action =
  | { kind: 'bot'; name: string; role: string; avatar?: string; summary?: string }
  | { kind: 'handoff'; botId: string; title: string; prompt: string }
  | {
      kind: 'loop_control'
      operation: LoopControlOperation
      loopId: string
      targetDigest: string
      summary: LoopControlSummary
    }
export type Receipt = { sessionId?: string; requestId?: string }
export type Proposal = Scope & {
  _id: string
  locale: string
  originSessionId: string
  originChannelId?: string
  turnKey?: string
  ownerEvent?: string
  requestSource?: RequestSource
  /** The owner's stop points the proposing turn was under, for the job a handoff opens. */
  stopPoints?: string[]
  automatic?: boolean
  action: Action
  name: string
  newBotId: string
  createdAt: Date
  expiresAt: Date
  decision?: 'accept' | 'decline' | 'draft'
  leaseUntil?: Date
  result?: Receipt
}

export const proposals = () => db().collection<Proposal>('mexerica_berga_proposals')

export async function setupBergaProposals() {
  await proposals().createIndex({ expiresAt: 1 }, { expireAfterSeconds: 0 })
  await proposals().createIndex({ teamId: 1, userId: 1, createdAt: -1 })
}

export async function assertBotProposalAllowed(
  filter: { teamId: string; userId: string; originSessionId: string },
  _id: string,
  turnKey: string,
) {
  if (await proposals().findOne({ _id, ...filter })) return
  const turnCount = await proposals().countDocuments({
    ...filter,
    turnKey,
    'action.kind': 'bot',
  })

  if (turnCount >= MAX_BOT_PROPOSALS_PER_TURN) {
    throw new AppError(
      409,
      'berga_proposal_limit',
      `You can propose at most ${String(MAX_BOT_PROPOSALS_PER_TURN)} Bots per turn.`,
    )
  }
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

export function actionDetails(action: Action) {
  if (action.kind === 'handoff') {
    return { botId: action.botId, role: [action.title, action.prompt].join('\n\n') }
  }
  if (action.kind === 'loop_control') {
    return { operation: action.operation, loopId: action.loopId, summary: action.summary }
  }

  return {
    role: action.role,
    ...(action.avatar ? { avatar: action.avatar } : {}),
    ...(action.summary ? { summary: action.summary } : {}),
  }
}

export function card(proposal: Proposal) {
  const { action } = proposal

  return {
    id: proposal._id,
    kind: action.kind,
    name: proposal.name,
    originSessionId: proposal.originSessionId,
    ...(proposal.originChannelId ? { originChannelId: proposal.originChannelId } : {}),
    ...actionDetails(action),
    createdAt: proposal.createdAt.toISOString(),
  }
}

export function sanitizeAction(action: Action): Action {
  if (action.kind !== 'bot') return action
  const { avatar, summary, ...rest } = action

  return {
    ...rest,
    ...(avatar !== undefined && isBotAvatar(avatar) ? { avatar } : {}),
    ...(summary !== undefined ? { summary } : {}),
  }
}

export function loopTargetDigest(
  loop: Pick<
    Loop,
    | '_id'
    | 'status'
    | 'reason'
    | 'check'
    | 'checks'
    | 'maxChecks'
    | 'nextCheckAt'
    | 'deadlineAt'
    | 'updatedAt'
  >,
): string {
  return createHash('sha256')
    .update(
      JSON.stringify([
        loop._id.toHexString(),
        loop.status,
        loop.reason,
        loop.check,
        loop.checks,
        loop.maxChecks,
        loop.nextCheckAt?.toISOString() ?? null,
        loop.deadlineAt.toISOString(),
        loop.updatedAt.toISOString(),
      ]),
    )
    .digest('hex')
}

export function loopSummary(loop: Loop): LoopControlSummary {
  return {
    reason: loop.reason,
    status: loop.status,
    checks: loop.checks,
    maxChecks: loop.maxChecks,
    nextCheckAt: loop.status === 'active' ? (loop.nextCheckAt?.toISOString() ?? null) : null,
    deadlineAt: loop.deadlineAt.toISOString(),
  }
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
      : action.kind === 'loop_control'
        ? [scope.teamId, scope.userId, sessionId, key, action.kind, action.operation, action.loopId]
        : [scope.teamId, scope.userId, sessionId, key, action.kind]

  return createHash('sha256').update(JSON.stringify(parts)).digest('hex')
}
