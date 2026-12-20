import { AsyncLocalStorage } from 'node:async_hooks'

import { logError, logEvent } from '@/lib/observability'

import { withDistributedSlackCardLock } from './slack-decision-lock'

import type { SlackCardLeaseGuard } from './slack-decision-lock'
import type { ClientSession } from 'mongodb'

export { collectUniqueSlackCardTargets } from './slack-decision-blocks'
export { isTransientSlackUpdateError } from './slack-decision-errors'

const cardQueues = new Map<string, Promise<unknown>>()
const cardProgress = new Map<string, { closed: boolean; maxRevision: number }>()
const heldLocksStore = new AsyncLocalStorage<ReadonlyMap<string, SlackCardLeaseGuard>>()
const MAX_CARD_PROGRESS_ENTRIES = 2000

export type ResolvedSlackBot = { botToken: string; nuphosTeamId: string }
export type CardLockOptions = {
  leaseMs?: number
  renewIntervalMs?: number
  waitBudgetMs?: number
  owner?: string
}

export const slackCardKey = (ref: { workspaceId: string; channel: string; ts: string }) =>
  `${ref.workspaceId}:${ref.channel}:${ref.ts}`
export const slackSessionLockKey = (sessionId: string) => `sess:${sessionId}`
export const slackRequestLockKey = (sessionId: string, requestId: string) =>
  `req:${sessionId}:${requestId}`
export const getHeldRequestLease = (sessionId: string, requestId: string) =>
  heldLocksStore.getStore()?.get(slackRequestLockKey(sessionId, requestId))

export async function runSerializedForCard<T>(
  key: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
): Promise<T> {
  const existing = heldLocksStore.getStore()?.get(key)

  if (existing) return fn(existing)
  const previous = cardQueues.get(key) ?? Promise.resolve()
  let release: (() => void) | undefined
  const current = new Promise<number>((resolve) => {
    release = () => {
      resolve(0)
    }
  })
  const tail = previous.then(() => current)

  cardQueues.set(key, tail)
  await previous
  try {
    return await withDistributedSlackCardLock(
      key,
      (lease) => {
        const nextHeld = new Map(heldLocksStore.getStore())

        nextHeld.set(key, lease)

        return heldLocksStore.run(nextHeld, () => fn(lease))
      },
      options,
    )
  } finally {
    release?.()
    if (cardQueues.get(key) === tail) cardQueues.delete(key)
  }
}

export const runSerializedForSession = <T>(
  sessionId: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
) => runSerializedForCard(slackSessionLockKey(sessionId), fn, options)

export const runSerializedForRequest = <T>(
  sessionId: string,
  requestId: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
) => runSerializedForCard(slackRequestLockKey(sessionId, requestId), fn, options)

export function combineLeaseGuards(leases: readonly SlackCardLeaseGuard[]): SlackCardLeaseGuard {
  const primary = leases.at(-1)

  return {
    lockKey: primary?.lockKey,
    owner: primary?.owner,
    signal: AbortSignal.any(leases.map((lease) => lease.signal)),
    isLost: () => leases.some((lease) => lease.isLost()),
    verifyLease: async () => {
      for (const lease of leases) {
        if (!(await lease.verifyLease())) return false
      }

      return true
    },
    assertOwnedInSession: async (session?: ClientSession) => {
      for (const lease of leases) await lease.assertOwnedInSession(session)
    },
  }
}

async function runLockChain<T>(
  keys: readonly string[],
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
  held: readonly SlackCardLeaseGuard[] = [],
): Promise<T> {
  const [head, ...rest] = keys

  if (!head) return fn(combineLeaseGuards(held))

  return runSerializedForCard(
    head,
    (lease) => runLockChain(rest, fn, options, [...held, lease]),
    options,
  )
}

export const runSerializedForSessionAndRequest = <T>(
  sessionId: string,
  requestId: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
) =>
  runLockChain(
    [slackSessionLockKey(sessionId), slackRequestLockKey(sessionId, requestId)],
    fn,
    options,
  )

export const runSerializedForRequestAndCard = <T>(
  sessionId: string,
  requestId: string,
  cardKey: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options?: CardLockOptions,
) =>
  !sessionId || !requestId
    ? runSerializedForCard(cardKey, fn, options)
    : runLockChain(
        [slackSessionLockKey(sessionId), slackRequestLockKey(sessionId, requestId), cardKey],
        fn,
        options,
      )

export { isSlackCardLockError, withDistributedSlackCardLock } from './slack-decision-lock'
export type { SlackCardLeaseGuard } from './slack-decision-lock'

export function canApplyOpenCardUpdate(
  key: string,
  revision: number,
  options?: { liveOpenVerified?: boolean },
): boolean {
  const state = cardProgress.get(key)

  if (!state) return true
  if (state.closed) {
    if (!options?.liveOpenVerified) return false
    cardProgress.delete(key)

    return true
  }

  return revision >= state.maxRevision
}

export function noteCardProgress(key: string, next: { closed?: boolean; revision?: number }): void {
  if (!cardProgress.has(key) && cardProgress.size >= MAX_CARD_PROGRESS_ENTRIES) {
    const oldest = cardProgress.keys().next().value

    if (oldest !== undefined) cardProgress.delete(oldest)
  }
  const prev = cardProgress.get(key) ?? { closed: false, maxRevision: -1 }

  cardProgress.set(key, {
    closed: next.closed ?? prev.closed,
    maxRevision: Math.max(prev.maxRevision, next.revision ?? -1),
  })
}

export const resetCardProgress = (key: string) => {
  cardProgress.delete(key)
}
