// Which sessions a server that is stopping hands to another one (MEP-2656).
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'
import { parseSessionExecutionState } from '@/lib/claude-code-preview/runtime-execution-snapshot'
import { holdsSession, tookSessionLast } from '@/lib/claude-code-preview/session-holder'

import { letGo } from './detach'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

/** Shutdown has seconds to spare; a runtime that cannot answer by then is not waited for. */
const RUNTIME_STATE_PROBE_MS = 1_000
const RUNTIME_OWNED_PHASES = new Set([
  'resume_disconnected',
  'resume_pending',
  'resuming',
  'background_tools',
])

// Sessions whose output this replica still carries; idle sessions need nobody.
export async function sessionsToHandOff(): Promise<TeamSession[]> {
  const sessions = await Promise.all(
    [...sessionsByConversation.values()].map(async (session) => {
      if (session.activeTurn && !session.activeTurn.cancelled) return session
      // A server that froze may still look like the carrier of a turn another one took meanwhile.
      if (!(await holdsSession(session))) return undefined
      // Its turn may have ended since: the computer keeps the answer for whoever comes next.
      if (letGo(session)) return session
      if (session.autonomousTranscriptOpen) return session
      // Adopted from another replica and not over yet: it may work for long without any output.
      if (session.handoffAdoptionId) return session
      const state = await Promise.race([
        session.client
          .getSessionExecutionState(session.openabSessionId)
          .then(parseSessionExecutionState)
          .catch(() => null),
        Bun.sleep(RUNTIME_STATE_PROBE_MS).then(() => null),
      ])

      if (RUNTIME_OWNED_PHASES.has(state?.phase ?? '')) return session

      // A turn whose prompt lost its connection goes on in the runtime. Reattached here, its
      // output comes to this replica, though no turn or transcript is open to say so.
      return state?.state === 'active' && (await tookSessionLast(session)) ? session : undefined
    }),
  )

  return sessions.filter((session) => session !== undefined)
}
