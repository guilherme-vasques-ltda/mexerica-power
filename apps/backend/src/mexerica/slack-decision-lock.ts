import { randomInt, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError, logEvent } from '@/lib/observability'

import {
  isTransientMongoError,
  isTransientTransactionError,
  toReconcileDbError,
} from './slack-decision-errors'

import type { ClientSession } from 'mongodb'

type Doc = Record<string, unknown>
type LockDoc = { _id: string; owner: string; until: Date }
type LockCollection = {
  updateOne: (filter: Doc, update: Doc, options?: Doc) => Promise<unknown>
  deleteOne: (filter: Doc) => Promise<unknown>
  createIndex?: (k: Record<string, 1 | -1>, o?: { expireAfterSeconds?: number }) => Promise<unknown>
}

export type SlackCardLeaseGuard = {
  lockKey?: string
  owner?: string
  signal: AbortSignal
  isLost: () => boolean
  verifyLease: () => Promise<boolean>
  assertOwnedInSession: (session?: ClientSession) => Promise<void>
}

const LOCK_LEASE_MS = 15_000
const LOCK_RENEW_INTERVAL_MS = 5_000
const LOCK_WAIT_BUDGET_MS = 20_000
const LOCK_INITIAL_BACKOFF_MS = 25
const LOCK_MAX_BACKOFF_MS = 200

const cardLocks = () => db().collection<LockDoc>('mexerica_slack_decision_card_locks')

const isDuplicateKeyError = (error: unknown): boolean =>
  typeof error === 'object' && error !== null && (error as { code?: unknown }).code === 11000

const sleep = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

const indexedDbs = new WeakMap<object, Promise<unknown>>()

function resolveLockCollection(): { col: LockCollection; canIndex: boolean } | null {
  try {
    const col = cardLocks() as unknown as LockCollection & Record<string, unknown>
    const isRealMongo = Object.prototype.hasOwnProperty.call(col, 's')
    const isLockTestDouble =
      Object.prototype.hasOwnProperty.call(col, 'updateOne') &&
      Object.prototype.hasOwnProperty.call(col, 'deleteOne')

    if (!isRealMongo && !isLockTestDouble) return null

    return {
      col,
      canIndex: isRealMongo || Object.prototype.hasOwnProperty.call(col, 'createIndex'),
    }
  } catch {
    return null
  }
}

function ensureLockIndex(col: LockCollection, canIndex: boolean): Promise<unknown> {
  if (!canIndex || !col.createIndex) return Promise.resolve()
  const dbRef = (col as { db?: unknown }).db
  const cacheKey = dbRef && typeof dbRef === 'object' ? dbRef : col
  let pending = indexedDbs.get(cacheKey)

  if (!pending) {
    pending = col.createIndex({ until: 1 }, { expireAfterSeconds: 0 }).catch((error: unknown) => {
      indexedDbs.delete(cacheKey)
      throw isTransientMongoError(error)
        ? toReconcileDbError('Transient DB error indexing Slack decision card locks', error)
        : error
    })
    indexedDbs.set(cacheKey, pending)
  }

  return pending
}

async function acquireCardLock(
  col: LockCollection,
  key: string,
  owner: string,
  leaseMs: number,
  waitBudgetMs: number,
): Promise<Date | null> {
  const deadline = Date.now() + waitBudgetMs
  let delayMs = LOCK_INITIAL_BACKOFF_MS
  let attempt = 0

  while (attempt === 0 || Date.now() < deadline) {
    attempt += 1
    const now = new Date()
    const until = new Date(now.getTime() + leaseMs)

    try {
      // A live lock held by another owner misses the filter; upsert then hits E11000 on _id.
      await col.updateOne(
        { _id: key, $or: [{ until: { $lte: now } }, { owner }] },
        { $set: { owner, until } },
        { upsert: true },
      )

      return until
    } catch (error) {
      if (isTransientMongoError(error)) {
        throw toReconcileDbError(`Transient DB error acquiring Slack card lock (${key})`, error)
      }
      if (!isDuplicateKeyError(error)) throw error
      const remaining = deadline - Date.now()

      if (remaining <= 0) return null
      const jitter = randomInt(0, 15)

      await sleep(Math.min(delayMs + jitter, remaining))
      delayMs = Math.min(delayMs * 2, LOCK_MAX_BACKOFF_MS)
    }
  }

  return null
}

function createNoopLeaseGuard(): SlackCardLeaseGuard {
  const controller = new AbortController()

  return {
    signal: controller.signal,
    isLost: () => false,
    verifyLease: () => Promise.resolve(true),
    assertOwnedInSession: () => Promise.resolve(),
  }
}

export function isSlackCardLockError(error: unknown): boolean {
  return (
    error instanceof AppError &&
    (error.code === 'slack_card_lock_timeout' || error.code === 'slack_card_lock_lost')
  )
}

/** Serializes Slack decision card updates across replicas via a MongoDB lease document. */
export async function withDistributedSlackCardLock<T>(
  key: string,
  fn: (lease: SlackCardLeaseGuard) => Promise<T>,
  options: {
    leaseMs?: number
    renewIntervalMs?: number
    waitBudgetMs?: number
    owner?: string
  } = {},
): Promise<T> {
  const resolved = resolveLockCollection()

  if (!resolved) return fn(createNoopLeaseGuard())
  const { col, canIndex } = resolved

  await ensureLockIndex(col, canIndex)
  const leaseMs = options.leaseMs ?? LOCK_LEASE_MS
  const renewIntervalMs = options.renewIntervalMs ?? LOCK_RENEW_INTERVAL_MS
  const waitBudgetMs = options.waitBudgetMs ?? LOCK_WAIT_BUDGET_MS
  const owner = options.owner ?? randomUUID()
  const initialUntil = await acquireCardLock(col, key, owner, leaseMs, waitBudgetMs)

  if (!initialUntil) {
    throw new AppError(
      503,
      'slack_card_lock_timeout',
      `Timed out waiting for Slack decision card lock (${key})`,
    )
  }

  let lost = false
  let leaseUntilMs = initialUntil.getTime()
  const controller = new AbortController()
  let expiryTimer: ReturnType<typeof setTimeout> | undefined
  const clearExpiry = () => {
    if (expiryTimer !== undefined) {
      clearTimeout(expiryTimer)
      expiryTimer = undefined
    }
  }
  const markLost = () => {
    if (lost) return
    lost = true
    clearInterval(renewTimer)
    clearExpiry()
    controller.abort(
      new AppError(409, 'slack_card_lock_lost', `Lost Slack decision card lock (${key})`),
    )
  }
  const scheduleExpiry = (untilMs: number) => {
    clearExpiry()
    expiryTimer = setTimeout(
      () => {
        if (Date.now() >= leaseUntilMs) markLost()
      },
      Math.max(0, untilMs - Date.now()),
    )
    if (typeof expiryTimer === 'object' && 'unref' in expiryTimer) expiryTimer.unref()
  }
  const advanceLeaseUntil = (nextMs: number) => {
    if (lost || nextMs <= leaseUntilMs) return
    leaseUntilMs = nextMs
    scheduleExpiry(leaseUntilMs)
  }
  const isAbortedOrLost = () => lost || controller.signal.aborted
  const isLeaseExpiredOrLost = () => isAbortedOrLost() || Date.now() >= leaseUntilMs

  const extendOwnership = async (
    eventOnError: string,
    session?: ClientSession,
  ): Promise<boolean> => {
    if (isLeaseExpiredOrLost()) {
      markLost()

      return false
    }
    try {
      const now = new Date()
      const nextUntil = new Date(now.getTime() + leaseMs)
      const res = (await col.updateOne(
        { _id: key, owner, until: { $gt: now } },
        { $set: { until: nextUntil } },
        ...(session ? [{ session }] : []),
      )) as { matchedCount?: number } | undefined

      if (res?.matchedCount !== 1) {
        markLost()
        logEvent('warn', 'slack.decision.card_lock_lost', { card_key: key })

        return false
      }
      if (isAbortedOrLost() || Date.now() >= nextUntil.getTime()) {
        markLost()

        return false
      }
      advanceLeaseUntil(nextUntil.getTime())

      return !isLeaseExpiredOrLost()
    } catch (error) {
      if (session && isTransientTransactionError(error)) throw error
      markLost()
      logError(eventOnError, error, { card_key: key })

      return false
    }
  }

  const renewTimer = setInterval(() => {
    void extendOwnership('slack.decision.card_lock_renew_error')
  }, renewIntervalMs)

  if (typeof renewTimer === 'object' && 'unref' in renewTimer) renewTimer.unref()
  scheduleExpiry(leaseUntilMs)

  const lease: SlackCardLeaseGuard = {
    lockKey: key,
    owner,
    signal: controller.signal,
    isLost: () => {
      if (lost || controller.signal.aborted || Date.now() >= leaseUntilMs) {
        markLost()

        return true
      }

      return false
    },
    verifyLease: () => extendOwnership('slack.decision.card_lock_verify_error'),
    assertOwnedInSession: async (session?: ClientSession) => {
      if (!(await extendOwnership('slack.decision.card_lock_fence_error', session))) {
        throw new AppError(409, 'slack_card_lock_lost', `Lost Slack decision card lock (${key})`)
      }
    },
  }

  try {
    return await fn(lease)
  } finally {
    clearInterval(renewTimer)
    clearExpiry()
    await col.deleteOne({ _id: key, owner }).catch((error: unknown) => {
      logError('slack.decision.card_lock_release_error', error, { card_key: key })
    })
  }
}
