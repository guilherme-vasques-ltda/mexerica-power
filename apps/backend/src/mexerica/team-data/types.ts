import type { Exclusion } from '@/lib/team-migration/report'
import type { ClientSession } from 'mongodb'

export type TeamDataEntry = {
  collection: string
  holds: string
  /** The ZIP format is fixed for compatibility with the previous server. */
  exported: false
  why: string
  /** Lines added to the ZIP's reconnect checklist, for what the person must set up again. */
  reconnect?: (teamId: string, session: ClientSession) => Promise<Exclusion[]>
  /** Erases the team's rows once a deleted team's 30 days are over. */
  eraseTeam?: (teamId: string) => Promise<unknown>
  /** Erases the person's rows once their account deletion is due. */
  eraseAccount?: (userId: string) => Promise<unknown>
  /** Rows a Mongo TTL index removes on its own, within this time. */
  expiresWithin?: string
  /** Why rows stay after a deletion, when they must. */
  keptBecause?: string
  /** Recheck late rows after receipts. Teams deleted before the cutoff are past 30 days. */
  sweep?: (deletedBefore: Date) => Promise<unknown>
}
