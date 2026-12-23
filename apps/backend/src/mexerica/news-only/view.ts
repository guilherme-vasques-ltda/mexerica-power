import type { NewsRun } from './mode'
import type { AgentTrigger } from '@/lib/agent/trigger-db'

/**
 * What a client reads of the switch. The mode is always there, so an app can tell a server that
 * knows it from an older one. Why a run had no news may quote private data: the owner's alone.
 */
export function newsOnlyFields(
  { notifyMode, newsRuns }: Pick<AgentTrigger, 'notifyMode' | 'newsRuns'>,
  owner: boolean,
) {
  return {
    notifyMode: notifyMode ?? ('always' as const),
    ...(newsRuns
      ? {
          newsRuns: newsRuns.map(({ reason, ...run }): NewsRun =>
            owner && reason ? { ...run, reason } : run,
          ),
        }
      : {}),
  }
}
