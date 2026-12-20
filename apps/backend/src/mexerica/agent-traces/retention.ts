// Gives the AI run records written before a retention period was set the same deadline new ones
// get (MEP-1266): their own time plus AGENT_MONGO_TRACE_RETENTION_DAYS. The TTL indexes the trace
// store creates then remove them. Zero, the default, keeps everything as before.
import { config } from '@/config'
import { db } from '@/lib/db'

const DAY_MS = 86_400_000

export async function stampTraceRetention(days = config.agent.mongoTraceRetentionDays) {
  if (days <= 0) return 0
  let stamped = 0

  for (const name of ['agent_trace_events', 'agent_trace_payloads']) {
    const { modifiedCount } = await db()
      .collection(name)
      .updateMany({ expiresAt: { $exists: false }, ts: { $type: 'date' } }, [
        { $set: { expiresAt: { $add: ['$ts', days * DAY_MS] } } },
      ])

    stamped += modifiedCount
  }

  return stamped
}
