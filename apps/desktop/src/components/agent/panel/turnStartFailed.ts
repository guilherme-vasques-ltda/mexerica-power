import { trackError } from '../../../lib/analytics.ts'

import type { PanelCtx } from './ctx'

/** A turn that never started: reports it and frees its tab, which keeps the reason. */
export function turnStartFailed(
  setTabs: PanelCtx['setTabs'],
  streamId: string,
  sessionId: string,
  err: unknown,
) {
  const message = err instanceof Error ? err.message : String(err)

  trackError(
    { source: 'agent_stream', phase: 'agent_start_failed', message, streamId, sessionId },
    err,
  )
  setTabs((prev) =>
    prev.map((t) =>
      t.streamId === streamId
        ? {
            ...t,
            streaming: false,
            streamId: null,
            phase: null,
            streamStartedAt: null,
            error: message,
          }
        : t,
    ),
  )
}
