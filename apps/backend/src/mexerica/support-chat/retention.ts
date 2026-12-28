import { config } from '@/config'
import { withTransaction } from '@/lib/db'
import { logError } from '@/lib/observability'

import { forgetGestaoTarget } from '../gestao/audit'

import { supportMessages, supportTickets } from './store'
import { supportChatOn } from './switch'

const SWEEP_MS = 60 * 60_000
const BATCH = 50

export function retentionCutoff(now: Date, months: number): Date {
  const cutoff = new Date(now)
  const day = cutoff.getUTCDate()

  cutoff.setUTCMonth(cutoff.getUTCMonth() - months, 1)
  const lastDay = new Date(Date.UTC(cutoff.getUTCFullYear(), cutoff.getUTCMonth() + 1, 0))

  cutoff.setUTCDate(Math.min(day, lastDay.getUTCDate()))

  return cutoff
}

export async function expireSupportConversations(now = new Date()): Promise<number> {
  if (!supportChatOn()) return 0
  const tickets = supportTickets()
  const expired = {
    lastMessageAt: { $lte: retentionCutoff(now, config.mexericaSupportTickets.retentionMonths) },
  }
  const candidates = await tickets
    .find(expired, { projection: { _id: 1, origin: 1 } })
    .sort({ lastMessageAt: 1 })
    .limit(BATCH)
    .toArray()
  let count = 0

  for (const { _id, origin } of candidates) {
    let removed = false

    await withTransaction(async (session) => {
      const filter = { _id, origin, ...expired }

      if (origin === 'chat') {
        removed = (await tickets.deleteOne(filter, { session })).deletedCount === 1
        if (!removed) return
        await forgetGestaoTarget('ticket', _id.toHexString(), session)
      } else {
        removed =
          (
            await tickets.updateOne(
              filter,
              { $unset: { lastMessageAt: '', lastFrom: '', lastTeamAt: '', personSeenAt: '' } },
              { session },
            )
          ).matchedCount === 1
      }
      if (removed) await supportMessages().deleteMany({ ticketId: _id }, { session })
    })
    if (removed) count += 1
  }

  return count
}

export function startSupportRetention() {
  if (!supportChatOn()) return () => {}
  let running = false
  let indexed = false
  const sweep = async () => {
    if (running) return
    running = true
    try {
      if (!indexed) {
        await supportTickets().createIndex({ lastMessageAt: 1 }, { sparse: true })
        indexed = true
      }
      await expireSupportConversations()
    } catch (error) {
      logError('mexerica.support_chat.cleanup_failed', error)
    } finally {
      running = false
    }
  }
  const timer = setInterval(() => void sweep(), SWEEP_MS)

  timer.unref()
  void sweep()

  return () => clearInterval(timer)
}
