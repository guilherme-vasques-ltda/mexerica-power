// A server that stops lets go of its Agents before it hangs up, so nothing they say is lost (MEP-2656).
import { sessionsByConversation } from '@/lib/claude-code-preview/agent-chat-registry'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

/** A computer that does not answer is left as before: it learns of the exit when the line closes. */
const DETACH_TIMEOUT_MS = 1_500
/** With a 30 s grace this and the detach take 5.5 s after the pause: the safety margin covers it. */
const START_WAIT_MS = 4_000
const START_POLL_MS = 50
const detached = new WeakSet<TeamSession>()

export const letGo = (session: TeamSession): boolean => detached.has(session)

/** Asks each computer to keep what the Agent says from now on for the server that takes over. */
export async function detachSessions(sessions: TeamSession[]): Promise<void> {
  await Promise.all(
    sessions
      .filter((session) => !letGo(session))
      .map((session) =>
        session.client.detachSession(session.openabSessionId, DETACH_TIMEOUT_MS).then(
          () => detached.add(session),
          // An app from before this request answers that it does not know it.
          () => undefined,
        ),
      ),
  )
}

/** A computer from before this fix drops an accepted turn whose server leaves before it starts. */
const SETTLE_MS = 1_000

type StartingRun = { currentPhase?: string; sessionId: string }

/** A turn still on its way to its Agent; one let go of now would ask its approval of nobody. */
const starting = ({ currentPhase, sessionId }: StartingRun) =>
  currentPhase !== undefined &&
  ![...sessionsByConversation.values()].some(
    ({ activeTurn, conversationId }) =>
      conversationId === sessionId &&
      activeTurn &&
      Date.now() - (activeTurn.acceptedAt ?? 0) >= SETTLE_MS,
  )

export async function detachRunningTurns(
  inFlight: () => StartingRun[] = () => [],
  waitMs = START_WAIT_MS,
): Promise<void> {
  const until = Date.now() + waitMs

  while (Date.now() < until && inFlight().some(starting)) await Bun.sleep(START_POLL_MS)
  await detachSessions(
    [...sessionsByConversation.values()].filter(
      ({ activeTurn }) => activeTurn?.cancelled === false,
    ),
  )
}
