// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { config } from '@/config'
import { releasableConversations } from '@/lib/agent/db'
import { logEvent } from '@/lib/observability'
import { fileTouchIndex } from '@/mexerica/file-touch'

import { sessionsByConversation } from './agent-chat-registry'
import { sessionWorking } from './team-openab-runtime'

import type { TeamSession } from './team-openab-runtime'

export async function releaseIdleSessions(
  holdsSession: (session: TeamSession) => Promise<boolean>,
  now = Date.now(),
  hours = config.mexericaIdleSessionHours,
): Promise<void> {
  const byTeam = new Map<string, TeamSession[]>()
  const idleBefore = hours ? new Date(now - Math.max(4, hours) * 3_600_000) : undefined

  for (const session of sessionsByConversation.values()) {
    if (sessionWorking(session)) continue
    byTeam.set(session.teamId, [...(byTeam.get(session.teamId) ?? []), session])
  }

  for (const [teamId, sessions] of byTeam) {
    const releasable = await releasableConversations(
      sessions.map((session) => session.conversationId),
      teamId,
      idleBefore,
    )

    for (const session of sessions) {
      const reason = releasable.get(session.conversationId)

      if (!reason) continue
      if (!(await holdsSession(session))) continue
      releaseSession(session, reason)
    }
  }
}

/**
 * Lets go of one session, unless it was taken over or started working while
 * the caller’s read of the conversation ran.
 */
export function releaseSession(session: TeamSession, reason: 'archived' | 'idle'): void {
  const key = `${session.teamId}:${session.conversationId}`

  if (sessionsByConversation.get(key) !== session || sessionWorking(session)) return
  session.stopObserving?.()
  sessionsByConversation.delete(key)
  fileTouchIndex.release(session.teamId, session.conversationId, session.openabSessionId)
  if (reason === 'archived')
    void session.client.closeSession(session.openabSessionId).catch(() => {})
  logEvent('info', 'agent.openab_session.released', {
    team_id: session.teamId,
    session_id: session.conversationId,
    reason,
  })
}
