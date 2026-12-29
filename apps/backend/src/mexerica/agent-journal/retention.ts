// The audit journal's deadline: each row's own time plus AGENT_JOURNAL_RETENTION_DAYS. The TTL
// index ensureJournalIndexes creates removes it then. Zero, the default, keeps every row.
import { config } from '@/config'
import { getJournalCollection } from '@/lib/agent/journal-capture/helpers'

import { KEPT } from './chain'

/** Gives every row the deadline of the period set now, whatever it was written with. */
export async function stampJournalRetention(days = config.journal.hotRetentionDays) {
  const journal = await getJournalCollection()

  if (days <= 0) {
    const { modifiedCount } = await journal.updateMany(
      { expiresAt: { $exists: true, $ne: KEPT } },
      { $set: { expiresAt: KEPT } },
    )

    return modifiedCount
  }
  const created = { $toDate: '$_id' }
  const time = { $convert: { input: '$ts', to: 'date', onError: created, onNull: created } }
  const expiresAt = { $dateAdd: { startDate: time, unit: 'day', amount: days } }
  const { modifiedCount } = await journal.updateMany(
    { $expr: { $ne: ['$expiresAt', expiresAt] } },
    [{ $set: { expiresAt } }],
  )

  return modifiedCount
}
