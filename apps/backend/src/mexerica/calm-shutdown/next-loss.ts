// A turn can move its session to a new connection while the last one is still being replaced. When
// the new one drops too, the attempt under way gives up, as the session moved on, and nobody else
// brings the session back: this waits for that attempt and then makes one for the new connection.
import { trackHandedTurn } from '@/mexerica/work-executor/handed'

import type { TeamPreviewClient, TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

type Attempt = (session: TeamSession, transport: TeamPreviewClient) => Promise<boolean>

export function reattachNext(
  session: TeamSession,
  transport: TeamPreviewClient,
  attempt: Attempt,
): Promise<boolean> {
  const { reattached, reattaching } = session
  const next = () => attempt(session, transport)

  return trackHandedTurn(
    session,
    !reattaching || !reattached
      ? next()
      : reattached.then(
          (back) => (session.client === transport ? next() : back),
          (error: unknown) => {
            if (session.client === transport) return next()
            throw error
          },
        ),
  )
}
