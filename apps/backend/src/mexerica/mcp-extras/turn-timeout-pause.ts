import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

import {
  holdConversationWatchdog,
  observeElicitationTurnFrame,
  registerConversationWatchdog,
} from './watchdog-registry'

export { holdConversationWatchdog, observeElicitationTurnFrame, registerConversationWatchdog }

export function pauseConversationTurnTimeout(params: {
  teamId: string
  sessionId: string
  userId: string
  conversationOwnerUserId?: string
  elicitationId: string
}): () => void {
  const releaseWatchdog = holdConversationWatchdog(params.teamId, params.sessionId)
  let released = false
  const announce = (state: 'pending' | 'resolved') => {
    void publishPreviewFrame(
      {
        userId: params.userId,
        sessionId: params.sessionId,
        conversationOwnerUserId: params.conversationOwnerUserId,
      },
      {
        type: 'mcp-elicitation-state',
        state,
        elicitationId: params.elicitationId,
        teamId: params.teamId,
        sessionId: params.sessionId,
      },
    ).catch(() => {})
  }

  announce('pending')

  return () => {
    if (released) return
    released = true
    releaseWatchdog()
    announce('resolved')
  }
}
