// A turn no server can take up any more: its chat says so once, and is free for the next message.
import * as agentDb from '@/lib/agent/db'
import { logError } from '@/lib/observability'
import { isCompactionTurnKey } from '@/mexerica/auto-compaction/active-turn'
import { releaseIdleHandedOffSession } from '@/mexerica/handoff-admission'
import { clearConversationHandedOffTurn, evaluateHandoffTurn } from '@/mexerica/handoff-turn-fence'
import { tellTurnLost } from '@/mexerica/local-turn-disconnect'

import type { RuntimeHandoff } from '@/lib/claude-code-preview/runtime-handoff-store'
import type { TeamSession } from '@/lib/claude-code-preview/team-openab-runtime'

const NOT_RUNNING = new Set(['idle', 'dormant', 'interrupted'])

/** Nothing to say of a turn that ended, or that another one followed. */
export async function endLostTurn(handoff: RuntimeHandoff): Promise<void> {
  const { teamId, conversationId, ownerUserId, turnKey } = handoff

  if (!turnKey) return
  try {
    const conversation = await agentDb.getConversationBySessionId(conversationId)
    const { handoffAdoptionId, handoffAdoptionExpiresAt } =
      conversation?.claudeCodePreviewContext ?? {}
    const check = evaluateHandoffTurn(handoff, conversation)

    // Another server has it.
    if (handoffAdoptionId && handoffAdoptionExpiresAt && handoffAdoptionExpiresAt > new Date())
      return
    if (!check.ok) return
    if (!isCompactionTurnKey(turnKey))
      await tellTurnLost({ userId: ownerUserId, teamId, targetSessionId: conversationId }, turnKey)
    if (check.mode === 'active')
      await agentDb.clearConversationPreviewTurn(conversationId, teamId, turnKey)
    else await clearConversationHandedOffTurn(conversationId, teamId, turnKey)
  } catch (error) {
    logError('agent.runtime_handoff.lost_turn_failed', error, {
      team_id: teamId,
      session_id: conversationId,
    })
  }
}

/**
 * The computer is back without the Agent that ran this turn, as when it restarted too. One that had
 * ended by then says so itself, and its answer comes with it.
 */
export async function tellIfAgentGone(session: TeamSession, handoff: RuntimeHandoff) {
  const { teamId, conversationId, ownerUserId, turnKey } = handoff

  if (!turnKey) return
  const found = await session.client
    .getSessionExecutionState(session.openabSessionId)
    .catch(() => {})

  // Anything else may still be running it.
  if (!found || found.lastOutcome || !NOT_RUNNING.has(String(found.state))) return
  if (!isCompactionTurnKey(turnKey))
    await tellTurnLost({ userId: ownerUserId, teamId, targetSessionId: conversationId }, turnKey)
  releaseIdleHandedOffSession(session, { kind: 'complete' }, agentDb)
}
