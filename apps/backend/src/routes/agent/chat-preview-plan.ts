// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { handlePreviewToolUpdate } from './chat-preview-tool-update'

import type { createPreviewToolLog } from './chat-preview-tool-log'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

export const PLAN_TOOL_CALL_ID = 'acp-plan'

/**
 * Shows the checklist an agent reports for its turn, in the list-call shape the
 * desktop already reads. It goes only through the step log and the stream: it is
 * not a call the agent ran, so it reaches no tool guard, approval or evidence.
 * One step per turn, so each report replaces the last.
 */
export function showPreviewPlan(
  emit: (frame: Record<string, unknown>) => void,
  log: ReturnType<typeof createPreviewToolLog>,
  update: Extract<PreviewAgentUpdate, { kind: 'plan' }>,
): string {
  handlePreviewToolUpdate(emit, log, {
    kind: 'tool',
    toolCallId: PLAN_TOOL_CALL_ID,
    title: 'TodoWrite',
    status: 'completed',
    revealed: true,
    rawInput: { todos: update.entries },
  })

  return PLAN_TOOL_CALL_ID
}
