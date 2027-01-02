// Original clean-room implementation for Mexerica (MEP-1572).
import { api } from '../../api'

/**
 * Whether this account can still open the conversation, asked of the server afresh (the one
 * authorization it already does for opening a chat), never from what was cached. Any failure,
 * forbidden or gone included, is a no.
 */
export async function confirmConversationAccess(
  sessionId: string,
  teamId: string,
): Promise<boolean> {
  try {
    const detail = await api.agentGetConversation(sessionId, teamId, {
      messages: 'omit',
      runtimeState: 'omit',
    })

    return detail.sessionId === sessionId && (!detail.teamId || detail.teamId === teamId)
  } catch {
    return false
  }
}
