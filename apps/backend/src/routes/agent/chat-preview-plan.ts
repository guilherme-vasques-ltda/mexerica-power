// Modified by Guilherme Vasques Ltda for Mexerica. See NOTICE.
import { randomUUID } from 'node:crypto'

import { PLAN_TOOL_CALL_PREFIX } from '@/lib/agent/reported-plan'

import { handlePreviewToolUpdate } from './chat-preview-tool-update'

import type { createPreviewToolLog } from './chat-preview-tool-log'
import type { PreviewAgentUpdate } from '@/lib/claude-code-preview/preview-agent-update'

/** A step that only shows the agent's checklist: it ran nothing. */
export const isPlanStep = (step: { toolCallId: string }): boolean =>
  step.toolCallId.startsWith(PLAN_TOOL_CALL_PREFIX)

/** Tool steps the agent actually ran, never the checklist it reported. */
export const ranToolCount = (steps: readonly { toolCallId: string }[]): number =>
  steps.filter((step) => !isPlanStep(step)).length

/**
 * Shows the checklist an agent reports for its turn, in the list-call shape the
 * desktop already reads. It goes only through the step log and the stream: it is
 * not a call the agent ran, so it reaches no tool guard, approval or evidence.
 * One step per turn under an id the runtime cannot name, so each report
 * replaces the last and never meets a real call or another turn's list.
 */
export function createPreviewPlanDisplay(
  emit: (frame: Record<string, unknown>) => void,
  log: ReturnType<typeof createPreviewToolLog>,
) {
  const toolCallId = `${PLAN_TOOL_CALL_PREFIX}${randomUUID()}`

  return (update: Extract<PreviewAgentUpdate, { kind: 'plan' }>): string => {
    handlePreviewToolUpdate(emit, log, {
      kind: 'tool',
      toolCallId,
      title: 'TodoWrite',
      status: 'completed',
      revealed: true,
      rawInput: { todos: update.entries },
    })

    return toolCallId
  }
}
