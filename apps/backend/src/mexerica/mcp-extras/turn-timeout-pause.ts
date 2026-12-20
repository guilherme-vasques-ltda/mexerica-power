import { publishPreviewFrame } from '@/lib/claude-code-preview/run-frame-bridge'

import {
  holdConversationWatchdog,
  observeElicitationTurnFrame,
  registerConversationWatchdog,
} from './watchdog-registry'

export { holdConversationWatchdog, observeElicitationTurnFrame, registerConversationWatchdog }

export function pauseConversationTurnTimeout(
  params: {
    teamId: string
    sessionId: string
    userId: string
    conversationOwnerUserId?: string
    elicitationId: string
  },
  publish: typeof publishPreviewFrame = publishPreviewFrame,
): () => void {
  const releaseWatchdog = holdConversationWatchdog(params.teamId, params.sessionId)
  let released = false

  void publish(
    {
      userId: params.userId,
      sessionId: params.sessionId,
      conversationOwnerUserId: params.conversationOwnerUserId,
    },
    {
      type: 'mcp-elicitation-state',
      state: 'pending',
      elicitationId: params.elicitationId,
      teamId: params.teamId,
      sessionId: params.sessionId,
    },
  ).catch(() => {})

  return () => {
    if (released) return
    released = true
    releaseWatchdog()
    void publish(
      {
        userId: params.userId,
        sessionId: params.sessionId,
        conversationOwnerUserId: params.conversationOwnerUserId,
      },
      {
        type: 'mcp-elicitation-state',
        state: 'resolved',
        elicitationId: params.elicitationId,
        teamId: params.teamId,
        sessionId: params.sessionId,
      },
    ).catch(() => {})
  }
}
