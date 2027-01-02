// A computer's line that drops during a turn is usually back in a second, on this server or
// another, and the answer goes on. Only one that stays away is told to the person.
import { appendConversationMessages } from '@/lib/agent/db'
import { agentConversations } from '@/lib/agent/db/shared'
import { systemSender } from '@/lib/agent/message-metadata'
import { holdsSession } from '@/lib/claude-code-preview/session-holder'
import { sessionWorking } from '@/lib/claude-code-preview/team-openab-runtime'
import { logError } from '@/lib/observability'
import { isCompactionTurnKey } from '@/mexerica/auto-compaction/active-turn'

import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

export const LOCAL_TURN_DISCONNECT_NOTICE =
  'The connection to the computer dropped during this turn. Some output or actions may not be confirmed. The turn was not sent again. Check what happened before repeating the request.'

/** Longer than any swap of servers takes: the slowest answer after one came in 81 s. */
const AWAY_MS = 2 * 60_000
/** Past this, a version without this record may have brought the line back and not said so. */
const STALE_MS = 60 * 60_000
const BATCH = 100
const DROPPED = 'mexericaLineDropped.at'

const marks = new WeakMap<TeamSession, Promise<unknown>>()

const failed = (sessionId: string, teamId: string) => (error: unknown) =>
  logError('agent.line_dropped.record_failed', error, { session_id: sessionId, team_id: teamId })

async function markDropped(session: TeamSession): Promise<void> {
  // A server that only hears of the session loses its own line, not the turn's.
  if (!session.activeTurn && !(await holdsSession(session))) return
  await agentConversations().updateOne(
    { sessionId: session.conversationId, teamId: session.teamId },
    { $set: { mexericaLineDropped: { at: new Date() } } },
  )
}

/** The line of a session went away. Only work in progress is noted. */
export function noteLineDropped(session: TeamSession): void {
  if (!session.endpoint.local || !sessionWorking(session)) return
  marks.set(session, markDropped(session).catch(failed(session.conversationId, session.teamId)))
}

/** The computer answered for this session again: what it said meanwhile comes too. */
export async function noteLineBack(
  sessionId: string,
  teamId: string,
  session?: TeamSession,
): Promise<void> {
  try {
    // Noted as the line dropped: that write comes first.
    if (session) await marks.get(session)
    await agentConversations().updateOne(
      { sessionId, teamId, [DROPPED]: { $exists: true } },
      { $unset: { mexericaLineDropped: '' } },
    )
  } catch (error) {
    failed(sessionId, teamId)(error)
  }
}

/** The ids of what the conversation says of a turn lost with its computer or its agent. */
export const TURN_LOST_ID = /^(?:local-turn-disconnect|turn-cut-off):/u

// The same id from every server and every check: it is stored once.
const noticeOf = (turnKey: string) => ({
  id: `local-turn-disconnect:${turnKey}`,
  role: 'user' as const,
  parts: [{ type: 'text' as const, text: LOCAL_TURN_DISCONNECT_NOTICE }],
  metadata: systemSender('nuphos', 'Nuphos'),
})

/** Tells at once of a turn known to be lost: its computer is back, and its Agent is not running it. */
export async function tellTurnLost(
  data: { userId: string; teamId: string; targetSessionId: string },
  turnKey: string,
): Promise<void> {
  const { userId, teamId, targetSessionId: sessionId } = data

  await appendConversationMessages({
    sessionId,
    teamId,
    userId,
    messages: [noticeOf(turnKey)],
  }).catch(failed(sessionId, teamId))
}

/** Tells the person of each turn whose computer did not come back. */
export async function sweepDroppedLines(now = Date.now()): Promise<void> {
  const dropped = await agentConversations()
    .find({ [DROPPED]: { $lte: new Date(now - AWAY_MS) } })
    .project<{
      sessionId: string
      teamId: string
      userId: string
      mexericaLineDropped: { at: Date }
      claudeCodePreviewContext?: { handedOffTurnKey?: string }
    }>({ sessionId: 1, teamId: 1, userId: 1, mexericaLineDropped: 1, claudeCodePreviewContext: 1 })
    .limit(BATCH)
    .toArray()

  for (const { sessionId, teamId, userId, mexericaLineDropped, ...row } of dropped) {
    const { at } = mexericaLineDropped
    const turnKey = row.claudeCodePreviewContext?.handedOffTurnKey
    const same = { sessionId, teamId, [DROPPED]: at }

    // A turn that ended, or failed and said so itself, leaves nothing to tell.
    if (turnKey && !isCompactionTurnKey(turnKey) && now - at.getTime() < STALE_MS)
      await appendConversationMessages({
        sessionId,
        teamId,
        userId,
        messages: [noticeOf(turnKey)],
        requireConversation: same,
      })
    await agentConversations().updateOne(same, { $unset: { mexericaLineDropped: '' } })
  }
}
