// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { db } from '@/lib/db'

import { uninstall } from './skills'
import { decisions } from './store'

import type { Decision } from './store'
import type { Owner } from '@/mexerica/memory-control/settings'
import type { ClientSession, Filter } from 'mongodb'

type Pending = Owner & { _id: string; name: string; etag: string; dueAt: Date }
const pending = () => db().collection<Pending>('mexerica_memory_skill_cleanup')

// Remove approvals in the source transaction. Only the exact installed file's
// receipt survives, with its installation mutation as the unique job ID.
export async function revokeMemoryMethods(
  userId: string,
  teamId: string,
  memoryId: string,
  session: ClientSession,
) {
  await revokeSelected({ userId, teamId, memoryId }, session)
}

export async function revokeSelected(filter: Filter<Decision>, session: ClientSession) {
  if (!session.inTransaction()) throw new Error('Memory revocation requires a transaction')
  const rows = await decisions()
    .find(filter, { session, projection: { skill: 1, userId: 1, teamId: 1 } })
    .toArray()
  const receipts: Pending[] = []

  for (const { skill, userId, teamId } of rows) {
    if (!skill) continue
    const { mutationId, name, etag } = skill

    receipts.push({ _id: mutationId, userId, teamId, name, etag, dueAt: new Date() })
  }

  await decisions().deleteMany(filter, { session })
  if (receipts.length) await pending().insertMany(receipts, { session })
}

// Each committed job is leased once per pass. A crashed worker or unavailable
// object store leaves the receipt eligible again when the lease expires.
export async function flushRevokedSkills(): Promise<void> {
  const cutoff = new Date()
  const jobs = pending()

  for (let n = 0; n < 20; n++) {
    const dueAt = new Date(Date.now() + 60_000)
    const job = await jobs.findOneAndUpdate(
      { dueAt: { $lte: cutoff } },
      { $set: { dueAt } },
      { sort: { dueAt: 1 } },
    )

    if (!job) return
    try {
      await uninstall(job, { name: job.name, etag: job.etag, mutationId: job._id })
    } catch {
      continue
    }
    await jobs.deleteOne({ _id: job._id, dueAt })
  }
}
