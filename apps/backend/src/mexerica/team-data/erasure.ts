// Erases Mexerica's own data on the same deadline the product promises: a deleted team's data
// once its 30 days are over, and a person's once their account deletion is due (MEP-183).
// Each erasure leaves a receipt, so a team or person is erased once; one that fails is tried
// again on the next run.
import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'

import { MEXERICA_TEAM_DATA } from './registry'

import type { TeamDataEntry } from './registry'

export const TEAM_RETENTION_MS = 30 * 24 * 60 * 60 * 1000
const SWEEP_MS = 60 * 60 * 1000
const BATCH = 50

type Receipt = { _id: string; erasedAt: Date }

const receipts = () => db().collection<Receipt>('mexerica_data_erasures')
const deletionRequests = () =>
  db().collection<{ _id: string; dueAt: Date }>('account_deletion_requests')

async function erase(key: string, id: string, erasers: ((id: string) => Promise<unknown>)[]) {
  // Two entries can share one eraser (one store over two collections): it runs once.
  for (const eraser of new Set(erasers)) await eraser(id)
  await receipts().updateOne(
    { _id: key },
    { $setOnInsert: { erasedAt: new Date() } },
    { upsert: true },
  )
}

async function pending(keys: string[]) {
  const seen = new Set(
    (
      await receipts()
        .find({ _id: { $in: keys } }, { projection: { _id: 1 } })
        .toArray()
    ).map((row) => row._id),
  )

  return keys.filter((key) => !seen.has(key))
}

/** Erases what Mexerica keeps for teams deleted more than 30 days ago, and for due account deletions. */
export async function eraseDueMexericaData(
  now = new Date(),
  entries: TeamDataEntry[] = MEXERICA_TEAM_DATA,
) {
  const erased = { teams: 0, accounts: 0, failed: 0 }
  const deleted = await teams()
    .find(
      { deletedAt: { $lte: new Date(now.getTime() - TEAM_RETENTION_MS) } },
      { projection: { _id: 1 } },
    )
    .toArray()
  const due = await deletionRequests()
    .find({ dueAt: { $lte: now } }, { projection: { _id: 1 } })
    .toArray()
  const teamKeys = await pending(deleted.map((team) => `team:${team._id.toHexString()}`))
  const accountKeys = await pending(due.map((request) => `account:${request._id}`))

  for (const key of teamKeys.slice(0, BATCH)) {
    const teamId = key.slice('team:'.length)

    try {
      await erase(
        key,
        teamId,
        entries.flatMap((entry) => entry.eraseTeam ?? []),
      )
      erased.teams++
    } catch (error) {
      erased.failed++
      logError('mexerica.data_erasure.team_failed', error, { teamId })
    }
  }
  for (const key of accountKeys.slice(0, BATCH)) {
    const userId = key.slice('account:'.length)

    try {
      await erase(
        key,
        userId,
        entries.flatMap((entry) => entry.eraseAccount ?? []),
      )
      erased.accounts++
    } catch (error) {
      erased.failed++
      logError('mexerica.data_erasure.account_failed', error)
    }
  }

  return erased
}

/** One replica erases each hour. */
export function startMexericaDataErasure() {
  let running = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      if (!(await claimRun('mexerica:data-erasure', SWEEP_MS - 60_000))) return
      const erased = await eraseDueMexericaData()

      if (erased.teams || erased.accounts || erased.failed)
        logEvent('info', 'mexerica.data_erasure.swept', erased)
    } catch (error) {
      logError('mexerica.data_erasure.sweep_failed', error)
    } finally {
      running = false
    }
  }
  const first = setTimeout(() => void sweep(), 60_000)
  const timer = setInterval(() => void sweep(), SWEEP_MS)

  first.unref()
  timer.unref()

  return () => {
    clearTimeout(first)
    clearInterval(timer)
  }
}
