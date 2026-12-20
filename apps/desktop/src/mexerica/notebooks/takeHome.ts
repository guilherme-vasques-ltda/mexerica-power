// "Take to my notebook" on a channel post: which of the viewer's Bots can take it.
import type { CenterResult } from '../memory-center/contract'

export type TakeHomeBot = { sessionId: string; title: string }

/**
 * The viewer's own Bots with a writable private notebook, offered only when the
 * server announces the feature and this channel is one the viewer can read.
 */
export function takeHomeBots(
  result: CenterResult<{ op: 'targets' }> | undefined,
  channelId: string,
): TakeHomeBot[] {
  if (!result?.takeHome) return []
  if (!result.targets.some((t) => t.scope === 'channel' && t.sessionId === channelId)) return []

  return result.targets
    .filter((t) => t.scope === 'bot' && t.canWrite)
    .map(({ sessionId, title }) => ({ sessionId, title }))
}
