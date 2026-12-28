// MEP-1783: the switch "one job per item" of an automation.
import { getConversationBySessionId } from '@/lib/agent/db'
import { AppError } from '@/lib/errors'
import { isBerga } from '@/mexerica/berga/marker'

export function parseItemJobs(value: unknown): boolean | undefined {
  if (value === undefined) return undefined
  if (typeof value !== 'boolean')
    throw new AppError(400, 'invalid_request', 'itemJobs must be true or false')

  return value
}

/** A team chat only gets a post, and Berga hands work to Bots in her own way: neither opens these jobs. */
export async function assertItemJobsTarget(
  itemJobs: boolean | undefined,
  targetSessionId?: string,
): Promise<void> {
  if (!itemJobs) return
  const target = targetSessionId ? await getConversationBySessionId(targetSessionId) : null

  if (!target || target.kind === 'channel' || isBerga(target))
    throw new AppError(
      400,
      'invalid_item_jobs',
      'One job per item is only available for automations that run in a Bot’s own conversation or in a job',
    )
}
