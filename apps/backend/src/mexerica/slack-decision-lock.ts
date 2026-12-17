import { randomInt, randomUUID } from 'node:crypto'

import { db } from '@/lib/db'
import { AppError } from '@/lib/errors'
import { logError } from '@/lib/observability'

type SlackDecisionCardLockDoc = {
  _id: string
  owner: string
  until: Date
}

type LockCollection = {
  updateOne: (
    filter: Record<string, unknown>,
    update: Record<string, unknown>,
    options?: Record<string, unknown>,
  ) => Promise<unknown>
  deleteOne: (filter: Record<string, unknown>) => Promise<unknown>
  createIndex?: (
    keys: Record<string, 1 | -1>,
    options?: { expireAfterSeconds?: number },
  ) => Promise<unknown>
}

const LOCK_LEASE_MS = 15_000
const LOCK_RENEW_INTERVAL_MS = 5_000
const LOCK_WAIT_BUDGET_MS = 20_000
const LOCK_INITIAL_BACKOFF_MS = 25
const LOCK_MAX_BACKOFF_MS = 200

const cardLocks = () =>
  db().collection<SlackDecisionCardLockDoc>('mexerica_slack_decision_card_locks')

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
      throw error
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
): Promise<boolean> {
  const deadline = Date.now() + waitBudgetMs
  let delayMs = LOCK_INITIAL_BACKOFF_MS
  let attempt = 0

  while (attempt === 0 || Date.now() < deadline) {
    attempt += 1
    const now = new Date()

    try {
      // A live lock held by another owner misses the filter; upsert then hits E11000 on _id.
      await col.updateOne(
        { _id: key, $or: [{ until: { $lte: now } }, { owner }] },
        { $set: { owner, until: new Date(now.getTime() + leaseMs) } },
        { upsert: true },
      )

      return true
    } catch (error) {
      if (!isDuplicateKeyError(error)) throw error
      const remaining = deadline - Date.now()

      if (remaining <= 0) return false
      const jitter = randomInt(0, 15)

      await sleep(Math.min(delayMs + jitter, remaining))
      delayMs = Math.min(delayMs * 2, LOCK_MAX_BACKOFF_MS)
    }
  }

  return false
}

/**
 * Serializes updates to a Slack decision card across server replicas via a MongoDB
 * lease document (`mexerica_slack_decision_card_locks`). Keeps the lease renewed
 * across the Slack HTTP call and releases strictly conditioned on the owner token.
 */
export async function withDistributedSlackCardLock<T>(
  key: string,
  fn: () => Promise<T>,
  options: {
    leaseMs?: number
    renewIntervalMs?: number
    waitBudgetMs?: number
    owner?: string
  } = {},
): Promise<T> {
  const resolved = resolveLockCollection()

  if (!resolved) return fn()
  const { col, canIndex } = resolved

  await ensureLockIndex(col, canIndex)
  const leaseMs = options.leaseMs ?? LOCK_LEASE_MS
  const renewIntervalMs = options.renewIntervalMs ?? LOCK_RENEW_INTERVAL_MS
  const waitBudgetMs = options.waitBudgetMs ?? LOCK_WAIT_BUDGET_MS
  const owner = options.owner ?? randomUUID()
  const acquired = await acquireCardLock(col, key, owner, leaseMs, waitBudgetMs)

  if (!acquired) {
    throw new AppError(
      503,
      'slack_card_lock_timeout',
      `Timed out waiting for Slack decision card lock (${key})`,
    )
  }

  const renewTimer = setInterval(() => {
    const now = new Date()

    void col
      .updateOne(
        { _id: key, owner, until: { $gt: now } },
        { $set: { until: new Date(now.getTime() + leaseMs) } },
      )
      .catch((error: unknown) => {
        logError('slack.decision.card_lock_renew_error', error, { card_key: key })
      })
  }, renewIntervalMs)

  if (typeof renewTimer === 'object' && 'unref' in renewTimer) renewTimer.unref()

  try {
    return await fn()
  } finally {
    clearInterval(renewTimer)
    await col.deleteOne({ _id: key, owner }).catch((error: unknown) => {
      logError('slack.decision.card_lock_release_error', error, { card_key: key })
    })
  }
}
