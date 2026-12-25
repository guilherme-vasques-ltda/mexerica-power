import {
  getConversationMemoryProvider,
  recordAgentEvent,
  stampConversationMemoryProvider,
} from '@/lib/agent/db'
import { resolveTurnFromStamp } from '@/lib/agent/memory-slots/runtime'
import { createTurnMemoryAccumulator } from '@/lib/agent/memory-slots/turn-accumulator'
import { logError } from '@/lib/observability'

import type { TurnResolution } from '@/lib/agent/memory-slots/runtime'
import type { TurnMemoryAccumulator } from '@/lib/agent/memory-slots/turn-accumulator'

export type TurnMemoryResult = {
  resolution: TurnResolution
  accumulator: TurnMemoryAccumulator | null
}

/**
 * Per-turn memory resolution (memory-slots SPI): ONE projected findOne on
 * the conversation's immutable memoryProvider stamp, shared by tool creation
 * and the finalizer. Unstamped legacy conversations resolve to the
 * global default and get lazily write-once stamped (filter-guarded — a doc
 * that already carries any stamp never matches). The accumulator is created
 * here too: one per chat request.
 */
export function buildTurnMemoryPromise(args: {
  sessionId: string
  userId: string
  teamId: string | undefined
  requestId: string
}): Promise<TurnMemoryResult> {
  const { sessionId: id, userId, teamId, requestId } = args

  return (async () => {
    // Stamp read + resolution live in resolveTurnFromStamp (unit-tested): a
    // failed read degrades this turn memory-off (fail closed) and never
    // lazy-stamps; a successful read with no stamp resolves the global default
    // and lazily write-once stamps pre-stamp conversations (filter-guarded).
    const resolution = await resolveTurnFromStamp({
      readStamp: () => getConversationMemoryProvider(id),
      lazyStamp: (providerId) => {
        void stampConversationMemoryProvider(id, providerId).catch((err: unknown) => {
          logError('agent.memory.stamp_write_error', err, { teamId })
        })
      },
      team: { teamId: teamId ?? null },
    })
    const accumulator =
      resolution.kind === 'active'
        ? createTurnMemoryAccumulator({
            providerId: resolution.providerId,
            sessionId: id,
            userId,
            teamId: teamId ?? null,
            requestId,
            emitFrame: () => {},
            recordEvent: recordAgentEvent,
          })
        : null

    return { resolution, accumulator }
  })()
}
