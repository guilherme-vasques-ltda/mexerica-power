import type { AgentTrigger } from '@/lib/agent/trigger-db'

/**
 * What a client reads of the switch. The mode is always there, so an app can tell a server that
 * knows it from an older one. Why a run had no news may quote private data: the owner's alone.
 */
export function newsOnlyFields(
  { notifyMode, newsRuns }: Pick<AgentTrigger, 'notifyMode' | 'newsRuns'>,
  owner: boolean,
  destinations?: ReadonlyMap<string, string>,
) {
  return {
    notifyMode: notifyMode ?? ('always' as const),
    ...(newsRuns
      ? {
          newsRuns: newsRuns.map(({ reason, receiptChannelId, ...run }) => {
            const title = receiptChannelId && destinations?.get(receiptChannelId)

            return {
              ...run,
              ...(owner && reason ? { reason } : {}),
              ...(owner && title && receiptChannelId
                ? { delivery: { sessionId: receiptChannelId, title } }
                : {}),
            }
          }),
        }
      : {}),
  }
}
