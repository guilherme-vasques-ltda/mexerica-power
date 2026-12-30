import { db, withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'

import { BOT_PACKAGES_COLLECTION } from '../bot-packages/store'

import type { Document } from 'mongodb'

/** A receipt comes from the insert itself, never a later read that could include someone's edits. */
export class ImportRecovery {
  private readonly rows = new Map<string, Document>()
  shell = (row: Document) => this.rows.set('agent_conversations', row)
  mode = (row: Document) => this.rows.set('auto_mode_authorizations', row)
  pack = (row: Document) => this.rows.set(BOT_PACKAGES_COLLECTION, row)

  async run<T>(work: () => Promise<T>): Promise<T> {
    try {
      return await work()
    } catch (error) {
      if (this.rows.has('agent_conversations')) await this.undo()
      throw error
    }
  }

  private async undo() {
    const changed = new Error('Import destination changed')

    try {
      await withTransaction(async (session) => {
        for (const [collection, row] of this.rows) {
          // Upserts can reorder top-level fields. Compare every key and value, including
          // newly added fields, without interpreting imported strings as expressions.
          const removed = await db()
            .collection(collection)
            .deleteOne(
              {
                _id: row._id,
                $expr: {
                  $setEquals: [{ $objectToArray: '$$ROOT' }, { $objectToArray: { $literal: row } }],
                },
              },
              { session },
            )

          if (!removed.deletedCount) throw changed
        }
      })
    } catch (error) {
      if (error !== changed) logError('agent.bot_import.recovery_failed', error)
    }
  }
}
