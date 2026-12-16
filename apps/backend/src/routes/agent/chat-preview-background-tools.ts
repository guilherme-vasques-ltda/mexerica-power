import { updateBackgroundToolResult } from '@/lib/agent/db/transcript-background-tool'
import { trackAgentProducer } from '@/lib/agent/producer-drain'
import { setClaudeCodeBackgroundToolHandler } from '@/lib/claude-code-preview/autonomous-session-observer'
import { keptLateToolError } from '@/mexerica/device-apps/late-tool-error'
import { recordAutonomousToolWriteGuard } from '@/mexerica/turn-guards/write-doubt-lifecycle'

export function registerBackgroundToolPersistence(): void {
  setClaudeCodeBackgroundToolHandler(async (context, update) => {
    if (update.status !== 'completed' && update.status !== 'failed') return
    await trackAgentProducer(() =>
      recordAutonomousToolWriteGuard(context.teamId, context.conversationId, 'background', update),
    )
    await updateBackgroundToolResult({
      sessionId: context.conversationId,
      userId: context.conversationOwnerUserId,
      teamId: context.teamId,
      toolCallId: update.toolCallId,
      state: update.status === 'failed' ? 'output-error' : 'output-available',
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
