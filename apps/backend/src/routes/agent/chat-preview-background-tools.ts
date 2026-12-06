import { updateBackgroundToolResult } from '@/lib/agent/db/transcript-background-tool'
import { setClaudeCodeBackgroundToolHandler } from '@/lib/claude-code-preview/autonomous-session-observer'
import { nuphosToolName } from '@/lib/claude-code-preview/preview-agent-update'
import { shownToolError } from '@/mexerica/device-apps/model-only'

export function registerBackgroundToolPersistence(): void {
  setClaudeCodeBackgroundToolHandler(async (context, update) => {
    if (update.status !== 'completed' && update.status !== 'failed') return
    await updateBackgroundToolResult({
      sessionId: context.conversationId,
      userId: context.conversationOwnerUserId,
      teamId: context.teamId,
      toolCallId: update.toolCallId,
      state: update.status === 'failed' ? 'output-error' : 'output-available',
      ...(update.status === 'failed'
        ? {
            errorText: shownToolError(
              nuphosToolName(update.mcpToolId),
              update.rawInput,
              update,
              'Background command failed',
            ),
          }
        : {}),
    })
  })
}
