// The audit journal's deadline: each row's own time plus AGENT_JOURNAL_RETENTION_DAYS. The TTL
// index ensureJournalIndexes creates removes it then. Zero, the default, keeps every row.
import { config } from '@/config'
import { getJournalCollection } from '@/lib/agent/journal-capture/helpers'

/** Gives the rows written before the period was set the deadline new ones get. */
export async function stampJournalRetention(days = config.journal.hotRetentionDays) {
  if (days <= 0) return 0
  const journal = await getJournalCollection()
  const time = { $convert: { input: '$ts', to: 'date', onError: '$$NOW', onNull: '$$NOW' } }
  const { modifiedCount } = await journal.updateMany({ expiresAt: { $exists: false } }, [
    { $set: { expiresAt: { $dateAdd: { startDate: time, unit: 'day', amount: days } } } },
  ])

  return modifiedCount
}
