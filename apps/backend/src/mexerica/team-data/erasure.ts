// Erases Mexerica's own data on the same deadline the product promises: a deleted team's data
// once its 30 days are over, and a person's once their account deletion is due (MEP-183).
// A team is erased once and gets a receipt. A person is erased again each day until a run that
// starts with the account itself already gone, since until then it can still write. A failing eraser does not stop the
// others, and its team or person waits longer each time, so it never holds up the rest.
import { db } from '@/lib/db'
import { teams } from '@/lib/identity/shared'
import { logError, logEvent } from '@/lib/observability'
import { claimRun } from '@/lib/redis'
import { stampJournalRetention } from '@/mexerica/agent-journal/retention'
import { stampTraceRetention } from '@/mexerica/agent-traces/retention'

import { originErasurePass } from './origin/run'
import { MEXERICA_TEAM_DATA, identityGone } from './registry'
import { TEAM_RETENTION_MS } from './retention'

import type { TeamDataEntry } from './registry'

export { TEAM_RETENTION_MS }
const HOUR = 60 * 60 * 1000
const SWEEP_MS = HOUR
const ACCOUNT_RECHECK_MS = 24 * HOUR
const MAX_BACKOFF_MS = 7 * 24 * HOUR
const BATCH = 50

type Receipt = {
  _id: string
  erasedAt?: Date
  attempts?: number
  nextAttemptAt?: Date
  /** The registry entries whose erasers ran clean for this receipt. */
  covered?: string[]
  /** When an entry added after the receipt is tried again. */
  coverAt?: Date
}
type Kind = 'team' | 'account'

const erasersOf = (entry: TeamDataEntry, kind: Kind) =>
  kind === 'team' ? entry.eraseTeam : entry.eraseAccount

const receipts = () => db().collection<Receipt>('mexerica_data_erasures')
const deletionRequests = () =>
  db().collection<{ _id: string; dueAt: Date }>('account_deletion_requests')
const backoff = (attempts: number) => Math.min(6 * HOUR * 2 ** (attempts - 1), MAX_BACKOFF_MS)

/**
 * Runs every eraser, even past one that fails. `final` says, before any runs, whether nothing
 * can write for this id again; only then is the receipt final.
 */
async function erase(
  key: string,
  id: string,
  erasers: ((id: string) => Promise<unknown>)[],
  now: Date,
  final: () => Promise<boolean>,
  covers: string[],
) {
  const errors: unknown[] = []
  const wasFinal = await final()

  // Two entries can share one eraser (one store over two collections): it runs once.
  for (const eraser of new Set(erasers))
    await eraser(id).catch((error: unknown) => errors.push(error))
  if (errors.length) {
    const row = await receipts().findOneAndUpdate(
      { _id: key },
      { $inc: { attempts: 1 } },
      { upsert: true, returnDocument: 'after' },
    )

    await receipts().updateOne(
      { _id: key },
      { $set: { nextAttemptAt: new Date(now.getTime() + backoff(row?.attempts ?? 1)) } },
    )
    throw new AggregateError(errors, `${String(errors.length)} erasers failed`)
  }
  if (wasFinal) {
    await receipts().updateOne(
      { _id: key },
      { $set: { erasedAt: now, covered: covers }, $unset: { attempts: '', nextAttemptAt: '' } },
      { upsert: true },
    )

    return
  }
  // Gone during this run: one more full pass, on the next run, makes it final.
  const recheck = (await final()) ? 0 : ACCOUNT_RECHECK_MS

  await receipts().updateOne(
    { _id: key },
    { $set: { nextAttemptAt: new Date(now.getTime() + recheck) }, $unset: { attempts: '' } },
    { upsert: true },
  )
}

/**
 * Up to a batch of keys not erased for good and not waiting: first the ones never tried, then
 * the ones waiting longest.
 */
async function pending(kind: 'team' | 'account', keys: string[], now: Date) {
  const seen = new Map<string, Receipt>()

  for await (const row of receipts().find({ _id: new RegExp(`^${kind}:`) })) seen.set(row._id, row)
  const order = (key: string) => seen.get(key)?.nextAttemptAt?.getTime() ?? -Infinity

  return keys
    .filter((key) => {
      const row = seen.get(key)

      return !row?.erasedAt && !(row?.nextAttemptAt && row.nextAttemptAt > now)
    })
    .sort((a, b) => order(a) - order(b))
    .slice(0, BATCH)
}

/**
 * A receipt issued before an entry joined the registry gets that entry's eraser, a batch of
 * receipts per pass, until it ran clean once for each; a receipt from before `covered` gets all.
 */
async function coverOldReceipts(kind: Kind, entries: TeamDataEntry[], now: Date) {
  const mine = entries.filter((entry) => erasersOf(entry, kind))
  const all = mine.map((entry) => entry.collection)
  const rows = await receipts()
    .find({
      _id: new RegExp(`^${kind}:`),
      erasedAt: { $exists: true },
      covered: { $not: { $all: all } },
      $or: [{ coverAt: { $exists: false } }, { coverAt: { $lte: now } }],
    })
    .sort({ coverAt: 1 })
    .limit(BATCH)
    .toArray()
  let failed = 0

  for (const row of rows) {
    const missing = mine.filter((entry) => !row.covered?.includes(entry.collection))
    const id = row._id.slice(kind.length + 1)
    const errors: unknown[] = []

    for (const eraser of new Set(missing.map((entry) => erasersOf(entry, kind))))
      await eraser?.(id).catch((error: unknown) => errors.push(error))
    if (errors.length) {
      failed++
      logError(
        `mexerica.data_erasure.${kind}_cover_failed`,
        new AggregateError(errors, `${String(errors.length)} erasers failed`),
      )
      await receipts().updateOne(
        { _id: row._id },
        { $set: { coverAt: new Date(now.getTime() + backoff(1)) } },
      )
      continue
    }
    await receipts().updateOne(
      { _id: row._id },
      {
        $addToSet: { covered: { $each: missing.map((entry) => entry.collection) } },
        $unset: { coverAt: '' },
      },
    )
  }

  return failed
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
  const teamKeys = await pending(
    'team',
    deleted.map((team) => `team:${team._id.toHexString()}`),
    now,
  )
  const accountKeys = await pending(
    'account',
    due.map((request) => `account:${request._id}`),
    now,
  )

  for (const key of teamKeys) {
    const teamId = key.slice('team:'.length)

    try {
      await erase(
        key,
        teamId,
        entries.flatMap((entry) => entry.eraseTeam ?? []),
        now,
        () => Promise.resolve(true),
        entries.filter((entry) => entry.eraseTeam).map((entry) => entry.collection),
      )
      erased.teams++
    } catch (error) {
      erased.failed++
      logError('mexerica.data_erasure.team_failed', error, { teamId })
    }
  }
  for (const key of accountKeys) {
    const userId = key.slice('account:'.length)

    try {
      await erase(
        key,
        userId,
        entries.flatMap((entry) => entry.eraseAccount ?? []),
        now,
        () => identityGone(userId),
        entries.filter((entry) => entry.eraseAccount).map((entry) => entry.collection),
      )
      erased.accounts++
    } catch (error) {
      erased.failed++
      logError('mexerica.data_erasure.account_failed', error)
    }
  }
  for (const kind of ['team', 'account'] as const) {
    erased.failed += await coverOldReceipts(kind, entries, now).catch((error: unknown) => {
      logError(`mexerica.data_erasure.${kind}_cover_failed`, error)

      return 1
    })
  }
  for (const sweep of new Set(entries.flatMap((entry) => entry.sweep ?? []))) {
    await sweep(new Date(now.getTime() - TEAM_RETENTION_MS)).catch((error: unknown) => {
      erased.failed++
      logError('mexerica.data_erasure.sweep_failed', error)
    })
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
      await originErasurePass()
      await stampTraceRetention().catch((error: unknown) => {
        logError('mexerica.trace_retention.failed', error)
      })
      await stampJournalRetention().catch((error: unknown) => {
        logError('mexerica.journal_retention.failed', error)
      })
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
