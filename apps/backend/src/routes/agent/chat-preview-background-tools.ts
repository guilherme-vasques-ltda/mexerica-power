import { updateBackgroundToolResult } from '@/lib/agent/db/transcript-background-tool'
import { setClaudeCodeBackgroundToolHandler } from '@/lib/claude-code-preview/autonomous-session-observer'
import { keptLateToolError } from '@/mexerica/device-apps/late-tool-error'

export function registerBackgroundToolPersistence(): void {
  setClaudeCodeBackgroundToolHandler(async (context, update) => {
    if (update.status !== 'completed' && update.status !== 'failed') return
    await updateBackgroundToolResult({
      sessionId: context.conversationId,
      userId: context.conversationOwnerUserId,
      teamId: context.teamId,
      toolCallId: update.toolCallId,
      state: update.status === 'failed' ? 'output-error' : 'output-available',
      outsideSignals: update.outsideSignals,
      ...(update.status === 'failed'
        ? {
            errorText: await keptLateToolError(
              { sessionId: context.conversationId, userId: context.conversationOwnerUserId },
              update,
              'Background command failed',
            ),
          }
        : {}),
    })
  })
}
