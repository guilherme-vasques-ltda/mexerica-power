// The fields a fire sets when its turn ran to its end (MEP-1627). A repair is proven by
// `lastGoodRun`: `lastRunAt` also moves when a fire is only claimed.
import type { AgentTrigger } from '@/lib/agent/trigger-db'

export function ranNow(startedAt: Date): Required<Pick<AgentTrigger, 'lastRunAt' | 'lastGoodRun'>> {
  const endedAt = new Date()

  return { lastRunAt: endedAt, lastGoodRun: { startedAt, endedAt } }
}
