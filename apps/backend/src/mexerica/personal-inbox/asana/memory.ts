// What is kept of each account between reads, in this process only: the last answer for a short
// while, what each task looked like, and until when Asana asked to wait. Nothing is stored.
import { InboxError } from '../types'

import { itemsOf, readRound } from './round'

import type { InboxAccess, InboxDeps, InboxListing } from '../types'
import type { Known } from './round'

/** Just under the app's own minute, so its next read is a new one. */
export const FRESH_MS = 55_000
const IDLE_MS = 15 * 60_000

type Kept = {
  generation: number
  used: number
  known: Known
  last?: { at: number; listing: InboxListing }
  retryAt?: number
  reading?: Promise<InboxListing>
}

const accounts = new Map<string, Kept>()

export const forgetAccount = (accountId: string) => {
  accounts.delete(accountId)
}

export const forgetAll = () => {
  accounts.clear()
}

export function keptOf({ accountId, generation }: InboxAccess, now: number): Kept {
  for (const [id, each] of accounts) if (now - each.used > IDLE_MS) accounts.delete(id)
  const found = accounts.get(accountId)
  const kept =
    found?.generation === generation ? found : { generation, used: now, known: new Map() as Known }

  kept.used = now
  accounts.set(accountId, kept)

  return kept
}

/** One read in the account's name: nothing is asked while Asana asked to wait. */
export async function paced<T>(access: InboxAccess, now: number, work: () => Promise<T>) {
  const kept = keptOf(access, now)

  if (kept.retryAt && kept.retryAt > now) throw new InboxError('rate_limited', kept.retryAt)
  try {
    return await work()
  } catch (error) {
    if (error instanceof InboxError && error.kind === 'rate_limited') kept.retryAt = error.retryAt
    throw error
  }
}

const waiting = (kept: Kept, retryAt: number): InboxListing => {
  const items = itemsOf(kept.known)

  return {
    items,
    coverage: items.length ? 'partial' : 'unavailable',
    reason: 'rate_limited',
    retryAt: new Date(retryAt).toISOString(),
  }
}

async function readAndKeep(access: InboxAccess, kept: Kept, deps: InboxDeps) {
  const now = () => deps.now?.() ?? Date.now()

  try {
    const { listing, retryAt } = await readRound(access, kept.known, deps)

    kept.retryAt = retryAt
    kept.last = { at: now(), listing }

    return listing
  } catch (error) {
    if (!(error instanceof InboxError && error.kind === 'rate_limited')) throw error
    kept.retryAt = error.retryAt ?? now() + FRESH_MS

    return waiting(kept, kept.retryAt)
  }
}

/** The account's answer: kept, waiting as Asana asked, or read now, once for all who ask. */
export function listingOf(access: InboxAccess, deps: InboxDeps): Promise<InboxListing> {
  const now = deps.now?.() ?? Date.now()
  const kept = keptOf(access, now)

  if (kept.retryAt && kept.retryAt > now) return Promise.resolve(waiting(kept, kept.retryAt))
  if (kept.last && now - kept.last.at < FRESH_MS && !kept.retryAt) {
    return Promise.resolve(kept.last.listing)
  }
  kept.reading ??= readAndKeep(access, kept, deps).finally(() => {
    kept.reading = undefined
  })

  return kept.reading
}
